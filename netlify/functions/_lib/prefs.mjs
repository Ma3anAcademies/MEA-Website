/* Per-account email preferences (Settings > Notifications), shared by every email the
   site sends. Keys: email (general updates: enrolments, invoices, cancellations),
   messages, reminders (lessons and homework) and announcements. All default to on.
   Essential emails — sign-up, password reset, invoices due/overdue — always send. */
import { getNamedStore } from "./store.mjs";

const store = () => getNamedStore("prefs");
export const PREF_KEYS = ["email", "messages", "reminders", "announcements"];

export async function getPrefs(userId) {
  const [p, m] = await Promise.all([store().get(`p:${userId}`, { type: "json" }).catch(() => null), store().get(`m:${userId}`, { type: "json" }).catch(() => null)]);
  const out = { email: true, messages: true, reminders: true, announcements: true, ...(p || {}) };
  if (m && m.on === false && !(p && "messages" in p)) out.messages = false; // older "messages" switch
  return out;
}
export async function setPrefs(userId, patch) {
  const cur = await getPrefs(userId), next = { ...cur };
  for (const k of PREF_KEYS) if (patch[k] !== undefined) next[k] = !!patch[k];
  await store().setJSON(`p:${userId}`, next);
  if (patch.messages !== undefined) await store().setJSON(`m:${userId}`, { on: !!patch.messages });
  return next;
}
export async function wants(userId, key) { return (await getPrefs(userId))[key] !== false; }

/** The site's web address for links in emails sent outside a web request (the daily job). */
export async function rememberOrigin(origin) {
  if (!origin || /localhost|127\.0\.0\.1/.test(origin) && process.env.USE_MEMORY_STORE !== "1") return;
  const cur = await store().get("site-origin", { type: "json" }).catch(() => null);
  if (!cur || cur.origin !== origin) await store().setJSON("site-origin", { origin });
}
export async function siteUrl(origin) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, "");
  if (origin) return origin.replace(/\/+$/, "");
  const cur = await store().get("site-origin", { type: "json" }).catch(() => null);
  return cur ? cur.origin : "";
}
