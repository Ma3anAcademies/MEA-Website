/* Activity log: who did what in the admin portal (Admin → Reports → Activity log).
   Kept for 12 months' worth of entries at most (oldest trimmed when listed). */
import crypto from "node:crypto";
import { getNamedStore, listJSON } from "./store.mjs";

const store = () => getNamedStore("audit");
export const whoIs = (payload) => !payload ? "System" : payload.role === "admin" ? (payload.mod ? `${payload.name || "Moderator"} (moderator)` : `${payload.name || "Admin"} (main admin)`) : `${payload.name || payload.role} (${payload.role})`;

export async function logAction(payload, action, detail = "") {
  try {
    const at = Date.now();
    await store().setJSON(`l:${String(at).padStart(14, "0")}:${crypto.randomUUID().slice(0, 6)}`, { at, who: whoIs(payload), action: String(action).slice(0, 120), detail: String(detail || "").slice(0, 400) });
  } catch (e) { console.error("audit failed", e); }
}
export async function listActions(limit = 300) {
  const { blobs } = await store().list({ prefix: "l:" });
  const keys = blobs.map((b) => b.key).sort().reverse();
  const cutoff = Date.now() - 366 * 864e5;
  const old = keys.filter((k) => Number(k.slice(2, 16)) < cutoff);
  await Promise.all(old.map((k) => store().delete(k)));
  const keep = keys.filter((k) => Number(k.slice(2, 16)) >= cutoff).slice(0, limit);
  return (await Promise.all(keep.map((k) => store().get(k, { type: "json" }).catch(() => null)))).filter(Boolean);
}
