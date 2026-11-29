import { readToken, adminCan } from "./_lib/auth.mjs";
import { deleteParentAccount } from "./_lib/parents.mjs";
import { listAllChildren, removeChild } from "./_lib/children.mjs";
import { listEnrolments, deleteEnrolment } from "./_lib/enrolments.mjs";
import { deleteO2OForChild } from "./_lib/onetoone.mjs";
import { deleteThreadsForParent } from "./_lib/messages.mjs";
import { deleteUnpaidForParent } from "./_lib/invoices.mjs";
import { json, err } from "./_lib/http.mjs";

/** Removes one child and everything tied to them: their class places and one-to-one requests. */
async function removeChildEverywhere(child, enrolments) {
  await Promise.all(enrolments.filter((e) => e.childId === child.id).map((e) => deleteEnrolment(e.id)));
  await deleteO2OForChild(child.id);
  await removeChild(child.parentId, child.id);
}

// Admin-only account removal (Admin → Parents & Children). Teacher accounts are removed
// through /api/teachers, which also unassigns their classes.
export default async (req) => {
  const payload = readToken(req);
  if (!payload || payload.role !== "admin") return err(401, "Admin sign-in required.");
  if (!(await adminCan(payload, "families"))) return err(403, "Your account doesn't have access to this area.");
  if (req.method !== "DELETE") return err(405, "Method not allowed.");
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  const { kind, id } = body || {};
  if (!id) return err(400, "Missing account.");
  const [children, enrolments] = await Promise.all([listAllChildren(), listEnrolments()]);

  if (kind === "child") {
    const child = children.find((c) => c.id === id);
    if (!child) return err(404, "That child wasn't found.");
    await removeChildEverywhere(child, enrolments);
    return json({ ok: true });
  }
  if (kind === "parent") {
    const theirs = children.filter((c) => c.parentId === id);
    const { error } = await deleteParentAccount(id);
    if (error) return err(404, error);
    for (const c of theirs) await removeChildEverywhere(c, enrolments);
    await deleteThreadsForParent(id);
    await deleteUnpaidForParent(id);
    return json({ ok: true, children: theirs.length });
  }
  return err(400, "Unknown account type.");
};

export const config = { path: "/api/admin-accounts" };
