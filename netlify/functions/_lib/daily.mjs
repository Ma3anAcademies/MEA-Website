/* The daily job (runs every morning, see daily-tasks.mjs; admin can also run it from
   Admin → Settings). Each part is safe to repeat: everything it does is
   recorded, so running twice in a day never sends the same email twice.
   1. Families whose leaving date has passed are taken off the class.
   2. Lesson reminders for tomorrow (to parents with "Class and homework reminders" on).
   3. Invoice reminders: 2 days before the due date, then 1 and 7 days overdue.
   4. If switched on: a held place whose first invoice is overdue by N days is released.
   5. If switched on: on the first day of each billing month, every family's invoice is created. */
import { getNamedStore } from "./store.mjs";
import { listEnrolments, setEnrolmentStatus } from "./enrolments.mjs";
import { listClasses } from "./classes.mjs";
import { listCourses } from "./courses.mjs";
import { listAllChildren } from "./children.mjs";
import { getParent } from "./parents.mjs";
import { listAll as listAllInvoices, saveInvoice, cancelInvoice } from "./invoices.mjs";
import { getPricing } from "./pricing-settings.mjs";
import { lessonSkipped, startOfPeriodMonthISO, bookedEndDate } from "./pricing.mjs";
import { generateInvoices } from "./billing.mjs";
import { placeEnded, placeFreed } from "./events.mjs";
import { notifyParent } from "./notifications.mjs";
import { sendNotice } from "./email.mjs";
import { wants, siteUrl } from "./prefs.mjs";
import { pushTo } from "./push.mjs";
import { parentEmailOn } from "./email-settings.mjs";

const store = () => getNamedStore("settings");
const ukToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00Z") - new Date(a + "T12:00:00Z")) / 864e5);
const fmt = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const gbp = (n) => "£" + Number(n || 0).toFixed(2).replace(/\.00$/, "");

