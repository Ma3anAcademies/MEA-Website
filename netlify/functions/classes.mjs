import { readToken, adminCan } from "./_lib/auth.mjs";
import { listClasses, createClass, updateClass } from "./_lib/classes.mjs";
import { listCourses } from "./_lib/courses.mjs";
import { listTeachers } from "./_lib/teachers.mjs";
import { json, err } from "./_lib/http.mjs";

const NOPE = () => err(403, "Your account doesn't have access to this area.");
const toMin = (t) => { const [a, b] = String(t).split(":").map(Number); return a * 60 + b; };
const fromMin = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** A one-to-one lesson is a private class: made by "Arrange lesson" (kind "o2o"), or an
    older one recognised by its hidden "One-to-one …" course. */
const isO2O = (cls, courses) => cls.kind === "o2o" || (() => { const co = courses.find((c) => c.id === cls.courseId); return !!(co && !co.active && /^One-to-one/.test(co.title || "")); })();

export default async (req) => {
  if (req.method === "GET") {
    const classes = await listClasses();
    return json({ classes });
  }
  const payload = readToken(req);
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
    if (!body.courseId) return err(400, "Missing course.");
    const cls = await createClass(body);
    return json({ class: cls });
  }
  if (req.method === "PATCH") {
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    const { id, ...patch } = body || {};
    if (!id) return err(400, "Missing class id.");
    // Teachers may only update their own class's meeting link; everything else is admin-only.
    if (payload.role === "teacher") {
      const allowed = new Set(["meetingUrl"]);
      if (Object.keys(patch).some((k) => !allowed.has(k))) return err(403, "Teachers can only update the class meeting link.");
    } else if (!(await adminCan(payload, "classes")) && !(Object.keys(patch).length === 1 && "teacherId" in patch && await adminCan(payload, "teachers"))) {
      return NOPE();
    }
    if (patch.days !== undefined) {
      const days = (Array.isArray(patch.days) ? patch.days : []).filter((d) => d && Number.isInteger(+d.d) && +d.d >= 0 && +d.d <= 6 && /^\d{2}:\d{2}$/.test(d.start) && /^\d{2}:\d{2}$/.test(d.end) && d.end > d.start).map((d) => ({ d: +d.d, start: d.start, end: d.end }));
      if (!days.length) return err(400, "Each lesson needs a day, and an end time after its start time.");
      patch.days = days;
    }
    const cls = await updateClass(id, patch);
    if (!cls) return err(404, "Class not found.");
    return json({ class: cls });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/classes" };
