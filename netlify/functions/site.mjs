import { readToken, adminCan } from "./_lib/auth.mjs";
import { getSite, saveSite, SITE_PERMS } from "./_lib/site.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

// Public website content (anyone can read it); admin edits it, each part needing the
// matching admin permission for moderators.
export default async (req) => {
  if (req.method === "GET") return json({ site: await getSite() });
  const payload = readToken(req);
  if (!payload || payload.role !== "admin") return err(401, "Admin sign-in required.");
  if (req.method !== "PATCH" && req.method !== "POST") return err(405, "Method not allowed.");
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  for (const k of Object.keys(body || {})) if (SITE_PERMS[k] && !(await adminCan(payload, SITE_PERMS[k]))) return err(403, "Your account doesn't have access to change that.");
  const site = await saveSite(body || {});
  await logAction(payload, "Updated website content", Object.keys(body || {}).join(", "));
  return json({ site });
};

export const config = { path: "/api/site" };