export async function runDaily({ force = false } = {}) {
  const today = ukToday(), done = await store().get("daily-run", { type: "json" }).catch(() => null);
  if (!force && done && done.date === today) return { skipped: true, date: today };
  const out = { date: today, left: 0, reminders: 0, invoiceReminders: 0, released: 0, invoices: null };
  const [prices, enrolments, classes, courses, children] = await Promise.all([getPricing(), listEnrolments(), listClasses(), listCourses(), listAllChildren()]);
  const site = await siteUrl();

  // 1. Leaving dates that have passed.
  for (const e of enrolments.filter((x) => x.status === "Active" && x.leaveOn && x.leaveOn < today)) {
    const r = await setEnrolmentStatus(e.id, "Withdrawn"); if (r.enrolment) { out.left++; await placeEnded(r.enrolment, null, { byParent: true }); }
  }

  // 1b. Places booked for a set number of lessons (or until a date) end by themselves once
  //     their last booked lesson has happened: marked Completed, freeing the place.
  for (const e of enrolments.filter((x) => x.status === "Active" && x.billingPeriod === "custom")) {
    const cls = classes.find((c) => c.id === e.classId); if (!cls) continue;
    const end = bookedEndDate(e, cls, prices);
    if (!end || end >= today) continue;
    const r = await setEnrolmentStatus(e.id, "Completed", { reason: e.freeOnly ? "Free lesson taken" : "All booked lessons have taken place", by: "Automatic" });
    if (!r.enrolment) continue;
    e.status = "Completed"; out.finished = (out.finished || 0) + 1;
    const k = children.find((c) => c.id === e.childId), co = courses.find((c) => c.id === cls.courseId);
    if (k) await notifyParent(k.parentId, { type: "Enrolments", childId: k.id, text: `${k.first}'s booked lesson${e.customLessons === 1 ? "" : "s"} in ${co ? co.title : "the class"} ${e.customLessons === 1 ? "has" : "have"} finished. You can enrol again any time.`, route: "/my-mea/courses/find" }, { kind: "courseFinished", email: { subject: `${k.first}'s ${co ? co.title : "lessons"}: all booked lessons done`, heading: "Booked lessons finished", paragraphs: [`${k.first}'s booked lesson${e.customLessons === 1 ? "" : "s"} in ${co ? co.title : "the class"} ${e.customLessons === 1 ? "has" : "have"} now taken place, so the place has ended.`, "If you'd like more lessons, you can enrol again from My MEA."], button: { label: "Find a course", route: "/my-mea/courses/find" } } });
    await placeFreed(cls);
  }

  // 2. Lesson reminders for tomorrow, one email per family.
  const tomorrow = addDays(today, 1), dow = new Date(tomorrow + "T12:00:00Z").getUTCDay(), perParent = new Map();
  for (const cls of classes.filter((c) => c.status === "Running" && c.startDate <= tomorrow && c.endDate >= tomorrow)) {
    const slots = (cls.days || []).filter((d) => d.d === dow); if (!slots.length || lessonSkipped(tomorrow, cls, prices)) continue;
    const co = courses.find((c) => c.id === cls.courseId);
    for (const e of enrolments.filter((x) => x.classId === cls.id && x.status === "Active" && !lessonSkipped(tomorrow, cls, prices, x))) {
      const k = children.find((c) => c.id === e.childId); if (!k) continue;
      const list = perParent.get(k.parentId) || [];
      slots.forEach((s) => list.push(`• ${k.first}: ${co ? co.title : "Class"}, ${s.start}–${s.end}${cls.meetingUrl ? ` — join: ${cls.meetingUrl}` : ""}`));
      perParent.set(k.parentId, list);
    }
  }
  const remindKey = `reminded:${tomorrow}`, reminded = (await store().get(remindKey, { type: "json" }).catch(() => null)) || {};
  for (const [parentId, lines] of perParent) {
    if (reminded[parentId]) continue;
    await pushTo(parentId, { title: "Lessons tomorrow", body: lines.map((l) => l.replace(/^• /, "").replace(/ — join: .*/, "")).join("; "), url: "/#/my-mea/timetable", tag: "remind-" + tomorrow });
    reminded[parentId] = true;
    if (!(await parentEmailOn("lessonReminder")) || !(await wants(parentId, "reminders"))) continue;
    const p = await getParent(parentId); if (!p) continue;
    await sendNotice({ to: p.email, name: p.name, subject: `Lesson reminder: tomorrow, ${fmt(tomorrow)}`, heading: "Lessons tomorrow", paragraphs: [`A reminder of tomorrow's lessons (${fmt(tomorrow)}, UK time):`, lines.join("\n"), "You'll also find the Join class button in My MEA → Timetable."], button: { label: "Open timetable", link: `${site}/#/my-mea/timetable` } });
    out.reminders++;
  }
  // Teachers with the app get a phone reminder of tomorrow's lessons too.
  const perTeacher = new Map();
  for (const cls of classes.filter((c) => c.teacherId && c.status === "Running" && c.startDate <= tomorrow && c.endDate >= tomorrow)) {
    const slots = (cls.days || []).filter((d) => d.d === dow); if (!slots.length || lessonSkipped(tomorrow, cls, prices)) continue;
    if (!enrolments.some((x) => x.classId === cls.id && x.status === "Active")) continue;
    const co = courses.find((c) => c.id === cls.courseId);
    perTeacher.set(cls.teacherId, [...(perTeacher.get(cls.teacherId) || []), ...slots.map((s) => `${co ? co.title : "Class"} ${s.start}`)]);
  }
  for (const [tid, lines] of perTeacher) if (!reminded["t:" + tid]) { await pushTo(tid, { title: "Teaching tomorrow", body: lines.join("; "), url: "/#/teacher/timetable", tag: "remind-" + tomorrow }); reminded["t:" + tid] = true; }
  await store().setJSON(remindKey, reminded);

  // 3 & 4. Invoice reminders, and releasing unpaid held places.
  for (const inv of (await listAllInvoices()).filter((i) => i.status === "Due" && i.dueDate)) {
    const until = daysBetween(today, inv.dueDate), over = -until;
    if (prices.releaseUnpaidDays > 0 && over >= prices.releaseUnpaidDays && (inv.enrolmentIds || []).length) {
      const held = enrolments.filter((e) => inv.enrolmentIds.includes(e.id) && e.status === "Awaiting Payment");
      if (held.length) {
        for (const e of held) { await setEnrolmentStatus(e.id, "Withdrawn"); await placeFreed(classes.find((c) => c.id === e.classId)); out.released++; }
        await cancelInvoice(inv.parentId, inv.id, `Place released: not paid ${over} days after the due date`);
        await notifyParent(inv.parentId, { type: "Payments", text: `The place held for invoice ${inv.id} has been released because it wasn't paid. Contact us if you'd still like it.`, route: "/my-mea/payments" }, { email: { subject: "Your held place has been released", heading: "Place released", paragraphs: [`Invoice ${inv.id} (${gbp(inv.total)}) was due on ${fmt(inv.dueDate)} and hasn't been paid, so the place it was holding has been released.`, "If you'd still like a place, please contact us and we'll see what's available."], button: { label: "Contact us", route: "/my-mea/support" } }, pref: "always", kind: "placeReleased" });
        continue;
      }
    }
    const flag = until === 2 ? "remindedSoon" : over >= 7 ? "remindedOverdue7" : over >= 1 ? "remindedOverdue1" : null;
    if (!flag || inv[flag]) continue;
    const overdue = flag !== "remindedSoon";
    await pushTo(inv.parentId, { title: overdue ? "Invoice overdue" : "Payment due soon", body: `${inv.period}: ${gbp(inv.total)}${overdue ? " is overdue" : " is due " + fmt(inv.dueDate)}.`, url: "/#/my-mea/payments/invoices/" + inv.id });
    await saveInvoice({ ...inv, [flag]: true });
    if (!(await parentEmailOn(overdue ? "invoiceOverdue" : "invoiceSoon"))) continue;
    const p = await getParent(inv.parentId); if (!p) continue;
    await sendNotice({ to: p.email, name: p.name, subject: overdue ? `Invoice overdue: ${gbp(inv.total)} (${inv.id})` : `Invoice due in 2 days: ${gbp(inv.total)}`, heading: overdue ? "Your invoice is overdue" : "Payment reminder", paragraphs: [overdue ? `Invoice ${inv.id} (${inv.period}) for ${gbp(inv.total)} was due on ${fmt(inv.dueDate)} and is still unpaid.` : `Invoice ${inv.id} (${inv.period}) for ${gbp(inv.total)} is due on ${fmt(inv.dueDate)}.`, overdue ? "Please pay as soon as you can, or contact us if anything's wrong." : "You can pay online in My MEA → Payments."], button: { label: "View and pay", link: `${site}/#/my-mea/payments/invoices/${inv.id}` } });
    out.invoiceReminders++;
  }

  // 5. Automatic monthly invoices, once per billing month.
  if (prices.autoInvoices) {
    const key = startOfPeriodMonthISO(today, prices.billingMonthStart), last = await store().get("auto-invoices", { type: "json" }).catch(() => null);
    if (key === today && (!last || last.period !== key)) {
      const label = new Date(today + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
      out.invoices = await generateInvoices({ period: label, dueDate: addDays(today, 7) });
      await store().setJSON("auto-invoices", { period: key, at: Date.now(), ...out.invoices });
    }
  }
  await store().setJSON("daily-run", { date: today, at: Date.now(), ...out });
  return out;
}
export const lastDailyRun = () => store().get("daily-run", { type: "json" }).catch(() => null);
