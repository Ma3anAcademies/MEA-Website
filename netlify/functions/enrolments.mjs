import { readToken } from "./_lib/auth.mjs";
import { listEnrolments, requestEnrolment, setEnrolmentStatus, moveEnrolment, getEnrolment, adminEnrol, setBillingPeriod, markCustomBilled, setEnrolmentFlags, historyEntry } from "./_lib/enrolments.mjs";
import { listChildren, listAllChildren } from "./_lib/children.mjs";
import { listClasses, getClass } from "./_lib/classes.mjs";
import { getCourse } from "./_lib/courses.mjs";
import { createInvoice, markPaid } from "./_lib/invoices.mjs";
import { listTeachers } from "./_lib/teachers.mjs";
import { freeLessonEligible, nextLessonDate } from "./_lib/freelesson.mjs";
import { adminCan } from "./_lib/auth.mjs";
import { periodTotal, bookedEndDate } from "./_lib/pricing.mjs";
import { getPricing } from "./_lib/pricing-settings.mjs";
import { billedMarks } from "./_lib/billing.mjs";
import { requestReceived, placeConfirmed, placeReserved, placeDeclined, placeEnded, placeFreed, parentChange } from "./_lib/events.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

/* Carrying on after a free lesson: the free-lesson place stays "Active" until the next
   morning's daily job closes it. If the lesson has already happened, close it now so the
   family's new (paid) request for the same class isn't refused as a duplicate. */
const ukNowParts = () => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }; };
async function closeTakenFreeLesson(childId, classId) {
  const e = (await listEnrolments()).find((x) => x.childId === childId && x.classId === classId && x.freeOnly && x.status === "Active");
  if (!e) return;
  const cls = await getClass(classId); if (!cls) return;
  const end = bookedEndDate(e, cls, await getPricing()); if (!end) return;
  const now = ukNowParts(), day = (cls.days || []).find((d) => d.d === new Date(end + "T12:00:00Z").getUTCDay());
  const [hh, mm] = String(day ? day.end : "23:59").split(":").map(Number);
  if (end < now.date || (end === now.date && now.min >= hh * 60 + mm)) await setEnrolmentStatus(e.id, "Completed", { reason: "Free lesson taken", by: "Automatic" });
}

/** Admin accepting a request (or offering a waitlisted child a place) no longer
    puts the child straight on the roster. Instead it bills the required first
    payment immediately as a one-off invoice and holds the enrolment as
    "Awaiting Payment" — still occupying the seat, just not yet attending —
    until that invoice clears (see markPaid in _lib/invoices.mjs, which flips
    it to Active the moment payment is confirmed, by Stripe or by hand). */
async function acceptWithFirstPayment(existing, origin, meta = {}) {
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
    const { error: statusError } = await setEnrolmentStatus(existing.id, "Active", { ...meta, detail: "Approved — first lesson free" });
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
  const { error: statusError } = await setEnrolmentStatus(existing.id, "Awaiting Payment", { ...meta, detail: "Approved — waiting for first payment" });
  if (statusError) return { error: statusError };
  await setEnrolmentFlags(existing.id, { firstBilled: true, ...billedMarks(existing, cls, prices) });
  if (total <= 0) { await markPaid(child.parentId, invoice.id, { manual: true }); return { enrolment: await getEnrolment(existing.id), invoice: { ...invoice, status: "Paid" } }; }
  await placeReserved(existing, invoice, origin);
  return { enrolment: await getEnrolment(existing.id), invoice };
}

