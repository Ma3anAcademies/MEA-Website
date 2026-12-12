/* What families, teachers and the MEA team are told when things happen to a place in a
   class. Each sends an in-portal notification to the parent and/or an email. Nothing here
   ever throws: a failed email must never undo the action that triggered it. */
import { getClass } from "./classes.mjs";
import { getCourse } from "./courses.mjs";
import { getTeacher } from "./teachers.mjs";
import { listAllChildren } from "./children.mjs";
import { getParent } from "./parents.mjs";
import { getPricing } from "./pricing-settings.mjs";
import { listEnrolments } from "./enrolments.mjs";
import { notifyParent } from "./notifications.mjs";
import { emailAdmins } from "./recipients.mjs";
import { sendNotice } from "./email.mjs";
import { pushTo } from "./push.mjs";
import { siteUrl, wants } from "./prefs.mjs";

const gbp = (n) => "£" + Number(n || 0).toFixed(2).replace(/\.00$/, "");
const fmt = (iso) => (iso ? new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const when = (cls) => (cls.days || []).map((d) => `${DAYS[d.d]}s ${d.start}–${d.end}`).join(", ");

/** Everything about one enrolment, for writing messages. */
export async function describe(enrolment) {
  const cls = await getClass(enrolment.classId);
  const [course, teacher, children] = await Promise.all([cls ? getCourse(cls.courseId) : null, cls && cls.teacherId ? getTeacher(cls.teacherId) : null, listAllChildren()]);
  const child = children.find((c) => c.id === enrolment.childId) || null;
  return { cls, course, teacher, child, title: course ? course.title : "the class", when: cls ? when(cls) : "" };
}
const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { console.error("event failed", e); } };

export const requestReceived = safe(async (enrolment, origin) => {
  const d = await describe(enrolment); if (!d.child) return;
  const parent = await getParent(d.child.parentId);
  const waitlisted = enrolment.status === "Waitlisted";
  await notifyParent(d.child.parentId, { type: "Enrolments", childId: d.child.id, text: waitlisted ? `${d.child.first} is on the waitlist for ${d.title}. We'll tell you if a place opens.` : `Enrolment requested: ${d.title} for ${d.child.first} is waiting for confirmation.`, route: "/my-mea/courses" },
    waitlisted ? { kind: "requestReceived", email: { subject: `${d.child.first} is on the waitlist for ${d.title}`, heading: "You're on the waitlist", paragraphs: [`${d.title} (${d.when}) is full at the moment, so ${d.child.first} is on the waitlist.`, "We'll email you as soon as a place opens up."], button: { label: "View My Courses" } }, origin } : { origin });
  await emailAdmins("enrolments", { subject: `New ${waitlisted ? "waitlist" : "enrolment"} request: ${d.child.first} ${d.child.last} – ${d.title}`, heading: waitlisted ? "New waitlist request" : "New enrolment request", paragraphs: [`${parent ? parent.name : "A parent"} has asked for ${d.child.first} ${d.child.last} (${d.child.stage}) to join ${d.title} (${d.when}).`, "Approve or decline it in Admin → Enrolments."], button: { label: "Open Enrolments", link: `${await siteUrl(origin)}/#/admin/enrolments` } });
});

export const o2oRequested = safe(async (request, child, origin) => {
  const parent = await getParent(child.parentId);
  await notifyParent(child.parentId, { type: "Enrolments", childId: child.id, text: `One-to-one ${request.subject} requested for ${child.first}. We'll be in touch to arrange a time.`, route: "/my-mea/courses" }, { origin });
  await emailAdmins("enrolments", { subject: `New one-to-one request: ${child.first} ${child.last}`, heading: "New one-to-one request", paragraphs: [`${parent ? parent.name : "A parent"} has asked for one-to-one ${request.subject} lessons for ${child.first} ${child.last} (${child.stage}).`, "Arrange a teacher and time in Admin → Enrolments."], button: { label: "Open Enrolments", link: `${await siteUrl(origin)}/#/admin/enrolments` } });
});

