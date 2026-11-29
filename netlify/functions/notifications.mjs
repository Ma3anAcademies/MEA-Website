import { readToken, adminCan } from "./_lib/auth.mjs";
import { listNotifications, markNotificationsRead, addNotification } from "./_lib/notifications.mjs";
import { listClasses } from "./_lib/classes.mjs";
import { listEnrolments } from "./_lib/enrolments.mjs";
import { listAllChildren } from "./_lib/children.mjs";
import { json, err } from "./_lib/http.mjs";

// The bell in My MEA. Parents read and clear their own; staff can add one for a family
// (teachers only for families in their own classes).
export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");
  if (req.method === "GET") {
    if (payload.role !== "parent") return err(403, "Parents only.");
    return json({ notifications: await listNotifications(payload.id) });
  }
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  if (req.method === "PATCH") {
    if (payload.role !== "parent") return err(403, "Parents only.");
    await markNotificationsRead(payload.id, body.id || null);
    return json({ ok: true });
  }
  if (req.method === "POST") {
    if (payload.role === "parent") return err(403, "Staff only.");
    if (payload.role === "teacher") {
      const mine = new Set((await listClasses()).filter((c) => c.teacherId === payload.id).map((c) => c.id));
      const [enrolments, children] = await Promise.all([listEnrolments(), listAllChildren()]);
      const ok = enrolments.some((e) => mine.has(e.classId) && e.status === "Active" && (children.find((c) => c.id === e.childId) || {}).parentId === body.parentId);
      if (!ok) return err(403, "You can only notify families in your classes.");
    } else if (!(await adminCan(payload))) return err(403, "Not allowed.");
    const n = await addNotification(body.parentId, body);
    return json({ notification: n });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/notifications" };
