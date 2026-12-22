/* Timetable import (main admin only): replaces ALL teachers, courses and classes with the
   ones in an import file (teachers + weekly timetable). It never emails or notifies a
   teacher: it writes records directly (none of the "you've been given a class" code runs),
   and it switches "Emails to teachers" OFF before anything else, so nothing that happens
   afterwards emails them either until admin switches it back on.

   Runs in steps so no single request is too long for a Netlify Function:
     preview  -> what would be removed and created (changes nothing)
     wipe     -> removes every class, course, teacher account and enrolment
     teachers -> creates the teacher accounts (all with the same starting password)
     catalogue-> creates the courses and classes and assigns teachers
   Each step is safe to repeat: existing teachers (by email), courses and classes (by import
   key) are skipped. Personal data lives only in the import file, never in this code. */
import { readToken, isOwnerAdmin, passwordProblem, EMAIL, normEmail } from "./_lib/auth.mjs";
import { getNamedStore } from "./_lib/store.mjs";
import { listTeachers, createTeacher, updateTeacher, deleteTeacher } from "./_lib/teachers.mjs";
import { listCourses, createCourse } from "./_lib/courses.mjs";
import { listClasses, createClass } from "./_lib/classes.mjs";
import { listEnrolments } from "./_lib/enrolments.mjs";
import { getPricing } from "./_lib/pricing-settings.mjs";
import { setTeacherEmailsOn } from "./_lib/email-settings.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

const SYSL = { eng: ["ks1", "ks2", "ks3", "gcse", "alevel", "btec"], sco: ["sprimary", "s1s3", "n5", "higher", "adv"] };
const SUBJ = new Set(["maths", "english", "science", "biology", "chemistry", "physics", "physiology", "furthermaths", "statistics", "computing", "arabic", "french", "spanish", "business", "history"]);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/, DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Checks the import file. Returns { data, problems } — data is cleaned. */
function check(raw) {
  const problems = [];
  const d = raw && typeof raw === "object" ? raw : {};
  const teachers = Array.isArray(d.teachers) ? d.teachers : [], courses = Array.isArray(d.courses) ? d.courses : [], classes = Array.isArray(d.classes) ? d.classes : [];
  if (!teachers.length || !courses.length || !classes.length) problems.push("The file needs teachers, courses and classes.");
  if (!DATE.test(d.startDate || "") || !DATE.test(d.endDate || "") || d.endDate < d.startDate) problems.push("The file needs a start and end date for the classes.");
  const codes = new Set(), emails = new Set(), keys = new Set();
  for (const t of teachers) {
    if (!t.code || !t.name || !EMAIL.test(normEmail(t.email))) problems.push(`Teacher ${t.name || t.code || "?"}: needs a code, name and valid email.`);
    if (codes.has(t.code)) problems.push(`Teacher code ${t.code} is used twice.`);
    if (emails.has(normEmail(t.email))) problems.push(`Email ${t.email} is used twice.`);
    codes.add(t.code); emails.add(normEmail(t.email));
  }
  for (const c of courses) {
    if (!c.key || !c.title || !SYSL[c.sys] || !SYSL[c.sys].includes(c.level) || !SUBJ.has(c.subject)) problems.push(`Course ${c.title || c.key || "?"}: unknown system, level or subject.`);
    keys.add(c.key);
  }
  classes.forEach((c, i) => {
    if (!keys.has(c.course)) problems.push(`Class ${i + 1}: unknown course ${c.course}.`);
    if (c.teacher && !codes.has(c.teacher)) problems.push(`Class ${i + 1}: unknown teacher code ${c.teacher}.`);
    if (!(c.day >= 0 && c.day <= 6) || !TIME.test(c.start || "") || !TIME.test(c.end || "") || c.end <= c.start) problems.push(`Class ${i + 1}: day or times aren't valid.`);
    if (c.meetingUrl && !/^https:\/\//.test(c.meetingUrl)) problems.push(`Class ${i + 1}: the meeting link must start with https://`);
  });
  return { data: { teachers, courses, classes, startDate: d.startDate, endDate: d.endDate, capacity: Math.max(1, Math.min(60, +d.capacity || 8)) }, problems: [...new Set(problems)].slice(0, 30) };
}

/** Runs fn over items, a few at a time (Blobs calls are slow one by one). */
async function inBatches(items, fn, size = 8) { for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn)); }

