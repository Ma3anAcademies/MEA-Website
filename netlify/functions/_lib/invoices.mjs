import crypto from "node:crypto";
import { getNamedStore, listJSON } from "./store.mjs";
import { getEnrolment, setEnrolmentStatus } from "./enrolments.mjs";
import { placeConfirmed } from "./events.mjs";
import { applyAccountDiscounts, restoreDiscounts } from "./discounts.mjs";

const store = () => getNamedStore("invoices");
const key = (parentId, id) => `i:${parentId}:${id}`;

export async function listForParent(parentId) {
  const out = await listJSON(store(), `i:${parentId}:`);
  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
export async function listAll() {
  const out = await listJSON(store(), "i:");
  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}
export async function getInvoice(parentId, id) { return store().get(key(parentId, id), { type: "json" }).catch(() => null); }
/** Looked up by id alone (the webhook only knows the invoice id, not which parent folder it's filed under). */
export async function findInvoiceById(id) {
  const all = await listAll();
  return all.find((i) => i.id === id) || null;
}

/** enrolmentIds (optional): when this invoice is the required first payment for one
    or more "Awaiting Payment" enrolments, markPaid below activates them automatically
    as soon as this invoice clears — that's the hook that keeps "paid before placed on
    the roster" working whether the payment came in via Stripe or was marked paid by
    hand. */
export async function createInvoice({ parentId, period, dueDate, lines, discountPct, enrolmentIds, accountDiscounts = true }) {
  if (!parentId) return { error: "Missing parent." };
  if (!lines || !lines.length) return { error: "Add at least one line item." };
  const id = "INV-" + crypto.randomUUID().slice(0, 8).toUpperCase();
  // Any one-off discount admin put on this family (refer a friend, group of 6) comes off here.
  if (accountDiscounts) lines = await applyAccountDiscounts(parentId, lines, id);
  const subtotal = Math.round(lines.reduce((a, l) => a + Number(l.amount || 0), 0) * 100) / 100;
  const discount = discountPct ? Math.round(subtotal * discountPct) / 100 : 0;
  const invoice = { id, parentId, period, issuedDate: new Date().toISOString().slice(0, 10), dueDate, lines, discountPct: discountPct || 0, subtotal, total: subtotal - discount, status: "Due", paidOn: null, createdAt: Date.now(), ...(enrolmentIds && enrolmentIds.length ? { enrolmentIds } : {}) };
  await store().setJSON(key(parentId, id), invoice);
  return { invoice };
}

export async function markPaid(parentId, id, { manual } = {}) {
  const inv = await getInvoice(parentId, id);
  if (!inv) return { error: "Invoice not found." };
  if (inv.status === "Cancelled") return { error: "That invoice was cancelled." };
  const updated = { ...inv, status: "Paid", paidOn: new Date().toISOString().slice(0, 10), paidManually: !!manual };
  await store().setJSON(key(parentId, id), updated);
  // This invoice may be the required first payment for one or more enrolments that
  // were held as "Awaiting Payment" — now that it's paid, let them onto the roster.
  if (inv.enrolmentIds && inv.enrolmentIds.length) {
    for (const enrolmentId of inv.enrolmentIds) {
      const en = await getEnrolment(enrolmentId);
      if (en && en.status === "Awaiting Payment") { const r = await setEnrolmentStatus(enrolmentId, "Active"); if (r.enrolment) await placeConfirmed(r.enrolment); }
    }
  }
  return { invoice: updated };
}
/** Deletes a parent's unpaid invoices (paid ones are kept as financial records). */
export async function deleteUnpaidForParent(parentId) {
  const mine = await listForParent(parentId);
  await Promise.all(mine.filter((i) => i.status !== "Paid").map((i) => store().delete(key(parentId, i.id))));
}

const recalc = (inv) => { const subtotal = (inv.lines || []).reduce((a, l) => a + Number(l.amount || 0), 0), discount = inv.discountPct ? Math.round(subtotal * inv.discountPct) / 100 : 0; return { ...inv, subtotal, total: Math.round((subtotal - discount) * 100) / 100 }; };
/** Admin: change an unpaid invoice — its lines, due date or period label. */
export async function editInvoice(parentId, id, { lines, dueDate, period }) {
  const inv = await getInvoice(parentId, id);
  if (!inv) return { error: "Invoice not found." };
  if (inv.status !== "Due") return { error: "Only unpaid invoices can be edited. Use a refund for a paid one." };
  const next = { ...inv };
  if (Array.isArray(lines)) { const clean = lines.map((l) => ({ child: String(l.child || "").slice(0, 60), desc: String(l.desc || "").slice(0, 300), amount: Math.round(Number(l.amount) * 100) / 100 })).filter((l) => l.desc && Number.isFinite(l.amount)); if (!clean.length) return { error: "An invoice needs at least one line." }; next.lines = clean; }
  if (dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)) next.dueDate = dueDate;
  if (period) next.period = String(period).slice(0, 80);
  const out = { ...recalc(next), editedAt: Date.now() };
  await store().setJSON(key(parentId, id), out);
  return { invoice: out };
}
/** Admin: cancel an unpaid invoice (it stays on record, marked Cancelled). */
export async function cancelInvoice(parentId, id, note) {
  const inv = await getInvoice(parentId, id);
  if (!inv) return { error: "Invoice not found." };
  if (inv.status !== "Due") return { error: "Only unpaid invoices can be cancelled." };
  const out = { ...inv, status: "Cancelled", cancelledOn: new Date().toISOString().slice(0, 10), note: String(note || "").slice(0, 300) };
  await store().setJSON(key(parentId, id), out);
  await restoreDiscounts(parentId, id); // a discount used on this invoice goes back on the account
  return { invoice: out };
}
/** Admin: record a refund (full or part) on a paid invoice. The money itself is returned
    in Stripe (or by bank transfer); this keeps the record straight. */
export async function refundInvoice(parentId, id, { amount, note }) {
  const inv = await getInvoice(parentId, id);
  if (!inv) return { error: "Invoice not found." };
  if (!["Paid", "Part refunded"].includes(inv.status)) return { error: "Only paid invoices can be refunded." };
  const amt = Math.round(Number(amount) * 100) / 100, already = (inv.refunds || []).reduce((a, r) => a + r.amount, 0);
  if (!(amt > 0) || amt > inv.total - already + 0.001) return { error: `Enter an amount up to £${(inv.total - already).toFixed(2)}.` };
  const refunds = [...(inv.refunds || []), { amount: amt, note: String(note || "").slice(0, 300), date: new Date().toISOString().slice(0, 10) }];
  const total = refunds.reduce((a, r) => a + r.amount, 0);
  const out = { ...inv, refunds, status: total >= inv.total - 0.001 ? "Refunded" : "Part refunded" };
  await store().setJSON(key(parentId, id), out);
  return { invoice: out };
}
export async function saveInvoice(inv) { await store().setJSON(key(inv.parentId, inv.id), inv); return inv; }
