import { readToken } from "./_lib/auth.mjs";
import { getPrefs, setPrefs, PREF_KEYS } from "./_lib/prefs.mjs";
import { json, err } from "./_lib/http.mjs";

// Email preferences (Settings > Notifications) for the signed-in account: which
// non-essential emails they want — general updates, messages, reminders, announcements.
export default async (req) => {
  const payload = readToken(req);
  if (!payload) return err(401, "Sign in first.");
  const id = payload.mod ? "mod:" + payload.mod : payload.id;
  if (req.method === "GET") return json({ prefs: await getPrefs(id) });
  if (req.method !== "POST") return err(405, "Method not allowed.");
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  const patch = {}; for (const k of PREF_KEYS) if (body[k] !== undefined) patch[k] = !!body[k];
  return json({ prefs: await setPrefs(id, patch) });
};
export const config = { path: "/api/notify-prefs" };
