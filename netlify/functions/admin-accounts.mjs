import { readToken, adminCan } from "./_lib/auth.mjs";
import { listAllChildren, listChildren, addChild } from "./_lib/children.mjs";
import { adminCreateParent, createSetupToken, getParent } from "./_lib/parents.mjs";
import { sendAccountInviteEmail, emailConfigured } from "./_lib/email.mjs";
import { siteUrl } from "./_lib/prefs.mjs";
import { removeChildEverywhere, deleteFamily } from "./_lib/removal.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

// Admin → Parents & Children: create a parent account for a family (with their children)
// and email them a link to choose a password; resend that link; remove accounts. Teacher
// accounts are removed through /api/teachers, which also unassigns their classes.
export default async (req) => {
  const payload = readToken(req);
  if (!payload || payload.role !== "admin") return err(401, "Admin sign-in required.");
  if (!(await adminCan(payload, "families"))) return err(403, "Your account doesn't have access to this area.");
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  const origin = new URL(req.url).origin;
  const invite = async (account, kids) => {
    const { token } = await createSetupToken(account.id);
    await sendAccountInviteEmail(account.email, account.name, `${await siteUrl(origin)}/#/account/password-reset?stage=set&welcome=1&token=${token}`, kids);
  };
  if (req.method === "POST" && body.action === "createParent") {
    if (!emailConfigured()) return err(400, "Connect email sending first (Setup & Integrations), so the family can get their set-up link.");
    const kids = (Array.isArray(body.children) ? body.children : []).filter((k) => k && (k.first || k.last)).slice(0, 10);
    for (const k of kids) if (!k.first || !k.last || !k.sys || !k.stage) return err(400, "Give each child a first name, surname, education system and year.");
    const { account, error, field } = await adminCreateParent(body);
    if (error) return err(400, error, { field });
    const children = [];
    for (const k of kids) { const r = await addChild(account.id, k); if (r.child) children.push(r.child); }
    if (body.sendInvite !== false) await invite(account, children.map((c) => c.first));
    await logAction(payload, "Created a parent account", `${account.name} (${account.email}), ${children.length} child${children.length === 1 ? "" : "ren"}`);
    const { salt, hash, ...safe } = account;
    return json({ parent: { ...safe, invitedAt: body.sendInvite !== false ? Date.now() : null }, children });
  }
  if (req.method === "POST" && body.action === "resendInvite") {
    if (!emailConfigured()) return err(400, "Connect email sending first.");
    const a = await getParent(body.id);
    if (!a) return err(404, "That parent account wasn't found.");
    if (a.verified) return err(400, "This parent has already set up their account. Use Reset password if they're stuck.");
    await invite(a, (await listChildren(a.id)).map((c) => c.first));
    await logAction(payload, "Resent a set-up email", a.email);
    return json({ ok: true });
  }
  if (req.method !== "DELETE") return err(405, "Method not allowed.");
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
