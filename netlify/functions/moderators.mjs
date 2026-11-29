import { readToken, isOwnerAdmin } from "./_lib/auth.mjs";
import { listModerators, createModerator, updateModerator, deleteModerator } from "./_lib/moderators.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

// Moderator accounts: only the main admin login can see or manage them.
export default async (req) => {
  const payload = readToken(req);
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
