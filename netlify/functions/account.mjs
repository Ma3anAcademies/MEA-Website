import { readToken, clearCookie, signToken, sessionCookie, SESSION_SECONDS, passwordProblem } from "./_lib/auth.mjs";
import { getParent, updateParentProfile, changeParentPassword, checkParentPassword, changeParentEmail } from "./_lib/parents.mjs";
import { listChildren, updateChild } from "./_lib/children.mjs";
import { siteUrl } from "./_lib/prefs.mjs";
import { removeChildEverywhere, deleteFamily } from "./_lib/removal.mjs";
import { sendVerificationEmail } from "./_lib/email.mjs";
import { emailAdmins } from "./_lib/recipients.mjs";
import { json, err } from "./_lib/http.mjs";

// A parent managing their own account: profile, password, email address, removing a
// child, or deleting the whole account.
export default async (req) => {
  const payload = readToken(req);
  if (!payload || payload.role !== "parent") return err(401, "Sign in first.");
  const me = await getParent(payload.id);
  if (!me || me.epoch !== payload.epoch) return err(401, "Sign in again first.");
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  const origin = new URL(req.url).origin;
  const freshCookie = (a) => ({ "set-cookie": sessionCookie(req, signToken({ role: "parent", id: a.id, name: a.name, email: a.email, epoch: a.epoch, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }), SESSION_SECONDS) });

  if (req.method === "PATCH") {
    if (!body.name || String(body.name).trim().length < 2) return err(400, "Enter your full name.");
    const { account, error } = await updateParentProfile(payload.id, { name: String(body.name).trim().slice(0, 120), phone: String(body.phone || "").slice(0, 30), whatsapp: body.whatsapp !== undefined ? String(body.whatsapp).slice(0, 30) : undefined });
    if (error) return err(400, error);
    return json({ user: { name: account.name, phone: account.phone, whatsapp: account.whatsapp || "" } });
  }
  if (req.method === "POST" && body.action === "password") {
    const problem = passwordProblem(body.password); if (problem) return err(400, problem, { field: "password" });
    const { account, error } = await changeParentPassword(payload.id, body.current, body.password);
    if (error) return err(400, error, { field: "current" });
    return json({ ok: true }, 200, freshCookie(account)); // stays signed in here; other devices are signed out
  }
  if (req.method === "POST" && body.action === "email") {
    if (!(await checkParentPassword(payload.id, body.password))) return err(400, "That password isn't right.", { field: "password" });
    const { account, token, error } = await changeParentEmail(payload.id, body.email);
    if (error) return err(400, error, { field: "email" });
    if (token) { await sendVerificationEmail(account.email, account.name, `${origin}/#/account/verify?token=${token}`); return json({ ok: true, needsVerification: true, email: account.email }, 200, { "set-cookie": clearCookie(req) }); }
    return json({ ok: true, email: account.email }, 200, freshCookie(account));
  }
  // Removing a child is a request: MEA approves it (Admin → Parents & Children).
  if (req.method === "DELETE" && body.childId) {
    const child = (await listChildren(payload.id)).find((c) => c.id === body.childId);
    if (!child) return err(404, "That child wasn't found.");
    if (body.cancel) { await updateChild(payload.id, child.id, { removalRequest: null }); return json({ ok: true, cancelled: true }); }
    const removalRequest = { at: Date.now(), reason: String(body.reason || "").slice(0, 500) };
    await updateChild(payload.id, child.id, { removalRequest });
    await emailAdmins("families", { subject: `Request to remove a child: ${child.first} ${child.last}`, heading: "A family asked to remove a child", paragraphs: [`${me.name} has asked to remove ${child.first} ${child.last} from their account.`, removalRequest.reason ? `Their reason: ${removalRequest.reason}` : "", "Approve or decline it in Admin → Parents & Children."].filter(Boolean), button: { label: "Open Parents & Children", link: `${await siteUrl(origin)}/#/admin/families/child/${child.id}` } });
    return json({ ok: true, requested: true, removalRequest });
  }
  if (req.method === "DELETE") {
    if (!(await checkParentPassword(payload.id, body.password))) return err(400, "That password isn't right.", { field: "password" });
    const r = await deleteFamily(payload.id);
    if (r.error) return err(400, r.error);
    await emailAdmins("families", { subject: `A family deleted their account: ${me.name}`, heading: "Account deleted by parent", paragraphs: [`${me.name} (${me.email}) deleted their account and ${r.children} child profile${r.children === 1 ? "" : "s"}. Paid invoices are kept as records.`] });
    return json({ ok: true }, 200, { "set-cookie": clearCookie(req) });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/account" };
