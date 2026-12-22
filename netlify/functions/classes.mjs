import { readToken, adminCan } from "./_lib/auth.mjs";
import { listClasses, createClass, updateClass, getClass as getClassById } from "./_lib/classes.mjs";
import { listCourses } from "./_lib/courses.mjs";
import { listTeachers } from "./_lib/teachers.mjs";
import { listEnrolments, adminEnrol, setEnrolmentStatus, setEnrolmentFlags } from "./_lib/enrolments.mjs";
import { getTeacher } from "./_lib/teachers.mjs";
import { listChildren } from "./_lib/children.mjs";
import { getCourse } from "./_lib/courses.mjs";
import { notifyClassParents } from "./_lib/notifications.mjs";
import { sendNotice } from "./_lib/email.mjs";
import { siteUrl, wants } from "./_lib/prefs.mjs";
import { logAction } from "./_lib/audit.mjs";
import { pushTo } from "./_lib/push.mjs";
import { json, err } from "./_lib/http.mjs";

const DAYN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const fmt = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** Tell a teacher they've been given a class. */
async function tellTeacher(cls, origin) {
  try {
    if (!cls.teacherId) return;
    const t = await getTeacher(cls.teacherId); if (!t) return;
    const co = await getCourse(cls.courseId);
    await pushTo(t.id, { title: "You've been given a class", body: `${co ? co.title : "New class"}: ${(cls.days || []).map((d) => `${DAYN[d.d]}s ${d.start}`).join(", ")}`, url: "/#/teacher/classes" });
    if (!t.email || !(await wants(t.id, "email"))) return;
    await sendNotice({ to: t.email, name: t.name, subject: `You've been given a class: ${co ? co.title : "new class"}`, heading: "New class", paragraphs: [`You're now the teacher for ${co ? co.title : "a class"}: ${(cls.days || []).map((d) => `${DAYN[d.d]}s ${d.start}–${d.end}`).join(", ")}, from ${cls.startDate || "now"} to ${cls.endDate || "the end of term"}.`, cls.kind === "o2o" || cls.capacity === 1 ? "" : "It appears in your Teacher Portal once enough students have joined."], button: { label: "Open Teacher Portal", link: `${await siteUrl(origin)}/#/teacher/classes` } });
  } catch (e) { console.error("tellTeacher failed", e); }
}

const NOPE = () => err(403, "Your account doesn't have access to this area.");
const toMin = (t) => { const [a, b] = String(t).split(":").map(Number); return a * 60 + b; };
const fromMin = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** A one-to-one lesson is a private class: made by "Arrange lesson" (kind "o2o"), or an
    older one recognised by its hidden "One-to-one …" course. */
const isO2O = (cls, courses) => cls.kind === "o2o" || (() => { const co = courses.find((c) => c.id === cls.courseId); return !!(co && !co.active && /^One-to-one/.test(co.title || "")); })();

