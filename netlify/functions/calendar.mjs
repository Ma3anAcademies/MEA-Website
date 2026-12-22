/* Calendar link: puts a family's (or teacher's) MEA timetable in Outlook, Google Calendar,
   Apple Calendar or any other calendar app that takes an .ics link.
   - POST (signed-in parent or teacher): returns their private link, making it the first time.
     { reset: true } makes a new link and stops the old one working.
   - GET ?key=<secret>[&child=<id>][&download=1]: the calendar itself. Calendar apps can't sign
     in, so the long random key in the link is what gives access.
   The calendar never contains lesson (Teams) links, only a link back to the lesson on this
   website, which needs a sign-in — so a calendar link that gets shared can't let anyone into
   a lesson. It lists the same lessons as the website's Timetable. */
import crypto from "node:crypto";
import { readToken, hex } from "./_lib/auth.mjs";
import { getNamedStore } from "./_lib/store.mjs";
import { getParent } from "./_lib/parents.mjs";
import { getTeacher, listTeachers } from "./_lib/teachers.mjs";
import { listChildren } from "./_lib/children.mjs";
import { listClasses } from "./_lib/classes.mjs";
import { listCourses } from "./_lib/courses.mjs";
import { listEnrolments } from "./_lib/enrolments.mjs";
import { getPricing } from "./_lib/pricing-settings.mjs";
import { lessonSkipped, bookedEndDate } from "./_lib/pricing.mjs";
import { siteUrl } from "./_lib/prefs.mjs";
import { json, err } from "./_lib/http.mjs";

const store = () => getNamedStore("calendar");
const PAST_DAYS = 14;
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ukToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const londonHour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" });

/** UK clock time -> UTC in .ics form, allowing for British Summer Time. */
function icsTime(date, time) {
  const asUtc = new Date(`${date}T${time}:00Z`);
  const ahead = (Number(londonHour.format(asUtc)) - asUtc.getUTCHours() + 24) % 24; // 0 in winter, 1 in summer
  return new Date(asUtc.getTime() - ahead * 3600e3).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
}
const esc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** .ics lines may be at most 75 bytes; longer ones continue on the next line after a space. */
function fold(line) {
  const out = []; let cur = "", size = 0;
  for (const ch of line) { const n = Buffer.byteLength(ch); if (size + n > 74) { out.push(cur); cur = " "; size = 1; } cur += ch; size += n; }
  return [...out, cur].join("\r\n");
}

function lessons(cls, from, to, prices, enrolment) {
  const out = [], a = from > (cls.startDate || from) ? from : cls.startDate || from, b = to && to < cls.endDate ? to : cls.endDate;
  for (let d = a, i = 0; b && d <= b && i < 800; d = addDays(d, 1), i++) {
    if (lessonSkipped(d, cls, prices, enrolment)) continue;
    const dow = new Date(d + "T12:00:00Z").getUTCDay();
    (cls.days || []).filter((x) => x.d === dow).forEach((x) => out.push({ date: d, start: x.start, end: x.end }));
  }
  return out;
}

async function eventsFor(role, id, childId, site) {
  const [classes, courses, enrolments, prices] = await Promise.all([listClasses(), listCourses(), listEnrolments(), getPricing()]);
  const from = addDays(ukToday(), -PAST_DAYS), course = (c) => courses.find((x) => x.id === c.courseId) || {}, out = [];
  const isO2O = (c) => c.kind === "o2o" || (!course(c).active && /^One-to-one/.test(course(c).title || ""));
  if (role === "teacher") {
    for (const c of classes.filter((x) => x.teacherId === id)) {
      const n = enrolments.filter((e) => e.classId === c.id && e.status === "Active").length;
      if (!isO2O(c) && n < (prices.minStudents || 1)) continue; // same rule as the Teacher Portal
      for (const s of lessons(c, from, null, prices)) out.push({ ...s, uid: `${c.id}-${s.date}-${s.start.replace(":", "")}`, title: course(c).title || "MEA class", text: [`${n} student${n === 1 ? "" : "s"}`], url: `${site}/#/teacher/classes/${c.id}` });
    }
    return out;
  }
  const kids = (await listChildren(id)).filter((k) => !childId || k.id === childId), teachers = await listTeachers();
  for (const e of enrolments.filter((x) => x.status === "Active")) {
    const k = kids.find((x) => x.id === e.childId), c = k && classes.find((x) => x.id === e.classId); if (!c) continue;
    const t = teachers.find((x) => x.id === c.teacherId), start = e.activeFrom && e.activeFrom > from ? e.activeFrom : from;
    for (const s of lessons(c, start, bookedEndDate(e, c, prices), prices, e)) out.push({ ...s, uid: `${c.id}-${k.id}-${s.date}-${s.start.replace(":", "")}`, title: `${k.first}: ${course(c).title || "MEA class"}`, text: [t ? `Teacher: ${t.name}` : ""], url: `${site}/#/my-mea/timetable/session/${c.id}@${s.date}@${s.start}` });
  }
  return out;
}

function ics(events, name) {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MEA//Timetable//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(name)}`, "X-WR-TIMEZONE:Europe/London", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"];
  for (const e of events.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@mea-timetable`, `DTSTAMP:${now}`, `DTSTART:${icsTime(e.date, e.start)}`, `DTEND:${icsTime(e.date, e.end)}`, `SUMMARY:${esc(e.title)}`,
      `DESCRIPTION:${esc([...e.text, "Live online lesson with MEA.", `Open the lesson (sign in to join): ${e.url}`].filter(Boolean).join("\n"))}`, `URL:${e.url}`, "LOCATION:Online", "STATUS:CONFIRMED", "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

export default async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") {
    const key = url.searchParams.get("key") || "";
    const rec = /^[\w-]{40,60}$/.test(key) ? await store().get(`k:${hex(key)}`, { type: "json" }).catch(() => null) : null;
    const owner = rec && (rec.role === "teacher" ? await getTeacher(rec.id) : await getParent(rec.id));
    if (!owner) return err(404, "This calendar link no longer works. Get a new one from your Timetable page on the MEA website.");
    const site = await siteUrl(url.origin);
    const body = ics(await eventsFor(rec.role, rec.id, url.searchParams.get("child"), site), "MEA lessons");
    return new Response(body, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `${url.searchParams.get("download") ? "attachment" : "inline"}; filename="mea-lessons.ics"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
  }
  if (req.method !== "POST") return err(405, "Method not allowed.");
  const payload = readToken(req);
  if (!payload || !["parent", "teacher"].includes(payload.role)) return err(401, "Sign in first.");
  let body; try { body = await req.json(); } catch { body = {}; }
  const mine = `u:${payload.role}:${payload.id}`, cur = await store().get(mine, { type: "json" }).catch(() => null);
  let key = cur && cur.key;
  if (!key || body.reset) {
    if (key) await store().delete(`k:${hex(key)}`);
    key = crypto.randomBytes(32).toString("base64url");
    await store().setJSON(`k:${hex(key)}`, { role: payload.role, id: payload.id });
    await store().setJSON(mine, { key, at: Date.now() });
  }
  return json({ link: `${await siteUrl(url.origin)}/api/calendar?key=${key}` });
};

export const config = { path: "/api/calendar" };
