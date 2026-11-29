import { readToken, adminCan } from "./_lib/auth.mjs";
import { listAllChildren } from "./_lib/children.mjs";
import { removeChildEverywhere, deleteFamily } from "./_lib/removal.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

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
  if (kind === "child") {
    const child = (await listAllChildren()).find((c) => c.id === id);
    if (!child) return err(404, "That child wasn't found.");
    await removeChildEverywhere(child);
    await logAction(payload, "Removed a child", `${child.first} ${child.last}`);
    return json({ ok: true });
  }
  if (kind === "parent") {
    const r = await deleteFamily(id);
    if (r.error) return err(404, r.error);
    await logAction(payload, "Deleted a parent account", `${r.account.name} (${r.account.email})`);
    return json({ ok: true, children: r.children });
  }
  return err(400, "Unknown account type.");
};

export const config = { path: "/api/admin-accounts" };