/** The child is on the class (Active): tell the parent, and the teacher. */
export const placeConfirmed = safe(async (enrolment, { freeLesson = false, invoice = null, origin } = {}) => {
  const d = await describe(enrolment); if (!d.child) return;
  const paras = freeLesson
    ? [`${d.child.first}'s place in ${d.title} (${d.when}) is confirmed.`, `The first lesson${d.teacher ? " with " + d.teacher.name : ""} is free, so there's nothing to pay before it.`, invoice ? `The invoice for the other lessons (${gbp(invoice.total)}) is due on ${fmt(invoice.dueDate)}, after the free lesson.` : ""]
    : [`${d.child.first}'s place in ${d.title} (${d.when}) is confirmed.`, "You can see lessons, join links and resources in My MEA."];
  await notifyParent(d.child.parentId, { type: "Enrolments", childId: d.child.id, text: freeLesson ? `Place confirmed: ${d.child.first} is enrolled in ${d.title}. The first lesson is free.` : `Enrolment confirmed: ${d.child.first} is now enrolled in ${d.title}.`, route: "/my-mea/courses" },
    { kind: "placeConfirmed", email: { subject: `Place confirmed: ${d.child.first} – ${d.title}`, heading: "Place confirmed", paragraphs: paras, button: { label: "Open My MEA", route: "/my-mea/timetable" } }, origin });
  await teacherNewStudent(d, origin);
});

async function teacherNewStudent(d, origin) {
  if (!d.teacher || !d.teacher.email || !(await wants(d.teacher.id, "email"))) return;
  const prices = await getPricing(), active = (await listEnrolments()).filter((e) => e.classId === d.cls.id && e.status === "Active").length;
  const hidden = d.cls.kind !== "o2o" && d.cls.capacity > 1 && active < (prices.minStudents || 1);
  await pushTo(d.teacher.id, { title: `New student in ${d.title}`, body: `${d.child.first} ${d.child.last} has joined (${active} student${active === 1 ? "" : "s"} now).`, url: "/#/teacher/classes" });
  await sendNotice({ to: d.teacher.email, name: d.teacher.name, subject: `New student in ${d.title}`, heading: "A new student has joined", paragraphs: [`${d.child.first} ${d.child.last} (${d.child.stage}) has joined ${d.title} (${d.when}). The class now has ${active} student${active === 1 ? "" : "s"}.`, hidden ? `You'll see this class in your portal once ${prices.minStudents} students have joined.` : ""], button: { label: "Open Teacher Portal", link: `${await siteUrl(origin)}/#/teacher/classes` } });
}

/** Accepted, but the first invoice has to be paid before the child can attend. */
export const placeReserved = safe(async (enrolment, invoice, origin) => {
  const d = await describe(enrolment); if (!d.child) return;
  await notifyParent(d.child.parentId, { type: "Payments", childId: d.child.id, text: `${d.child.first}'s place in ${d.title} is reserved — pay the first invoice (${gbp(invoice.total)}, due ${fmt(invoice.dueDate)}) to confirm it.`, route: "/my-mea/payments/invoices/" + invoice.id },
    { kind: "placeReserved", email: { subject: `Place reserved: ${d.child.first} – ${d.title}`, heading: "Your place is reserved", paragraphs: [`Good news — we've accepted ${d.child.first} into ${d.title} (${d.when}).`, `To confirm the place, please pay the first invoice: ${gbp(invoice.total)}, due ${fmt(invoice.dueDate)}.`], button: { label: "View and pay the invoice", route: "/my-mea/payments/invoices/" + invoice.id } }, pref: "always", origin });
});

export const placeDeclined = safe(async (enrolment, origin) => {
  const d = await describe(enrolment); if (!d.child) return;
  await notifyParent(d.child.parentId, { type: "Enrolments", childId: d.child.id, text: `Your request for ${d.title} (${d.child.first}) could not be accepted. Please contact us and we'll help find another option.`, route: "/my-mea/courses" },
    { kind: "declined", email: { subject: `About your request for ${d.title}`, heading: "We couldn't accept this request", paragraphs: [`Unfortunately we couldn't accept ${d.child.first}'s request for ${d.title} (${d.when}).`, "Please get in touch through Help & Support and we'll help find another class or time."], button: { label: "Contact us", route: "/my-mea/support" } }, origin });
});

