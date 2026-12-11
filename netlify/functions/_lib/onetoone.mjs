import crypto from "node:crypto";
import { getNamedStore, listJSON } from "./store.mjs";
import { getPricing } from "./pricing-settings.mjs";

const store = () => getNamedStore("onetoone");
export const O2O_STATUSES = ["Requested", "Arranged", "Declined", "Withdrawn"];

export async function listO2O() {
  const out = await listJSON(store(), "o:");
  return out.sort((a, b) => b.created - a.created);
}
export async function getO2O(id) { return store().get(`o:${id}`, { type: "json" }).catch(() => null); }

/** Keeps only the ticked slots that admin currently offers (Admin → Classes → One-to-one times). */
export function cleanSlots(slots, offered) {
  const allowed = new Set(offered || []), seen = new Set(), out = [];
  for (const s of Array.isArray(slots) ? slots : []) {
    const [d, h] = String(s).split("-").map(Number);
    const key = `${d}-${h}`;
    if (!allowed.has(key) || seen.has(key)) continue; seen.add(key); out.push(key);
  }
  return out;
}

export async function createO2O({ child, subject, board, slots, level }) {
  const prices = await getPricing();
  const clean = cleanSlots(slots, prices.o2oSlots);
  if (!subject) return { error: "Choose a subject." };
  if (!clean.length) return { error: "Tick at least one time you're available." };
  const lp = prices.levelPrices && prices.levelPrices[level];
  const id = crypto.randomUUID();
  const rec = { id, childId: child.id, parentId: child.parentId, subject: String(subject), level: level || "", board: board ? String(board) : "", slots: clean, pricePerLesson: lp ? lp.one2one : null, status: "Requested", note: "", created: Date.now() };
  await store().setJSON(`o:${id}`, rec);
  return { request: rec };
}

export async function updateO2O(id, patch) {
  const existing = await getO2O(id);
  if (!existing) return { error: "That request wasn't found." };
  const updated = { ...existing };
  if (patch.status !== undefined) { if (!O2O_STATUSES.includes(patch.status)) return { error: "Unknown status." }; updated.status = patch.status; }
  for (const k of ["classId", "enrolmentId", "teacherId"]) if (patch[k] !== undefined) updated[k] = String(patch[k]).slice(0, 80);
  if (patch.note !== undefined) updated.note = String(patch.note).slice(0, 500);
  await store().setJSON(`o:${id}`, updated);
  return { request: updated };
}
export async function deleteO2OForChild(childId) {
  const all = await listO2O();
  await Promise.all(all.filter((r) => r.childId === childId).map((r) => store().delete(`o:${r.id}`)));
}

/** Admin: removes a request that's been dealt with (arranged, declined or withdrawn). */
export async function deleteO2O(id) {
  const r = await getO2O(id);
  if (!r) return { error: "That request wasn't found." };
  if (r.status === "Requested") return { error: "Arrange or decline this request before removing it." };
  await store().delete(`o:${id}`);
  return { ok: true };
}
