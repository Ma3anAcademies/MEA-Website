import { readToken, adminCan } from "./_lib/auth.mjs";
import { runDaily, lastDailyRun } from "./_lib/daily.mjs";
import { listActions } from "./_lib/audit.mjs";
import { logAction } from "./_lib/audit.mjs";
import { PARENT_EMAILS, getParentEmailSettings, saveParentEmailSettings } from "./_lib/email-settings.mjs";
import { json, err } from "./_lib/http.mjs";

// Admin utilities: the activity log, running the daily job by hand, and which emails parents get.
export default async (req) => {
  const payload = readToken(req);
  if (!payload || payload.role !== "admin") return err(401, "Admin sign-in required.");
  const url = new URL(req.url);
  if (req.method === "GET") {
    if (url.searchParams.get("log")) {
      if (!(await adminCan(payload, "reports"))) return err(403, "Your account doesn't have access to this area.");
      return json({ log: await listActions(400) });
    }
    if (url.searchParams.get("emails")) return json({ kinds: PARENT_EMAILS, settings: await getParentEmailSettings() });
    return json({ lastRun: await lastDailyRun() });
  }
  // Which emails parents get.
  if (req.method === "PATCH") {
    if (!(await adminCan(payload, "setup"))) return err(403, "Your account doesn't have access to this area.");
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    const settings = await saveParentEmailSettings(body.parentEmails || {});
    await logAction(payload, "Changed which emails parents get", Object.entries(body.parentEmails || {}).map(([k, v]) => `${k}: ${v ? "on" : "off"}`).join(", "));
    return json({ settings });
  }
  if (req.method === "POST") {
    if (!(await adminCan(payload, "setup"))) return err(403, "Your account doesn't have access to this area.");
    const r = await runDaily({ force: true });
    await logAction(payload, "Ran the daily tasks by hand", JSON.stringify(r));
    return json({ result: r });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/admin-tools" };
