/* One-off account discounts that admin adds to a family by hand:
   - "Refer a friend" (5% by default)
   - "Group of 6" (50% by default)
   Each comes off the family's NEXT invoice once, then it's used up. The percentages and
   names are set by admin (Settings → Discounts); the current setting applies when the
   discount is used. If that invoice is later cancelled, the discount goes back on the
   account so it isn't lost. */
import crypto from "node:crypto";
import { getParent, updateParentFields } from "./parents.mjs";
import { getPricing } from "./pricing-settings.mjs";

export const DISCOUNT_TYPES = ["referral", "group"];
export function discountInfo(type, prices) {
  if (type === "group") return { label: prices.groupDiscountLabel || "Group of 6", pct: Number(prices.groupDiscount ?? 50) };
  return { label: prices.referralDiscountLabel || "Refer a friend", pct: Number(prices.referralDiscount ?? 5) };
}

export async function addDiscount(parentId, type, { by, note } = {}) {
  if (!DISCOUNT_TYPES.includes(type)) return { error: "Unknown discount." };
  const p = await getParent(parentId); if (!p) return { error: "That parent account wasn't found." };
  const d = { id: "d" + crypto.randomUUID().slice(0, 8), type, addedAt: Date.now(), by: String(by || "").slice(0, 80), note: String(note || "").slice(0, 300) };
  const discounts = [...(p.discounts || []), d];
  await updateParentFields(parentId, { discounts });
  return { discount: d, discounts };
}
export async function removeDiscount(parentId, id) {
  const p = await getParent(parentId); if (!p) return { error: "That parent account wasn't found." };
  const discounts = (p.discounts || []).filter((d) => d.id !== id || d.usedOn);
  await updateParentFields(parentId, { discounts });
  return { discounts };
}
export const pendingDiscounts = (p) => ((p && p.discounts) || []).filter((d) => !d.usedOn);

/** Adds the family's unused discounts to an invoice's lines (as minus lines) and marks them
    used by this invoice. Returns the new lines. Never takes the total below zero. */
export async function applyAccountDiscounts(parentId, lines, invoiceId) {
  const p = await getParent(parentId); const pending = pendingDiscounts(p);
  const subtotal = lines.reduce((a, l) => a + Number(l.amount || 0), 0);
  if (!pending.length || subtotal <= 0) return lines;
  const prices = await getPricing();
  let left = subtotal; const out = [...lines], used = new Set();
  for (const d of pending) {
    const { label, pct } = discountInfo(d.type, prices);
    const amount = Math.min(left, Math.round(subtotal * pct) / 100);
    if (amount <= 0) continue;
    out.push({ child: "", desc: `${label} discount (${pct}% off)`, amount: -amount, discountId: d.id });
    left = Math.round((left - amount) * 100) / 100; used.add(d.id);
  }
  if (used.size) await updateParentFields(parentId, { discounts: (p.discounts || []).map((d) => (used.has(d.id) ? { ...d, usedOn: invoiceId, usedAt: Date.now() } : d)) });
  return out;
}
/** An invoice was cancelled: put its discounts back on the account. */
export async function restoreDiscounts(parentId, invoiceId) {
  const p = await getParent(parentId); if (!p || !(p.discounts || []).some((d) => d.usedOn === invoiceId)) return;
  await updateParentFields(parentId, { discounts: p.discounts.map((d) => (d.usedOn === invoiceId ? { ...d, usedOn: null, usedAt: null } : d)) });
}

/** What a parent's browser is told about their unused discounts: [{ label, pct }]. */
export async function discountsForParent(account) {
  const pending = pendingDiscounts(account); if (!pending.length) return [];
  const prices = await getPricing();
  return pending.map((d) => ({ type: d.type, ...discountInfo(d.type, prices) }));
}