const PARENT_ACTIONS = new Set(["stop", "undoStop", "move", "cancelMove"]);
const who = (p) => (p.mod ? p.name || "Moderator" : "Admin");
const ENDING = new Set(["Withdrawn", "Declined", "Cancelled", "Completed"]);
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
    const opts = { customLessons: body.customLessons, customUntil: body.customUntil, bundleDiscountPct: body.bundleDiscountPct, freeOnly: !!body.freeOnly };
    if (payload.role === "admin") {
      if (!(await adminCan(payload, "enrolments")) && !(await adminCan(payload, "teachers"))) return err(403, "Your account doesn't have access to this area.");
      if (!body.childId || !body.classId) return err(400, "Missing child or class.");
      const { enrolment, error } = await adminEnrol(body.childId, body.classId, body.billingPeriod, { ...opts, by: payload.mod ? payload.name || "Moderator" : "Admin", reason: String(body.reason || "").slice(0, 500) });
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
    await closeTakenFreeLesson(body.childId, body.classId);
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
        const r = await setEnrolmentStatus(id, "Withdrawn", { reason: "Parent cancelled the request", by: "Parent" });
        if (r.error) return err(400, r.error);
        if (existing.status === "Awaiting Payment") await placeFreed(await getClass(existing.classId), origin);
        return json({ enrolment: r.enrolment });
      }
      if (!PARENT_ACTIONS.has(action)) return err(400, "Unknown request.");
      if (existing.status !== "Active") return err(400, "This can only be changed for a course your child is attending.");
      const notice = addDays(todayISO(), NOTICE_DAYS);
      let patch, kind, detail;
      // Stopping is a request: MEA approves it (and confirms the last date).
      if (action === "stop") {
        if (existing.leaveOn) return err(400, "A leaving date is already set for this course.");
        patch = { stopRequest: { at: Date.now(), leaveOn: notice, reason: String(body.reason || "").slice(0, 500) } }; kind = "stopRequest"; detail = notice;
      }
      else if (action === "undoStop") {
        if (!existing.stopRequest) return err(400, "There's no stop request to cancel. If a leaving date is already set, please message MEA.");
        patch = { stopRequest: null }; kind = "undo";
      }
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
    const by = who(payload), reason = String(body.reason || "").trim().slice(0, 500);
    // A family asked to stop: approve (sets the leaving date; lessons after it aren't charged) or decline.
    if (action === "approveStop" || action === "dismissStop") {
      if (!existing.stopRequest) return err(400, "There's no stop request on this place.");
      if (action === "dismissStop") {
        if (!reason) return err(400, "Add a reason for the family.", { field: "reason" });
        await setEnrolmentFlags(id, { stopRequest: null, history: [...(existing.history || []), historyEntry("Stop declined", { reason, by })] });
        const e = await getEnrolment(id); await parentChange(e, "stopDeclined", reason, origin);
        await logAction(payload, "Declined a stop request", `${id}: ${reason}`); return json({ enrolment: e });
      }
      const leaveOn = /^\d{4}-\d{2}-\d{2}$/.test(body.leaveOn || "") ? body.leaveOn : existing.stopRequest.leaveOn;
      await setEnrolmentFlags(id, { leaveOn, stopRequest: null, pause: null, history: [...(existing.history || []), historyEntry("Stop approved", { reason: reason || existing.stopRequest.reason || "Parent asked to stop", by, detail: "last lesson on or before " + leaveOn })] });
      const e = await getEnrolment(id); await parentChange(e, "stop", leaveOn, origin);
      await logAction(payload, "Approved a stop request", `${id}: leaving ${leaveOn}${reason ? " — " + reason : ""}`); return json({ enrolment: e });
    }
    // Taking off a leaving date that was already approved (the family is staying after all).
    if (action === "clearLeave") {
      if (!existing.leaveOn) return err(400, "This place has no leaving date.");
      await setEnrolmentFlags(id, { leaveOn: null, history: [...(existing.history || []), historyEntry("Leaving date removed", { reason, by })] });
      await logAction(payload, "Removed a leaving date", `${id}${reason ? ": " + reason : ""}`); return json({ enrolment: await getEnrolment(id) });
    }
    // Approving a family's request to change class / dismissing it.
    if (action === "approveMove" || action === "dismissMove") {
      if (!existing.moveRequest) return err(400, "There's no class change request on this place.");
      if (action === "dismissMove") { await setEnrolmentFlags(id, { moveRequest: null, history: [...(existing.history || []), historyEntry("Class change declined", { reason, by })] }); await logAction(payload, "Declined a class change", `${id}${reason ? ": " + reason : ""}`); return json({ enrolment: await getEnrolment(id) }); }
      const target = await getClass(existing.moveRequest.classId);
      if (!target) return err(404, "That class no longer exists.");
      const filled = (await listEnrolments()).filter((e) => e.classId === target.id && ["Active", "Pending Confirmation", "Awaiting Payment"].includes(e.status)).length;
      if (filled >= target.capacity) return err(400, "That class is full. Increase its capacity first, or decline the request.");
      const from = await getClass(existing.classId);
      await moveEnrolment(id, target.id, { reason: reason || "Parent asked to change class", by }); await setEnrolmentFlags(id, { moveRequest: null });
      const moved = await getEnrolment(id);
      await placeConfirmed(moved, { origin });
      await placeFreed(from, origin);
      await logAction(payload, "Approved a class change", id);
      return json({ enrolment: moved });
    }
    // Accepting a request, or offering a waitlisted child a place.
    if (status === "Active" && ["Pending Confirmation", "Waitlisted"].includes(existing.status) && !classId) {
      const result = await acceptWithFirstPayment(existing, origin, { by, reason });
      if (result.error) return err(400, result.error);
      await logAction(payload, "Approved an enrolment", id);
      return json({ enrolment: result.enrolment, invoice: result.invoice, freeLesson: !!result.freeLesson });
    }
    if (!classId && !billingPeriod && !status) return err(400, "Nothing to change.");
    // Ending a place, declining a request or moving a child needs a reason, kept in the child's history.
    if ((classId || ENDING.has(status)) && !reason) return err(400, "Add a reason (it's kept in the child's history).", { field: "reason" });
    const from = classId ? await getClass(existing.classId) : null;
    const result = classId ? await moveEnrolment(id, classId, { reason, by }) : billingPeriod ? await setBillingPeriod(id, billingPeriod) : await setEnrolmentStatus(id, status, { reason, by });
    if (result.error) return err(400, result.error);
    if (classId) { await setEnrolmentFlags(id, { moveRequest: null }); await placeFreed(from, origin); }
    if (status === "Declined") await placeDeclined(result.enrolment, origin);
    if (status === "Withdrawn" && ["Active", "Awaiting Payment"].includes(existing.status)) await placeEnded(result.enrolment, origin);
    await logAction(payload, classId ? "Moved a student to another class" : status ? `Set enrolment to ${status}` : "Changed billing", `${id}${reason ? " — " + reason : ""}`);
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
