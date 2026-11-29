import { readToken } from "./_lib/auth.mjs";
import { listEnrolments, requestEnrolment, setEnrolmentStatus, moveEnrolment, getEnrolment, adminEnrol, setBillingPeriod, markCustomBilled, setEnrolmentFlags } from "./_lib/enrolments.mjs";
import { listChildren, listAllChildren } from "./_lib/children.mjs";
import { listClasses, getClass } from "./_lib/classes.mjs";
import { getCourse } from "./_lib/courses.mjs";
import { createInvoice, markPaid } from "./_lib/invoices.mjs";
import { listTeachers } from "./_lib/teachers.mjs";
import { freeLessonEligible, nextLessonDate } from "./_lib/freelesson.mjs";
import { adminCan } from "./_lib/auth.mjs";
import { periodTotal } from "./_lib/pricing.mjs";
import { getPricing } from "./_lib/pricing-settings.mjs";
import { billedMarks } from "./_lib/billing.mjs";
import { requestReceived, placeConfirmed, placeReserved, placeDeclined, placeEnded, placeFreed, parentChange } from "./_lib/events.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

/** Admin accepting a request (or offering a waitlisted child a place) no longer
    puts the child straight on the roster. Instead it bills the required first
    payment immediately as a one-off invoice and holds the enrolment as
    "Awaiting Payment" — still occupying the seat, just not yet attending —
    until that invoice clears (see markPaid in _lib/invoices.mjs, which flips
    it to Active the moment payment is confirmed, by Stripe or by hand). */
async function acceptWithFirstPayment(existing, origin) {
  const cls = await getClass(existing.classId);
  if (!cls) return { error: "That class could not be found." };
  const course = await getCourse(cls.courseId);
  if (!course) return { error: "That course could not be found." };
  const child = (await listAllChildren()).find((c) => c.id === existing.childId);
  if (!child) return { error: "That child could not be found." };
  const period = existing.billingPeriod === "term" ? "term" : existing.billingPeriod === "custom" ? "custom" : "month";
  const prices = await getPricing();
  const { feePerLesson, lessons, total: grossTotal } = periodTotal(cls, course, period, null, existing, prices);
  const bundlePct = Math.max(0, Math.min(100, Number(existing.bundleDiscountPct) || 0));
  const discounted = (t) => (bundlePct ? Math.round(t * (1 - bundlePct / 100) * 100) / 100 : t);
  const [allEnrolments, allClasses, teachers] = await Promise.all([listEnrolments(), listClasses(), listTeachers()]);
  const realTeacherIds = new Set(teachers.map((t) => t.id));
  const free = freeLessonEligible(existing, cls, allEnrolments, allClasses, { firstPayment: true, realTeacherIds });

  if (free) {
    // First lesson with this teacher is free: no payment needed to start. The child goes
    // straight onto the class, and any further lessons in the chosen period are invoiced
    // separately, due after the free lesson.
    const teacher = teachers.find((t) => t.id === cls.teacherId);
    const { error: statusError } = await setEnrolmentStatus(existing.id, "Active");
    if (statusError) return { error: statusError };
    await setEnrolmentFlags(existing.id, { firstBilled: true, freeLessonApplied: true, ...billedMarks(existing, cls, prices) });
    const rest = Math.max(0, lessons - 1), today = new Date().toISOString().slice(0, 10);
    let invoice = null;
    if (rest > 0) {
      const first = nextLessonDate(cls, today) || today;
      const due = new Date(first + "T12:00:00Z"); due.setUTCDate(due.getUTCDate() + 2);
      const desc = `${course.title} (first lesson${teacher ? " with " + teacher.name : ""} free, then ${rest} lesson${rest === 1 ? "" : "s"} × £${feePerLesson.toFixed(2)}${bundlePct ? `, ${bundlePct}% multi-course discount applied` : ""})`;
      ({ invoice } = await createInvoice({ parentId: child.parentId, period: "After the free first lesson", dueDate: due.toISOString().slice(0, 10), lines: [{ child: child.first, desc, amount: discounted(Math.round(feePerLesson * rest * 100) / 100) }] }));
    }
    const enrolment = await getEnrolment(existing.id);
    await placeConfirmed(enrolment, { freeLesson: true, invoice, origin });
    return { enrolment, invoice, freeLesson: true };
  }

  const total = discounted(grossTotal);
  const desc = `${course.title} (${lessons} lesson${lessons === 1 ? "" : "s"} × £${feePerLesson.toFixed(2)}, first payment${bundlePct ? `, ${bundlePct}% multi-course discount applied` : ""})`;
  const dueDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { invoice, error } = await createInvoice({ parentId: child.parentId, period: "First payment", dueDate, lines: [{ child: child.first, desc, amount: total }], enrolmentIds: [existing.id] });
  if (error) return { error };
  const { error: statusError } = await setEnrolmentStatus(existing.id, "Awaiting Payment");
  if (statusError) return { error: statusError };
  await setEnrolmentFlags(existing.id, { firstBilled: true, ...billedMarks(existing, cls, prices) });
  if (total <= 0) { await markPaid(child.parentId, invoice.id, { manual: true }); return { enrolment: await getEnrolment(existing.id), invoice: { ...invoice, status: "Paid" } }; }
  await placeReserved(existing, invoice, origin);
  return { enrolment: await getEnrolment(existing.id), invoice };
}

