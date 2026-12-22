/* Which emails parents get: admin switches each kind on or off (Admin → Settings → Emails
   to parents). Account emails (confirm email, password reset, set-up link) are always sent.
   The in-app notification and any phone notification still happen when an email is off. */
import { getNamedStore } from "./store.mjs";

export const PARENT_EMAILS = [
  { key: "requestReceived", group: "Enrolments", label: "Request received / added to waitlist", def: true },
  { key: "placeConfirmed", group: "Enrolments", label: "Place confirmed", def: true },
  { key: "placeReserved", group: "Enrolments", label: "Place reserved — pay the first invoice", def: true },
  { key: "declined", group: "Enrolments", label: "Request declined", def: true },
  { key: "changes", group: "Enrolments", label: "Stop / class change / remove child requests and decisions", def: true },
  { key: "placeEnded", group: "Enrolments", label: "Left a course", def: true },
  { key: "courseFinished", group: "Enrolments", label: "Booked lessons finished", def: false },
  { key: "invoiceIssued", group: "Payments", label: "New invoice", def: true },
  { key: "invoiceSoon", group: "Payments", label: "Payment due in 2 days", def: true },
  { key: "invoiceOverdue", group: "Payments", label: "Overdue invoice reminders", def: true },
  { key: "placeReleased", group: "Payments", label: "Unpaid held place released", def: true },
  { key: "lessonReminder", group: "Lessons", label: "Lesson reminder the day before", def: true },
  { key: "lessonCancelled", group: "Lessons", label: "Lesson cancelled", def: true },
  { key: "homework", group: "Lessons", label: "New homework set", def: false },
  { key: "announcements", group: "Lessons", label: "Announcements", def: true },
  { key: "messages", group: "Messages", label: "New message from a teacher or MEA", def: true },
];
const KEYS = new Set(PARENT_EMAILS.map((x) => x.key));
const store = () => getNamedStore("settings");

export async function getParentEmailSettings() {
  const saved = (await store().get("parent-emails", { type: "json" }).catch(() => null)) || {};
  return Object.fromEntries(PARENT_EMAILS.map((x) => [x.key, typeof saved[x.key] === "boolean" ? saved[x.key] : x.def]));
}
export async function saveParentEmailSettings(patch) {
  const cur = await getParentEmailSettings();
  for (const [k, v] of Object.entries(patch || {})) if (KEYS.has(k)) cur[k] = !!v;
  await store().setJSON("parent-emails", cur);
  return cur;
}
/** Is this kind of parent email switched on? Unknown kinds count as on. */
export async function parentEmailOn(kind) {
  if (!kind || !KEYS.has(kind)) return true;
  return (await getParentEmailSettings())[kind];
}

/* Emails to teachers: one master switch, OFF unless admin turns it on (Settings → Emails).
   While it's off, NOTHING is emailed to any teacher's address — class assignments, new
   students, cancellations, messages, password resets — checked in email.mjs for every send. */
export async function teacherEmailsOn() {
  const v = await store().get("teacher-emails", { type: "json" }).catch(() => null);
  return !!(v && v.on === true);
}
export async function setTeacherEmailsOn(on) { await store().setJSON("teacher-emails", { on: !!on, at: Date.now() }); return !!on; }