export default async (req) => {
  const payload = readToken(req);
  if (req.method === "GET") {
    // The class list is public (it's the timetable), but a lesson's joining link is not: only
    // admin, the class's own teacher and families with a child attending it are given it.
    const classes = await listClasses();
    if (payload && payload.role === "admin") return json({ classes });
    let mine = () => false;
    if (payload && payload.role === "teacher") mine = (c) => c.teacherId === payload.id;
    else if (payload && payload.role === "parent") {
      const [kids, enrolments] = await Promise.all([listChildren(payload.id), listEnrolments()]);
      const ids = new Set(kids.map((k) => k.id)), attending = new Set(enrolments.filter((e) => e.status === "Active" && ids.has(e.childId)).map((e) => e.classId));
      mine = (c) => attending.has(c.id);
    }
    return json({ classes: classes.map((c) => (mine(c) ? c : { ...c, meetingUrl: "" })) });
  }
  const isStaff = payload && (payload.role === "admin" || payload.role === "teacher");
  if (!isStaff) return err(401, "Sign in required.");

  if (req.method === "POST") {
    if (payload.role !== "admin") return err(403, "Only admin can create classes.");
    if (!(await adminCan(payload, "classes"))) return NOPE();
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }

    // Change the length of every one-to-one lesson, or every group lesson, at once:
    // each lesson keeps its start time and its end time moves.
    if (body.bulkLength) {
      const minutes = Math.round(Number(body.bulkLength));
      if (!(minutes >= 15 && minutes <= 240)) return err(400, "Choose a length between 15 and 240 minutes.");
      if (!["o2o", "group"].includes(body.kind)) return err(400, "Choose one-to-one or group lessons.");
      const [classes, courses] = await Promise.all([listClasses(), listCourses()]);
      const targets = classes.filter((c) => (body.kind === "o2o") === isO2O(c, courses));
      await Promise.all(targets.map((c) => updateClass(c.id, { days: (c.days || []).map((d) => ({ ...d, end: fromMin(Math.min(toMin(d.start) + minutes, 23 * 60 + 59)) })) })));
      await logAction(payload, "Changed lesson length for all " + (body.kind === "o2o" ? "one-to-one" : "group") + " lessons", `${minutes} minutes`);
      return json({ updated: targets.length });
    }
    // Clear sample (demo) teachers from classes: any class pointing at a teacher
    // account that doesn't exist is left unassigned so admin can choose a real one.
    if (body.clearUnknownTeachers) {
      const [classes, teachers] = await Promise.all([listClasses(), listTeachers()]);
      const real = new Set(teachers.map((t) => t.id));
      const targets = classes.filter((c) => c.teacherId && !real.has(c.teacherId));
      await Promise.all(targets.map((c) => updateClass(c.id, { teacherId: "" })));
      return json({ updated: targets.length });
    }
    // New term: copy every running group class into new dates, optionally moving the
    // current students across (their old places are marked Completed).
    if (body.rollover) {
      const { name, start, end, moveStudents } = body.rollover;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start || "") || !/^\d{4}-\d{2}-\d{2}$/.test(end || "") || end <= start) return err(400, "Choose a start date and a later end date.");
      const [classes, courses, enrolments] = await Promise.all([listClasses(), listCourses(), listEnrolments()]);
      const ids = Array.isArray(body.rollover.classIds) && body.rollover.classIds.length ? new Set(body.rollover.classIds) : null;
      const from = classes.filter((c) => c.status === "Running" && !isO2O(c, courses) && (!ids || ids.has(c.id)));
      let made = 0, moved = 0;
      for (const c of from) {
        const { id, cancelled, ...rest } = c;
        const n = await createClass({ ...rest, term: String(name || "").slice(0, 60), startDate: start, endDate: end, status: "Running", enrolOpen: true });
        made++;
        if (moveStudents) {
          for (const e of enrolments.filter((x) => x.classId === c.id && x.status === "Active")) {
            const r = await adminEnrol(e.childId, n.id, e.billingPeriod, { customLessons: e.customLessons, customUntil: e.customUntil });
            if (r.enrolment) { await setEnrolmentFlags(r.enrolment.id, { firstBilled: true, freeLessonApplied: !!e.freeLessonApplied, carriedFrom: e.id }); await setEnrolmentStatus(e.id, "Completed"); moved++; }
          }
          await updateClass(c.id, { enrolOpen: false });
        }
      }
      await logAction(payload, "Started a new term", `${name}: ${made} classes copied, ${moved} students moved`);
      return json({ created: made, moved });
    }
    if (!body.courseId) return err(400, "Missing course.");
    const cls = await createClass(body);
    await tellTeacher(cls, new URL(req.url).origin);
    await logAction(payload, "Created a class", cls.id);
    return json({ class: cls });
  }
  if (req.method === "PATCH") {
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    const { id, ...patch } = body || {};
    if (!id) return err(400, "Missing class id.");
    // Teachers may only update their own class's meeting link; everything else is admin-only.
    const before = await getClassById(id);
    if (!before) return err(404, "Class not found.");
    if (payload.role === "teacher") {
      const allowed = new Set(["meetingUrl"]);
      if (Object.keys(patch).some((k) => !allowed.has(k))) return err(403, "Teachers can only update the class meeting link.");
      if (before.teacherId !== payload.id) return err(403, "That is not your class.");
      if (patch.meetingUrl && !/^https:\/\//i.test(patch.meetingUrl)) return err(400, "Enter a full link starting with https://");
    } else if (!(await adminCan(payload, "classes")) && !(Object.keys(patch).length === 1 && "teacherId" in patch && await adminCan(payload, "teachers"))) {
      return NOPE();
    }
    const origin = new URL(req.url).origin;
    // Cancel (or restore) one lesson: it disappears from timetables, invoices and pay,
    // and the families in the class — and the teacher — are told.
    if (patch.cancelLesson) {
      const { date, reason } = patch.cancelLesson;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return err(400, "Choose the lesson date.");
      const cancelled = [...(before.cancelled || []).filter((c) => c.date !== date), { date, reason: String(reason || "").slice(0, 200) }];
      const cls = await updateClass(id, { cancelled });
      const co = await getCourse(cls.courseId), title = co ? co.title : "your class";
      const text = `The ${title} lesson on ${fmt(date)} is cancelled${reason ? ` (${String(reason).slice(0, 200)})` : ""}. You won't be charged for it.`;
      const families = await notifyClassParents(id, { type: "Classes", text, route: "/my-mea/timetable" }, { kind: "lessonCancelled", email: { subject: `Lesson cancelled: ${title}, ${fmt(date)}`, heading: "Lesson cancelled", paragraphs: [text], button: { label: "View timetable" } }, origin });
      if (cls.teacherId) { const t = await getTeacher(cls.teacherId); if (t) await pushTo(t.id, { title: "Lesson cancelled", body: `${title} on ${fmt(date)}${reason ? ` (${reason})` : ""}`, url: "/#/teacher/timetable" }); if (t && t.email) await sendNotice({ to: t.email, name: t.name, subject: `Lesson cancelled: ${title}, ${fmt(date)}`, heading: "Lesson cancelled", paragraphs: [`Your ${title} lesson on ${fmt(date)} has been cancelled${reason ? ` (${reason})` : ""}. It won't count towards your hours.`] }); }
      await logAction(payload, "Cancelled a lesson", `${title} on ${date}`);
      return json({ class: cls, families });
    }
    if (patch.restoreLesson) {
      const cls = await updateClass(id, { cancelled: (before.cancelled || []).filter((c) => c.date !== patch.restoreLesson) });
      await logAction(payload, "Restored a cancelled lesson", `${id} on ${patch.restoreLesson}`);
      return json({ class: cls });
    }
    // Changing a class's teacher needs a reason; the class keeps a record of its past teachers.
    const reason = String(patch.reason || "").trim().slice(0, 500); delete patch.reason;
    if (payload.role === "admin" && patch.teacherId !== undefined && patch.teacherId !== (before.teacherId || "")) {
      if (before.teacherId && !reason) return err(400, "Add a reason for changing the teacher (it's kept in the class history).", { field: "reason" });
      patch.teacherHistory = [...(before.teacherHistory || []), { at: Date.now(), from: before.teacherId || "", to: patch.teacherId || "", reason, by: payload.mod ? payload.name || "Moderator" : "Admin" }];
    }
    for (const k of ["startDate", "endDate"]) if (patch[k] !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(patch[k])) return err(400, "Enter valid start and end dates.");
    if ((patch.startDate || before.startDate) > (patch.endDate || before.endDate)) return err(400, "The end date must be after the start date.");
    delete patch.cancelled;
    if (patch.days !== undefined) {
      const days = (Array.isArray(patch.days) ? patch.days : []).filter((d) => d && Number.isInteger(+d.d) && +d.d >= 0 && +d.d <= 6 && /^\d{2}:\d{2}$/.test(d.start) && /^\d{2}:\d{2}$/.test(d.end) && d.end > d.start).map((d) => ({ d: +d.d, start: d.start, end: d.end }));
      if (!days.length) return err(400, "Each lesson needs a day, and an end time after its start time.");
      patch.days = days;
    }
    const cls = await updateClass(id, patch);
    if (!cls) return err(404, "Class not found.");
    if (patch.teacherId && patch.teacherId !== before.teacherId) await tellTeacher(cls, origin);
    if (payload.role === "admin") await logAction(payload, patch.teacherHistory ? "Changed a class's teacher" : "Edited a class", `${id}: ${Object.keys(patch).filter((k) => k !== "teacherHistory").join(", ")}${reason ? " — " + reason : ""}`);
    return json({ class: cls });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/classes" };
