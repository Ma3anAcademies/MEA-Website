/* Who to email for admin-side alerts: the ADMIN_NOTIFY_EMAIL address, plus every
   moderator who has the relevant permission (e.g. "enrolments" for new requests). */
import { listModerators } from "./moderators.mjs";
import { sendNotice } from "./email.mjs";

export async function adminRecipients(perm) {
  const out = [];
  if (process.env.ADMIN_NOTIFY_EMAIL) out.push({ to: process.env.ADMIN_NOTIFY_EMAIL, name: "MEA team" });
  for (const m of await listModerators()) if (!perm || (m.perms || []).includes(perm)) out.push({ to: m.email, name: m.name });
  const seen = new Set();
  return out.filter((r) => r.to && !seen.has(r.to.toLowerCase()) && seen.add(r.to.toLowerCase()));
}
export async function emailAdmins(perm, notice) {
  try { for (const r of await adminRecipients(perm)) await sendNotice({ ...notice, to: r.to, name: r.name }); }
  catch (e) { console.error("emailAdmins failed", e); }
}
