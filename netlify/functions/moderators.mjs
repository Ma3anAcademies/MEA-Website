import { readToken, isOwnerAdmin, signToken, sessionCookie, SESSION_SECONDS } from "./_lib/auth.mjs";
import { listModerators, createModerator, updateModerator, deleteModerator, getModerator, checkModeratorPassword } from "./_lib/moderators.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

// Moderator accounts: only the main admin login can see or manage them.
export default async (req) => {
  const payload = readToken(req);
  // A moderator changing their own password (needs the current one). Other devices are signed out.
  if (payload && payload.role === "admin" && payload.mod && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return err(400, "Invalid request."); }
    if (b.action !== "password") return err(403, "Only the main admin account can manage moderators.");
    const m = await getModerator(payload.mod);
    if (!m || m.epoch !== payload.epoch) return err(401, "Sign in again first.");
    if (!(await checkModeratorPassword(m, b.current))) return err(400, "Your current password isn't right.", { field: "current" });
    const { moderator, error } = await updateModerator(m.id, { password: b.password });
    if (error) return err(400, error, { field: "password" });
    const fresh = await getModerator(m.id);
    const token = signToken({ role: "admin", id: "admin", mod: fresh.id, perms: fresh.perms, epoch: fresh.epoch, name: fresh.name, email: fresh.email, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
    await logAction(payload, "Changed their own password", moderator.name);
    return json({ ok: true }, 200, { "set-cookie": sessionCookie(req, token, SESSION_SECONDS) });
  }
  if (!isOwnerAdmin(payload)) return err(403, "Only the main admin account can manage moderators.");
  if (req.method === "GET") return json({ moderators: await listModerators() });
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  if (req.method === "POST") {
    const { moderator, error, field } = await createModerator(body || {});
    if (error) return err(400, error, { field });
    await logAction(payload, "Created a moderator", `${moderator.name}: ${moderator.perms.join(", ")}`);
    return json({ moderator });
  }
  if (req.method === "PATCH") {
    if (!body.id) return err(400, "Missing moderator.");
    const { moderator, error } = await updateModerator(body.id, body);
    if (error) return err(400, error);
    await logAction(payload, body.password ? "Reset a moderator's password" : "Changed a moderator", `${moderator.name}${body.perms ? ": " + moderator.perms.join(", ") : ""}`);
    return json({ moderator });
  }
  if (req.method === "DELETE") {
    if (!body.id) return err(400, "Missing moderator.");
    const { error } = await deleteModerator(body.id);
    if (error) return err(404, error);
    await logAction(payload, "Removed a moderator", body.id);
    return json({ ok: true });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/moderators" };
