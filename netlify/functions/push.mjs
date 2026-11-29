import { readToken } from "./_lib/auth.mjs";
import { vapidKeys, saveSubscription, removeSubscription, listSubscriptions, pushTo } from "./_lib/push.mjs";
import { json, err } from "./_lib/http.mjs";

// Phone notifications for the installed app: the browser asks for the site's public key,
// then registers the device here against the signed-in account. Parents, teachers and
// admin/moderators can each switch it on for their own devices.
export default async (req) => {
  const payload = readToken(req);
  if (req.method === "GET") {
    const { publicKey } = await vapidKeys();
    if (!payload) return json({ publicKey });
    const me = payload.mod ? "mod:" + payload.mod : payload.id;
    const endpoint = new URL(req.url).searchParams.get("endpoint");
    const subs = await listSubscriptions(me);
    return json({ publicKey, devices: subs.length, thisDevice: !!endpoint && subs.some((s) => s.endpoint === endpoint) });
  }
  if (!payload) return err(401, "Sign in first.");
  const me = payload.mod ? "mod:" + payload.mod : payload.id;
  let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  if (req.method === "POST" && body.test) {
    const sent = await pushTo(me, { title: "MEA notifications are on", body: "You'll get alerts like this on this device for messages, lessons and payments.", url: "/" });
    return json({ sent });
  }
  if (req.method === "POST") {
    const r = await saveSubscription(me, body.subscription, { device: body.device });
    if (r.error) return err(400, r.error);
    return json({ ok: true });
  }
  if (req.method === "DELETE") {
    if (body.endpoint) await removeSubscription(me, body.endpoint);
    return json({ ok: true });
  }
  return err(405, "Method not allowed.");
};
export const config = { path: "/api/push" };