const PARENT_ACTIONS = new Set(["stop", "undoStop", "pause", "unpause", "move", "cancelMove"]);
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const todayISO = () => new Date().toISOString().slice(0, 10);
const NOTICE_DAYS = 7; // the Terms: cancel or pause with 7 days' notice

export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");
  const origin = new URL(req.url).origin;

  if (req.method === "GET") {
    const all = await listEnrolments();
    if (payload.role === "admin") return json({ enrolments: all });
    if (payload.role === "parent") {
      const mine = new Set((await listChildren(payload.id)).map((c) => c.id));
      return json({ enrolments: all.filter((e) => mine.has(e.childId)) });
    }
    if (payload.role === "teacher") {
      const myClassIds = new Set((await listClasses()).filter((c) => c.teacherId === payload.id).map((c) => c.id));
      return json({ enrolments: all.filter((e) => myClassIds.has(e.classId) && e.status === "Active").map(({ billedMonths, billedTermEnd, bundleDiscountPct, ...e }) => e) });
    }
    return err(403, "Not available for this account type.");
  }

  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }

  if (req.method === "POST") {
    const opts = { customLessons: body.customLessons, customUntil: body.customUntil, bundleDiscountPct: body.bundleDiscountPct };
    if (payload.role === "admin") {
      if (!(await adminCan(payload, "enrolments")) && !(await adminCan(payload, "teachers"))) return err(403, "Your account doesn't have access to this area.");
      if (!body.childId || !body.classId) return err(400, "Missing child or class.");
      const { enrolment, error } = await adminEnrol(body.childId, body.classId, body.billingPeriod, opts);
      if (error) return err(400, error);
      // Arranged one-to-one lessons: same rule as an approved request (first lesson free,
      // or pay the first invoice before starting).
      if (body.awaitPayment) {
        const result = await acceptWithFirstPayment(enrolment, origin);
        if (result.error) return err(400, result.error);
        await logAction(payload, "Arranged a lesson", enrolment.id);
        return json({ enrolment: result.enrolment, invoice: result.invoice, freeLesson: !!result.freeLesson });
      }
      await placeConfirmed(enrolment, { origin });
      await logAction(payload, "Added a student to a class", `${enrolment.childId} → ${enrolment.classId}`);
      return json({ enrolment });
    }
    if (payload.role !== "parent") return err(403, "Only a parent account can request enrolment.");
    const mine = new Set((await listChildren(payload.id)).map((c) => c.id));
    if (!body.childId || !mine.has(body.childId)) return err(403, "That child does not belong to your account.");
    const { enrolment, error } = await requestEnrolment(body.childId, body.classId, body.billingPeriod, opts);
    if (error) return err(400, error);
    await requestReceived(enrolment, origin);
    return json({ enrolment });
  }

  if (req.method === "PATCH") {
    const { id, status, classId, billingPeriod, action } = body || {};
    if (!id) return err(400, "Missing enrolment id.");
    const existing = await getEnrolment(id);
    if (!existing) return err(404, "Enrolment not found.");

    if (payload.role === "parent") {
      const mine = new Set((await listChildren(payload.id)).map((c) => c.id));
      if (!mine.has(existing.childId)) return err(403, "That enrolment does not belong to your account.");
      // Cancelling a request that hasn't started yet.
      if (!action) {
        if (status !== "Withdrawn" || classId || !["Pending Confirmation", "Waitlisted", "Awaiting Payment"].includes(existing.status)) return err(403, "You can only cancel a request that hasn't started yet.");
        const r = await setEnrolmentStatus(id, "Withdrawn");
        if (r.error) return err(400, r.error);
        if (existing.status === "Awaiting Payment") await placeFreed(await getClass(existing.classId), origin);
        return json({ enrolment: r.enrolment });
      }
      if (!PARENT_ACTIONS.has(action)) return err(400, "Unknown request.");
      if (existing.status !== "Active") return err(400, "This can only be changed for a course your child is attending.");
      const notice = addDays(todayISO(), NOTICE_DAYS);
      let patch, kind, detail;
      if (action === "stop") { patch = { leaveOn: notice, pause: null }; kind = "stop"; detail = notice; }
      else if (action === "undoStop") { patch = { leaveOn: null }; kind = "undo"; }
      else if (action === "pause") {
        const until = String(body.until || "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until <= notice) return err(400, `Choose a date after ${notice} (pauses start after ${NOTICE_DAYS} days' notice).`);
        if (until > addDays(notice, 120)) return err(400, "A pause can be up to about 4 months. For longer, stop the course and enrol again later.");
        patch = { pause: { from: notice, until } }; kind = "pause"; detail = `from ${notice} to ${until}`;
      }
      else if (action === "unpause") { patch = { pause: null }; kind = "undo"; }
      else if (action === "move") {
        const target = await getClass(body.classId), from = await getClass(existing.classId);
        if (!target || target.id === existing.classId || target.courseId !== from.courseId && !(await sameLevel(target, from))) return err(400, "Choose another time for the same course.");
        if (!target.enrolOpen || target.status !== "Running") return err(400, "That class isn't taking new students.");
        const course = await getCourse(target.courseId);
        patch = { moveRequest: { classId: target.id, at: Date.now() } }; kind = "move"; detail = `${course ? course.title : "another class"} (${(target.days || []).map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.d] + " " + d.start).join(", ")})`;
      }
      else if (action === "cancelMove") { patch = { moveRequest: null }; kind = "undo"; }
      await setEnrolmentFlags(id, patch);
      const updated = await getEnrolment(id);
      await parentChange(updated, kind, detail, origin);
      return json({ enrolment: updated });
    }

    if (payload.role !== "admin") return err(403, "Only admin can manage enrolments.");
    if (!(await adminCan(payload, "enrolments"))) return err(403, "Your account doesn't have access to this area.");
    // Approving a family's request to change class / dismissing it.
    if (action === "approveMove" || action === "dismissMove") {
      if (!existing.moveRequest) return err(400, "There's no class change request on this place.");
      if (action === "dismissMove") { await setEnrolmentFlags(id, { moveRequest: null }); await logAction(payload, "Declined a class change", id); return json({ enrolment: await getEnrolment(id) }); }
      const target = await getClass(existing.moveRequest.classId);
      if (!target) return err(404, "That class no longer exists.");
      const filled = (await listEnrolments()).filter((e) => e.classId === target.id && ["Active", "Pending Confirmation", "Awaiting Payment"].includes(e.status)).length;
      if (filled >= target.capacity) return err(400, "That class is full. Increase its capacity first, or decline the request.");
      const from = await getClass(existing.classId);
      await moveEnrolment(id, target.id); await setEnrolmentFlags(id, { moveRequest: null });
      const moved = await getEnrolment(id);
      await placeConfirmed(moved, { origin });
      await placeFreed(from, origin);
      await logAction(payload, "Approved a class change", id);
      return json({ enrolment: moved });
    }
    // Accepting a request, or offering a waitlisted child a place.
    if (status === "Active" && ["Pending Confirmation", "Waitlisted"].includes(existing.status) && !classId) {
      const result = await acceptWithFirstPayment(existing, origin);
      if (result.error) return err(400, result.error);
      await logAction(payload, "Approved an enrolment", id);
      return json({ enrolment: result.enrolment, invoice: result.invoice, freeLesson: !!result.freeLesson });
    }
    const from = classId ? await getClass(existing.classId) : null;
    const result = classId ? await moveEnrolment(id, classId) : billingPeriod ? await setBillingPeriod(id, billingPeriod) : await setEnrolmentStatus(id, status);
    if (result.error) return err(400, result.error);
    if (classId) { await setEnrolmentFlags(id, { moveRequest: null }); await placeFreed(from, origin); }
    if (status === "Declined") await placeDeclined(result.enrolment, origin);
    if (status === "Withdrawn" && ["Active", "Awaiting Payment"].includes(existing.status)) await placeEnded(result.enrolment, origin);
    await logAction(payload, classId ? "Moved a student to another class" : status ? `Set enrolment to ${status}` : "Changed billing", id);
    return json({ enrolment: result.enrolment });
  }
  return err(405, "Method not allowed.");
};

/** Same subject and level (a parent can move between different courses that cover the same thing). */
async function sameLevel(a, b) {
  const [ca, cb] = await Promise.all([getCourse(a.courseId), getCourse(b.courseId)]);
  return !!(ca && cb && ca.subject === cb.subject && ca.level === cb.level);
}

export const config = { path: "/api/enrolments" };
