import crypto from "node:crypto";
import { getNamedStore, listJSON } from "./store.mjs";

const store = () => getNamedStore("announcements");
/** scope: "site" (all families), "staff" (all teachers) or "class" (families in one class). */
export async function listAnnouncements() { return (await listJSON(store(), "an:")).sort((a, b) => b.at - a.at); }
export async function addAnnouncement({ scope, classId, title, body, by, byName }) {
  if (!["site", "staff", "class"].includes(scope)) return { error: "Unknown announcement type." };
  if (!title || !body) return { error: "Enter a title and a message." };
  const at = Date.now(), id = crypto.randomUUID().slice(0, 12);
  const a = { id, scope, classId: scope === "class" ? String(classId || "") : "", title: String(title).slice(0, 150), body: String(body).slice(0, 3000), by, byName: byName || "", at, date: new Date(at).toISOString().slice(0, 10) };
  await store().setJSON(`an:${String(at).padStart(14, "0")}:${id}`, a);
  return { announcement: a };
}
export async function deleteAnnouncement(id) {
  const { blobs } = await store().list({ prefix: "an:" });
  const hit = blobs.find((b) => b.key.endsWith(":" + id)); if (hit) await store().delete(hit.key);
  return { ok: !!hit };
}
