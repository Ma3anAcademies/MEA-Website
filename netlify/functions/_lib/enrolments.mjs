import crypto from "node:crypto";
import { getNamedStore, listJSON } from "./store.mjs";
import { getClass } from "./classes.mjs";

const store = () => getNamedStore("enrolments");
const OCCUPY = new Set(["Active", "Pending Confirmation", "Awaiting Payment"]);

export async function listEnrolments() {
  const out = await listJSON(store(), "en:");
  return out;
}
export async function getEnrolment(id) { return store().get(`en:${id}`, { type: "json" }).catch(() => null); }

const normPeriod = (p) => (p === "term" || p === "custom" ? p : "month");
/** Extra fields that only apply to "custom" billing, plus bundleDiscountPct —
    set once, at the moment several courses are confirmed together in the
    parent portal's "Review Selection" screen (the multi-course discount). */
function extraFields({ billingPeriod, customLessons, customUntil, bundleDiscountPct, freeOnly }) {
  const out = {};
  // "Free lesson" option: just the one free first lesson (custom block of 1 lesson).
  if (freeOnly) return { customLessons: 1, freeOnly: true };
  if (billingPeriod === "custom") {
    if (customUntil) out.customUntil = customUntil;
    else out.customLessons = Math.max(1, Math.min(60, Math.round(Number(customLessons)) || 1));
  }
  if (bundleDiscountPct) out.bundleDiscountPct = Math.max(0, Math.min(100, Number(bundleDiscountPct) || 0));
  return out;
}

/** Decides Pending Confirmation vs Waitlisted from the real, current seat count — never trusts the client for this.
    billingPeriod ("month", "term" or "custom") is the family's choice of how they'll be charged — fees are per
    lesson, and this decides how many lessons each invoice covers. Defaults to "month". */
export async function requestEnrolment(childId, classId, billingPeriod, opts = {}) {
  const cls = await getClass(classId);
  if (!cls) return { error: "That class could not be found." };
  if (!cls.enrolOpen || cls.status !== "Running") return { error: "Enrolment is closed for this class." };
  const all = await listEnrolments();
  if (all.some((e) => e.childId === childId && e.classId === classId && ["Active", "Pending Confirmation", "Waitlisted"].includes(e.status)))
    return { error: "There is already a request for this child in this class." };
  const filled = all.filter((e) => e.classId === classId && OCCUPY.has(e.status)).length;
  const status = filled < cls.capacity ? "Pending Confirmation" : "Waitlisted";
  const id = crypto.randomUUID();
  const rec = { id, childId, classId, status, billingPeriod: opts.freeOnly ? "custom" : normPeriod(billingPeriod), ...extraFields({ billingPeriod, ...opts }), created: Date.now(), history: [historyEntry(status, { detail: "Requested by parent" })] };
  await store().setJSON(`en:${id}`, rec);
  return { enrolment: rec };
}

/** Admin-only: directly places a child into a class as Active, bypassing the
    parent-request/pending-confirmation workflow — used from Admin → Teachers
    to add a student straight into one of a teacher's classes. Still respects
    capacity so a class can never be oversubscribed by this path either. */
export async function adminEnrol(childId, classId, billingPeriod, opts = {}) {
  const cls = await getClass(classId);
  if (!cls) return { error: "That class could not be found." };
  const all = await listEnrolments();
  if (all.some((e) => e.childId === childId && e.classId === classId && ["Active", "Pending Confirmation", "Waitlisted"].includes(e.status)))
    return { error: "This child already has a request or place in this class." };
  const filled = all.filter((e) => e.classId === classId && OCCUPY.has(e.status)).length;
  if (filled >= cls.capacity) return { error: "This class is full. Increase its capacity first, or choose another class." };
  const id = crypto.randomUUID();
  const rec = { id, childId, classId, status: "Active", billingPeriod: opts.freeOnly ? "custom" : normPeriod(billingPeriod), ...extraFields({ billingPeriod, ...opts }), created: Date.now(), activeFrom: todayISO(), history: [historyEntry("Active", { by: opts.by, reason: opts.reason, detail: "Added by MEA" })] };
  await store().setJSON(`en:${id}`, rec);
  return { enrolment: rec };
}

const ENDED = new Set(["Withdrawn", "Completed", "Cancelled", "Declined"]);
const todayISO = () => new Date().toISOString().slice(0, 10);
/** One line of a place's history: what changed, when, who did it and why. */
export const historyEntry = (status, meta = {}) => ({ at: Date.now(), status, ...(meta.reason ? { reason: String(meta.reason).slice(0, 500) } : {}), ...(meta.by ? { by: String(meta.by).slice(0, 80) } : {}), ...(meta.detail ? { detail: String(meta.detail).slice(0, 200) } : {}) });
/** Changes a place's status, recording when, by whom and why (meta = { reason, by }). */
export async function setEnrolmentStatus(id, status, meta = {}) {
  const existing = await getEnrolment(id);
  if (!existing) return { error: "That enrolment wasn't found." };
  if (status === "Active") {
    const cls = await getClass(existing.classId);
    if (cls) {
      const all = await listEnrolments();
      const filled = all.filter((e) => e.id !== id && e.classId === existing.classId && OCCUPY.has(e.status)).length;
      if (filled >= cls.capacity) return { error: "This class is already full. Increase its capacity first, or move this request to another class." };
    }
  }
  const updated = { ...existing, status, history: [...(existing.history || []), historyEntry(status, meta)] };
  if (status === "Active" && !existing.activeFrom) updated.activeFrom = todayISO();
  if (ENDED.has(status)) { updated.endedOn = todayISO(); if (meta.reason) updated.endReason = String(meta.reason).slice(0, 500); }
  await store().setJSON(`en:${id}`, updated);
  return { enrolment: updated };
}
export async function setBillingPeriod(id, billingPeriod, opts = {}) {
  const existing = await getEnrolment(id);
  if (!existing) return { error: "That enrolment wasn't found." };
  const { customLessons, customUntil, bundleDiscountPct, ...rest } = existing;
  const updated = { ...rest, billingPeriod: normPeriod(billingPeriod), ...extraFields({ billingPeriod, bundleDiscountPct, ...opts }) };
  await store().setJSON(`en:${id}`, updated);
  return { enrolment: updated };
}
/** Marks a one-off "custom" booking as already invoiced, so the next monthly
    billing run doesn't charge the same fixed block of lessons again. */
export async function markCustomBilled(id) {
  const existing = await getEnrolment(id);
  if (!existing) return;
  await store().setJSON(`en:${id}`, { ...existing, customBilled: true });
}
/** Records billing facts on an enrolment (first invoice sent, free lesson used). */
export async function setEnrolmentFlags(id, flags) {
  const existing = await getEnrolment(id);
  if (!existing) return;
  await store().setJSON(`en:${id}`, { ...existing, ...flags });
}
export async function deleteEnrolment(id) { await store().delete(`en:${id}`); }
export async function moveEnrolment(id, classId, meta = {}) {
  const existing = await getEnrolment(id);
  if (!existing) return { error: "That enrolment wasn't found." };
  // Remember the class they moved from, so the old teacher's past-students list still shows them.
  const updated = { ...existing, classId, pastClassIds: [...new Set([...(existing.pastClassIds || []), existing.classId])], history: [...(existing.history || []), historyEntry("Moved", { ...meta, detail: meta.detail || `from class ${existing.classId}` })] };
  await store().setJSON(`en:${id}`, updated);
  return { enrolment: updated };
}
