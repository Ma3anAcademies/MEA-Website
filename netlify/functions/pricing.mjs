import { readToken, adminCan } from "./_lib/auth.mjs";
import { getPricing, savePricing, SETTING_PERMS } from "./_lib/pricing-settings.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

// Prices are only shown to signed-in users, so reading needs a session too.
export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");
  if (req.method === "GET") return json({ pricing: await getPricing() });
  if (req.method === "POST") {
    if (payload.role !== "admin") return err(403, "Only admin can change prices.");
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    // Moderators may only change the settings their permissions cover.
    for (const k of Object.keys(body || {})) if (SETTING_PERMS[k] && !(await adminCan(payload, SETTING_PERMS[k]))) return err(403, "Your account doesn't have access to change that setting.");
    const pricing = await savePricing(body || {});
    await logAction(payload, "Changed settings", Object.keys(body || {}).join(", "));
    return json({ pricing });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/pricing" };
