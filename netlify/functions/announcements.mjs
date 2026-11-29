import { readToken, adminCan } from "./_lib/auth.mjs";
import { listAnnouncements, addAnnouncement, deleteAnnouncement } from "./_lib/announcements.mjs";
import { listClasses, getClass } from "./_lib/classes.mjs";
import { listChildren, listAllChildren } from "./_lib/children.mjs";
import { listEnrolments } from "./_lib/enrolments.mjs";
import { listAllParents } from "./_lib/parents.mjs";
import { notifyParent, notifyClassParents } from "./_lib/notifications.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

// Announcements: site-wide (to every family), staff (to teachers) and class (to the
// families in one class). Posting one also notifies the families it's for, and emails
// those who have "Announcements" switched on in their settings.
export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");
  const origin = new URL(req.url).origin;

  if (req.method === "GET") {
    const all = await listAnnouncements();
    if (payload.role === "admin") return json({ announcements: all });
    if (payload.role === "teacher") {
      const mine = new Set((await listClasses()).filter((c) => c.teacherId === payload.id).map((c) => c.id));
      return json({ announcements: all.filter((a) => a.scope === "site" || a.scope === "staff" || (a.scope === "class" && mine.has(a.classId))) });
    }
    const kids = new Set((await listChildren(payload.id)).map((k) => k.id));
    const classes = new Set((await listEnrolments()).filter((e) => kids.has(e.childId) && ["Active", "Completed", "Awaiting Payment"].includes(e.status)).map((e) => e.classId));
    return json({ announcements: all.filter((a) => a.scope === "site" || (a.scope === "class" && classes.has(a.classId))) });
  }

  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  if (req.method === "POST") {
    if (payload.role === "parent") return err(403, "Only staff can post announcements.");
    if (payload.role === "teacher") {
      if (body.scope !== "class") return err(403, "Teachers can post class announcements only.");
      const cls = await getClass(body.classId); if (!cls || cls.teacherId !== payload.id) return err(403, "That is not your class.");
    } else if (!(await adminCan(payload, "announcements")) && !(body.scope === "class")) return err(403, "Your account doesn't have access to this area.");
    const { announcement, error } = await addAnnouncement({ ...body, by: payload.id, byName: payload.name });
    if (error) return err(400, error);
    const email = (title) => ({ subject: `Announcement: ${announcement.title}`, heading: title, paragraphs: [announcement.body], button: { label: "Open My MEA" } });
    if (announcement.scope === "site") {
      for (const p of await listAllParents()) await notifyParent(p.id, { type: "Announcements", text: `${announcement.title}: ${announcement.body}`.slice(0, 300), route: "/my-mea/notifications" }, { email: email(announcement.title), pref: "announcements", origin });
    } else if (announcement.scope === "class") {
      const cls = await getClass(announcement.classId);
      await notifyClassParents(announcement.classId, { type: "Announcements", text: `${announcement.title}: ${announcement.body}`.slice(0, 300), route: "/my-mea/learning" }, { email: email(announcement.title), pref: "announcements", origin });
    }
    if (payload.role === "admin") await logAction(payload, "Posted an announcement", `${announcement.scope}: ${announcement.title}`);
    return json({ announcement });
  }
  if (req.method === "DELETE") {
    if (payload.role !== "admin" || !(await adminCan(payload, "announcements"))) return err(403, "Only admin can delete announcements.");
    await deleteAnnouncement(body.id);
    await logAction(payload, "Deleted an announcement", body.id);
    return json({ ok: true });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/announcements" };
