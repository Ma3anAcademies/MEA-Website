/* The monthly invoice run: one invoice per family with active places, each line costed
   from that class's real lessons in the family's chosen billing period. Safe to run more
   than once — a place is never billed twice for the same billing month (or term, or
   custom block), so pressing the button twice, or the automatic run, can't double-charge. */
import { listEnrolments, setEnrolmentFlags } from "./enrolments.mjs";
import { listAllChildren } from "./children.mjs";
import { listClasses } from "./classes.mjs";
import { listCourses } from "./courses.mjs";
import { listTeachers } from "./teachers.mjs";
import { getPricing } from "./pricing-settings.mjs";
import { periodTotal, startOfPeriodMonthISO, monthWindow } from "./pricing.mjs";
import { createInvoice } from "./invoices.mjs";
import { freeLessonEligible, minusOneLesson } from "./freelesson.mjs";
import { invoiceIssued } from "./events.mjs";

const today = () => new Date().toISOString().slice(0, 10);

/** Marks what a place has been billed for, so it's never billed for it again. */
export function billedMarks(e, cls, prices) {
  const p = e.billingPeriod === "term" ? "term" : e.billingPeriod === "custom" ? "custom" : "month";
  if (p === "month") return { billedMonths: [...new Set([...(e.billedMonths || []), ...monthWindow(cls, today(), prices, e).months])] };
  if (p === "term") return { billedTermEnd: cls.endDate };
  return { customBilled: true };
}
export function alreadyBilled(e, cls, prices) {
  const p = e.billingPeriod === "term" ? "term" : e.billingPeriod === "custom" ? "custom" : "month";
  if (p === "month") return (e.billedMonths || []).includes(startOfPeriodMonthISO(today(), prices.billingMonthStart));
  if (p === "term") return e.billedTermEnd === cls.endDate;
  return !!e.customBilled;
}

export async function generateInvoices({ period, dueDate, siblingDiscountPct, origin }) {
  const [allEnrolments, allChildren, allClasses, allCourses, prices, teachers] = await Promise.all([listEnrolments(), listAllChildren(), listClasses(), listCourses(), getPricing(), listTeachers()]);
  const realTeacherIds = new Set(teachers.map((t) => t.id));
  const byParent = new Map(), marks = [];
  let skipped = 0;
  for (const e of allEnrolments.filter((x) => x.status === "Active")) {
    const child = allChildren.find((c) => c.id === e.childId); if (!child) continue;
    const cls = allClasses.find((c) => c.id === e.classId); if (!cls) continue;
    const course = allCourses.find((c) => c.id === cls.courseId); if (!course) continue;
    if (alreadyBilled(e, cls, prices)) { skipped++; continue; }
    const period_ = e.billingPeriod === "term" ? "term" : e.billingPeriod === "custom" ? "custom" : "month";
    const { feePerLesson, lessons, total: grossTotal } = periodTotal(cls, course, period_, null, e, prices);
    if (lessons < 1) continue;
    const free = freeLessonEligible(e, cls, allEnrolments, allClasses, { realTeacherIds });
    const teacher = free ? teachers.find((t) => t.id === cls.teacherId) : null;
    const rawTotal = free ? minusOneLesson(grossTotal, feePerLesson, lessons) : grossTotal;
    const bundlePct = Math.max(0, Math.min(100, Number(e.bundleDiscountPct) || 0));
    const total = bundlePct ? Math.round(rawTotal * (1 - bundlePct / 100) * 100) / 100 : rawTotal;
    const label = period_ === "term" ? "this term" : period_ === "custom" ? "one-off block" : "this month";
    const desc = `${course.title} (${lessons} lesson${lessons === 1 ? "" : "s"} × £${feePerLesson.toFixed(2)}, ${label}${free ? `, first lesson${teacher ? " with " + teacher.name : ""} free` : ""}${bundlePct ? `, ${bundlePct}% multi-course discount applied` : ""})`;
    marks.push([e.id, { firstBilled: true, ...(free ? { freeLessonApplied: true } : {}), ...billedMarks(e, cls, prices) }]);
    const list = byParent.get(child.parentId) || []; list.push({ child: child.first, desc, amount: total }); byParent.set(child.parentId, list);
  }
  const label = period || new Date().toLocaleString("en-GB", { month: "long", year: "numeric" });
  const due = dueDate || new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const sib = siblingDiscountPct != null ? Number(siblingDiscountPct) : Number(prices.siblingDiscount || 0);
  const created = [];
  for (const [parentId, lines] of byParent) {
    const kids = new Set(lines.map((l) => l.child));
    const { invoice } = await createInvoice({ parentId, period: label, dueDate: due, lines, discountPct: kids.size >= 2 ? sib : 0 });
    if (invoice) { created.push(invoice); await invoiceIssued(invoice, origin); }
  }
  for (const [id, flags] of marks) await setEnrolmentFlags(id, flags);
  return { created: created.length, skipped };
}
