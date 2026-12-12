/* In-portal notifications for parents (the bell in My MEA). Created on the server when
   something happens — an enrolment decision, new homework, a resource, an announcement,
   a cancelled lesson, a new invoice — so every parent sees them on any device. Optionally
   also emails the parent, respecting their Settings > Notifications choices. */
import crypto from "node:crypto";
import { getNamedStore, listJSON } from "./store.mjs";
import { listEnrolments } from "./enrolments.mjs";
import { listAllChildren } from "./children.mjs";
import { getParent } from "./parents.mjs";
import { sendNotice } from "./email.mjs";
import { wants, siteUrl } from "./prefs.mjs";
import { pushTo } from "./push.mjs";
import { parentEmailOn } from "./email-settings.mjs";

const store = () => getNamedStore("notifications");

export async function addNotification(parentId, { type = "Classes", childId = "", text, route = "/my-mea" }) {
  if (!parentId || !text) return null;
  const at = Date.now(), id = crypto.randomUUID().slice(0, 12);
  const n = { id, parentId, type, childId, text: String(text).slice(0, 400), route, date: new Date(at).toISOString().slice(0, 10), at, read: false };
  await store().setJSON(`n:${parentId}:${String(at).padStart(14, "0")}:${id}`, n);
  return n;
}
export async function listNotifications(parentId) {
  const all = await listJSON(store(), `n:${parentId}:`);
  return all.sort((a, b) => b.at - a.at).slice(0, 150);
}
export async function markNotificationsRead(parentId, id) {
  const { blobs } = await store().list({ prefix: `n:${parentId}:` });
  await Promise.all(blobs.filter((b) => !id || b.key.endsWith(":" + id)).map(async (b) => {
    const v = await store().get(b.key, { type: "json" }).catch(() => null);
    if (v && !v.read) await store().setJSON(b.key, { ...v, read: true });
  }));
}

const PUSH_TITLE = { Classes: "Class update", Homework: "Homework", Enrolments: "Enrolment update", Announcements: "Announcement", Payments: "Payments" };
/** Notify (and optionally email) one parent, and send a phone notification if they have the app. email = { subject, heading, paragraphs, button: { label, route } }, pref = which email setting applies. */
export async function notifyParent(parentId, n, { email, pref = "email", origin, kind } = {}) {
  try {
    await addNotification(parentId, n);
    await pushTo(parentId, { title: PUSH_TITLE[n.type] || "MEA", body: n.text, url: "/#" + (n.route || "/my-mea") });
    if (!email) return;
    // Admin decides which kinds of email parents get (Admin → Settings → Emails to parents).
    if (!(await parentEmailOn(kind || { announcements: "announcements", reminders: "homework" }[pref]))) return;
    const p = await getParent(parentId);
    if (!p || !(pref === "always" || (await wants(parentId, pref)))) return;
    const site = await siteUrl(origin);
    await sendNotice({ to: p.email, name: p.name, subject: email.subject, heading: email.heading || email.subject, paragraphs: email.paragraphs, button: email.button ? { label: email.button.label, link: `${site}/#${email.button.route || n.route}` } : null });
  } catch (e) { console.error("notifyParent failed", e); }
}

/** Every parent with a child actively enrolled in a class (one notification per parent). */
export async function notifyClassParents(classId, n, opts = {}) {
  const [enrolments, children] = await Promise.all([listEnrolments(), listAllChildren()]);
  const seen = new Set();
  for (const e of enrolments.filter((x) => x.classId === classId && x.status === "Active")) {
    const k = children.find((c) => c.id === e.childId); if (!k || seen.has(k.parentId)) continue;
    seen.add(k.parentId);
    await notifyParent(k.parentId, { ...n, childId: k.id }, opts);
  }
  return seen.size;
}