export default async (req) => {
  const payload = readToken(req);
  if (!isOwnerAdmin(payload)) return err(403, "Only the main admin account can import a timetable.");
  if (req.method !== "POST") return err(405, "Method not allowed.");
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  const { data, problems } = check(body.data);
  if (problems.length) return err(400, "The import file has problems.", { problems });
  const step = body.step;

  if (step === "preview") {
    const [t, co, cl, en] = await Promise.all([listTeachers(), listCourses(), listClasses(), listEnrolments()]);
    return json({ remove: { teachers: t.length, courses: co.length, classes: cl.length, enrolments: en.length }, create: { teachers: data.teachers.length, courses: data.courses.length, classes: data.classes.length }, startDate: data.startDate, endDate: data.endDate });
  }
  if (step !== "wipe" && step !== "teachers" && step !== "catalogue") return err(400, "Unknown step.");
  // Every step makes sure teacher emails are off first.
  await setTeacherEmailsOn(false);

  if (step === "wipe") {
    if (body.confirm !== "REPLACE") return err(400, "Type REPLACE to confirm.", { field: "confirm" });
    const keep = new Set(data.teachers.map((t) => normEmail(t.email)));
    const [t, co, cl, en] = await Promise.all([listTeachers(), listCourses(), listClasses(), listEnrolments()]);
    const cs = getNamedStore("classes"), cos = getNamedStore("courses"), ens = getNamedStore("enrolments");
    await inBatches(en, (e) => ens.delete(`en:${e.id}`));
    await inBatches(cl, (c) => cs.delete(`cl:${c.id}`));
    await inBatches(co, (c) => cos.delete(`c:${c.id}`));
    // Teachers already in the file (same email) are removed too, so everyone starts from the file's details.
    await inBatches(t, (x) => deleteTeacher(x.id));
    await logAction(payload, "Timetable import: removed old data", `${t.length} teachers (${t.filter((x) => keep.has(normEmail(x.email))).length} re-created from the file), ${co.length} courses, ${cl.length} classes, ${en.length} enrolments`);
    return json({ removed: { teachers: t.length, courses: co.length, classes: cl.length, enrolments: en.length } });
  }

  if (step === "teachers") {
    const problem = passwordProblem(body.password);
    if (problem) return err(400, problem, { field: "password" });
    const have = new Set((await listTeachers()).map((t) => normEmail(t.email)));
    let made = 0; const failed = [];
    await inBatches(data.teachers.filter((t) => !have.has(normEmail(t.email))), async (t) => {
      const { teacher, error } = await createTeacher({ name: t.name, email: t.email, password: body.password, subjects: t.subjects || "", levels: t.levels || "" });
      if (error) { failed.push(`${t.name}: ${error}`); return; }
      await updateTeacher(teacher.id, { code: String(t.code).slice(0, 10), pwDefault: true });
      made++;
    }, 4);
    await logAction(payload, "Timetable import: created teacher accounts (no emails sent)", `${made} created`);
    return json({ created: made, skipped: data.teachers.length - made - failed.length, failed });
  }

  // catalogue: courses, then classes
  const teachers = await listTeachers();
  const idByCode = Object.fromEntries(data.teachers.map((t) => [t.code, (teachers.find((x) => normEmail(x.email) === normEmail(t.email)) || {}).id || ""]));
  const missing = data.teachers.filter((t) => !idByCode[t.code]).map((t) => t.name);
  if (missing.length) return err(400, "Create the teacher accounts first.", { problems: missing.map((n) => `No account yet for ${n}.`) });
  const prices = (await getPricing()).levelPrices || {};
  const existingCo = await listCourses();
  const courseId = Object.fromEntries(existingCo.filter((c) => c.importKey).map((c) => [c.importKey, c.id]));
  let coMade = 0, clMade = 0;
  await inBatches(data.courses.filter((c) => !courseId[c.key]), async (c) => {
    const p = prices[c.level] && prices[c.level].group;
    const co = await createCourse({ title: String(c.title).slice(0, 120), sys: c.sys, level: c.level, subject: c.subject, board: String(c.board || "").slice(0, 40), desc: String(c.desc || "").slice(0, 2000), audience: String(c.audience || "").slice(0, 500), topics: Array.isArray(c.topics) ? c.topics.slice(0, 12).map((x) => String(x).slice(0, 120)) : [], needs: String(c.needs || "").slice(0, 500), fee: p >= 0 ? p : 0, active: true });
    await getNamedStore("courses").setJSON(`c:${co.id}`, { ...co, importKey: c.key });
    courseId[c.key] = co.id; coMade++;
  });
  const existingCl = new Set((await listClasses()).map((c) => c.importKey).filter(Boolean));
  const items = data.classes.map((c, i) => ({ ...c, importKey: `${c.course}|${c.day}|${c.start}|${c.teacher || ""}|${i}` })).filter((c) => !existingCl.has(c.importKey));
  await inBatches(items, async (c) => {
    const cls = await createClass({ courseId: courseId[c.course], teacherId: idByCode[c.teacher] || "", days: [{ d: c.day, start: c.start, end: c.end }], startDate: data.startDate, endDate: data.endDate, capacity: data.capacity, meetingUrl: c.meetingUrl || "", enrolOpen: true, status: "Running" });
    await getNamedStore("classes").setJSON(`cl:${cls.id}`, { ...cls, importKey: c.importKey });
    clMade++;
  });
  await logAction(payload, "Timetable import: created courses and classes (no emails sent)", `${coMade} courses, ${clMade} classes`);
  return json({ courses: coMade, classes: clMade });
};

export const config = { path: "/api/admin-import" };
