// Emails someone when a new message arrives for them (parent, teacher or admin).
// - Sent only if email is set up (RESEND_API_KEY); otherwise silently skipped.
// - Includes the message itself, and the button opens that conversation directly
//   (via sign-in first, if needed).
// - Respects the "Messages" switch in Settings > Notifications.
import { getParent } from "./parents.mjs";
import { getTeacher } from "./teachers.mjs";
import { emailConfigured, sendNewMessageEmail } from "./email.mjs";
import { listModerators } from "./moderators.mjs";

import { setPrefs, wants } from "./prefs.mjs";
import { pushToMany } from "./push.mjs";
import { parentEmailOn } from "./email-settings.mjs";

export async function setMessagePref(userId, on) { await setPrefs(userId, { messages: !!on }); }
const wantsMessages = (userId) => wants(userId, "messages");

async function nameOf(role, id) {
  if (role === "parent") { const p = await getParent(id); return p ? p.name : "A parent"; }
  if (role === "teacher") { const t = await getTeacher(id); return t ? t.name : "A teacher"; }
  return "MEA Support Team";
}

/** thread = the conversation; sender = { id, role }; origin = the site's address, e.g.
    https://meatuition.org.uk (SITE_URL overrides it); text = the message just sent. */
export async function notifyNewMessage(thread, sender, origin, text) {
  try {
    const site = (process.env.SITE_URL || origin || "").replace(/\/+$/, "");
    // The recipient is whoever is on the other side of the conversation from the sender.
    const toParent = sender.side ? sender.side === "staff" : sender.role !== "parent";
    const recipients = []; // { to, name, userId }
    let link = "";
    if (toParent) {
      // The "parent" side is usually a parent, but a teacher when a teacher wrote to the MEA team.
      const p = await getParent(thread.parentId), t = p ? null : await getTeacher(thread.parentId);
      if (p) { recipients.push({ to: p.email, name: p.name, userId: p.id, parent: true }); link = `${site}/#/my-mea/messages/${thread.id}`; }
      else if (t) { recipients.push({ to: t.email, name: t.name, userId: t.id }); link = `${site}/#/teacher/messages/${thread.id}`; }
      else return;
    } else if (thread.staffId === "admin") {
      // The MEA support inbox: the admin notification address, plus every moderator
      // who has the "support" permission.
      link = `${site}/#/admin/support/${thread.id}`;
      recipients.push({ to: process.env.ADMIN_NOTIFY_EMAIL || "", name: "MEA Support", userId: "admin" });
      for (const m of await listModerators()) if ((m.perms || []).includes("support")) recipients.push({ to: m.email, name: m.name, userId: "mod:" + m.id });
    } else {
      const t = await getTeacher(thread.staffId); if (!t) return;
      recipients.push({ to: t.email, name: t.name, userId: t.id }); link = `${site}/#/teacher/messages/${thread.id}`;
    }
    const from = sender.role === "admin" ? "MEA Support Team" : await nameOf(sender.role, sender.id);
    // Phone notification (to every device the recipient switched on), then email.
    await pushToMany(recipients.map((r) => r.userId), { title: `New message from ${from}`, body: String(text || thread.subject || "").slice(0, 200), url: link.replace(/^https?:\/\/[^/]+/, "") || "/", tag: "thread-" + thread.id });
    if (!emailConfigured()) return;
    const seen = new Set();
    for (const r of recipients) {
      if (!r.to || seen.has(r.to.toLowerCase())) continue; seen.add(r.to.toLowerCase());
      if (!(await wantsMessages(r.userId))) continue;
      if (r.parent && !(await parentEmailOn("messages"))) continue; // admin has turned message emails to parents off
      await sendNewMessageEmail(r.to, r.name, from, link, { subject: thread.subject, text });
    }
  } catch (e) { console.error("notifyNewMessage failed", e); }
}