/** Withdrawn by admin, or a family's leaving date has passed. Also tells admin if someone is waiting for the freed place. */
export const placeEnded = safe(async (enrolment, origin, { byParent = false } = {}) => {
  const d = await describe(enrolment); if (!d.child) return;
  await notifyParent(d.child.parentId, { type: "Enrolments", childId: d.child.id, text: `${d.child.first} has left ${d.title}.`, route: "/my-mea/courses" },
    { kind: "placeEnded", email: { subject: `${d.child.first} has left ${d.title}`, heading: "Class place ended", paragraphs: [`${d.child.first}'s place in ${d.title} has now ended${byParent ? ", as you asked" : ""}.`, "Thank you for learning with MEA. You can enrol again any time from Find a Course."], button: { label: "Open My MEA", route: "/my-mea/courses" } }, origin });
  await placeFreed(d.cls, origin);
});
export const placeFreed = safe(async (cls, origin) => {
  if (!cls) return;
  const waiting = (await listEnrolments()).filter((e) => e.classId === cls.id && e.status === "Waitlisted").length;
  if (!waiting) return;
  const course = await getCourse(cls.courseId);
  await emailAdmins("enrolments", { subject: `A place opened in ${course ? course.title : "a class"} (${waiting} waiting)`, heading: "A place has opened up", paragraphs: [`A place has become free in ${course ? course.title : "a class"} (${when(cls)}), and ${waiting} ${waiting === 1 ? "child is" : "children are"} on the waitlist.`, "Offer the place in Admin → Enrolments (filter: Waitlisted)."], button: { label: "Open Enrolments", link: `${await siteUrl(origin)}/#/admin/enrolments?status=Waitlisted` } });
});

/** Course changes. Requests from a family (stopRequest, move, undo) are confirmed to them and
    sent to admin; admin's decisions (stop = approved with a leaving date, stopDeclined) go to
    the family only. */
export const parentChange = safe(async (enrolment, kind, detail, origin) => {
  const d = await describe(enrolment); if (!d.child) return;
  const parent = await getParent(d.child.parentId), k = d.child.first;
  const T = {
    stopRequest: { txt: `We've received your request to stop ${k}'s ${d.title}. MEA will confirm the last lesson date with you.`, subj: "request to stop received", head: "Request received", admin: ["asked to stop", "A family has asked to stop a course"] },
    stop: { txt: `Confirmed: ${k}'s last lesson in ${d.title} will be on or before ${fmt(detail)}. You won't be charged for lessons after that.`, subj: "leaving date confirmed", head: "Leaving date confirmed" },
    stopDeclined: { txt: `About your request to stop ${k}'s ${d.title}: ${detail}`, subj: "about your request to stop", head: "About your request" },
    move: { txt: `We've received your request to move ${k} to ${detail}. We'll confirm whether a place is available.`, subj: "class change requested", head: "Class change requested", admin: ["class change request for", "Class change request"] },
    undo: { txt: `Got it — ${k} carries on with ${d.title} as before.`, subj: "carrying on", head: "Request cancelled", admin: ["change cancelled for", "A family changed their mind"] },
  }[kind];
  if (!T) return;
  await notifyParent(d.child.parentId, { type: "Enrolments", childId: d.child.id, text: T.txt, route: "/my-mea/courses/" + enrolment.id }, { kind: "changes", email: { subject: `${d.title}: ${T.subj}`, heading: T.head, paragraphs: [T.txt], button: { label: "Open My MEA" } }, origin });
  if (T.admin) await emailAdmins("enrolments", { subject: `${parent ? parent.name : "A parent"}: ${T.admin[0]} ${k} – ${d.title}`, heading: T.admin[1], paragraphs: [`${parent ? parent.name : "A parent"} — ${T.txt}`, enrolment.stopRequest && enrolment.stopRequest.reason ? `Their reason: ${enrolment.stopRequest.reason}` : "", "Approve or decline it in Admin → Enrolments."].filter(Boolean), button: { label: "Open Enrolments", link: `${await siteUrl(origin)}/#/admin/enrolments` } });
});

/** A new invoice for a family (essential email: always sent). */
export const invoiceIssued = safe(async (invoice, origin) => {
  await notifyParent(invoice.parentId, { type: "Payments", text: `New invoice ${invoice.id}: ${gbp(invoice.total)}, due ${fmt(invoice.dueDate)}.`, route: "/my-mea/payments/invoices/" + invoice.id },
    { kind: "invoiceIssued", email: { subject: `New invoice from MEA: ${gbp(invoice.total)} due ${fmt(invoice.dueDate)}`, heading: "New invoice", paragraphs: [`Invoice ${invoice.id} (${invoice.period}) for ${gbp(invoice.total)} is due on ${fmt(invoice.dueDate)}.`, (invoice.lines || []).map((l) => `• ${l.child}: ${l.desc} — ${gbp(l.amount)}`).join("\n")], button: { label: "View and pay", route: "/my-mea/payments/invoices/" + invoice.id } }, pref: "always", origin });
});
