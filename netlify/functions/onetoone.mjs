import { readToken, adminCan } from "./_lib/auth.mjs";
import { listO2O, getO2O, createO2O, updateO2O, deleteO2O } from "./_lib/onetoone.mjs";
import { listChildren } from "./_lib/children.mjs";
import { o2oRequested } from "./_lib/events.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

// One-to-one tuition requests: the parent ticks every weekly slot they could do
// (Mon-Fri + Sun, 5pm-10pm); admin then arranges a time that suits and marks it.
export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");

  if (req.method === "GET") {
    const all = await listO2O();
    if (payload.role === "admin") return json({ requests: all });
    if (payload.role !== "parent") return err(403, "Not available for this account type.");
    return json({ requests: all.filter((r) => r.parentId === payload.id) });
  }

  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }

  if (req.method === "POST") {
    if (payload.role !== "parent") return err(403, "Only a parent account can request one-to-one lessons.");
    const child = (await listChildren(payload.id)).find((c) => c.id === body.childId);
    if (!child) return err(403, "That child does not belong to your account.");
    const { request, error } = await createO2O({ child, subject: body.subject, board: body.board, slots: body.slots, level: body.level });
    if (error) return err(400, error);
    await o2oRequested(request, child, new URL(req.url).origin);
    return json({ request });
  }

  if (req.method === "PATCH") {
    const existing = body.id ? await getO2O(body.id) : null;
    if (!existing) return err(404, "That request wasn't found.");
    if (payload.role === "parent") {
      if (existing.parentId !== payload.id) return err(403, "That request does not belong to your account.");
      if (body.status !== "Withdrawn") return err(403, "You can only cancel your own request.");
      const { request, error } = await updateO2O(existing.id, { status: "Withdrawn" });
      if (error) return err(400, error);
      return json({ request });
    }
    if (payload.role !== "admin") return err(403, "Only admin can manage requests.");
    if (!(await adminCan(payload, "enrolments"))) return err(403, "Your account doesn't have access to this area.");
    const { request, error } = await updateO2O(existing.id, { status: body.status, note: body.note, classId: body.classId, enrolmentId: body.enrolmentId, teacherId: body.teacherId });
    if (error) return err(400, error);
    await logAction(payload, `One-to-one request: ${request.status}`, request.id);
    return json({ request });
  }
  // Admin clears handled requests out of the list (the arranged lesson itself is kept).
  if (req.method === "DELETE") {
    if (payload.role !== "admin" || !(await adminCan(payload, "enrolments"))) return err(403, "Only admin can remove requests.");
    const ids = Array.isArray(body.ids) ? body.ids : [body.id];
    let removed = 0;
    for (const id of ids.filter(Boolean).slice(0, 200)) { const r = await deleteO2O(id); if (r.ok) removed++; }
    await logAction(payload, "Cleared one-to-one requests", `${removed} removed`);
    return json({ removed });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/onetoone" };
