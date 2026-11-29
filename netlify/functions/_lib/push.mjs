/* Phone notifications (Web Push) for people who've installed the MEA app and switched
   notifications on. Uses only Node's built-in crypto (no extra packages):
   - VAPID keys identify this site to the browsers' push services. They're created
     automatically the first time they're needed and kept in storage, so there's nothing
     to set up. (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY env vars override them if set.)
   - Each device's subscription is stored against the account it was turned on for.
   - Messages are encrypted for the device as the Web Push standard requires (RFC 8291,
     "aes128gcm"), and signed with the VAPID key (RFC 8292).
   Nothing here ever throws: a failed push must never break the action that caused it. */
import crypto from "node:crypto";
import { getNamedStore, listJSON } from "./store.mjs";

const store = () => getNamedStore("push");
const b64u = (buf) => Buffer.from(buf).toString("base64url");
const unb64u = (s) => Buffer.from(String(s), "base64url");
const hashOf = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 24);

/** The site's VAPID key pair: { publicKey, privateKey } as base64url (raw P-256). */
export async function vapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  const saved = await store().get("vapid", { type: "json" }).catch(() => null);
  if (saved && saved.publicKey && saved.privateKey) return saved;
  const ecdh = crypto.createECDH("prime256v1"); ecdh.generateKeys();
  const keys = { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()), createdAt: Date.now() };
  await store().setJSON("vapid", keys);
  return keys;
}

function privateKeyObject(pubB64, privB64) {
  const pub = unb64u(pubB64);
  return crypto.createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: privB64 } });
}

/** The "Authorization: vapid t=…, k=…" header for one push service. */
export function vapidHeader(endpoint, keys, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.sign("sha256", Buffer.from(`${head}.${body}`), { key: privateKeyObject(keys.publicKey, keys.privateKey), dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.publicKey}`;
}

/** Encrypts a payload for one subscription (RFC 8291, aes128gcm, single record). */
export function encryptPayload(subscription, payload) {
  const uaPublic = unb64u(subscription.keys.p256dh), authSecret = unb64u(subscription.keys.auth);
  const ecdh = crypto.createECDH("prime256v1"); ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(), shared = ecdh.computeSecret(uaPublic);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]), 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ct = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21); salt.copy(header, 0); header.writeUInt32BE(4096, 16); header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, ct]);
}

/* ---- Subscriptions ---- */
const subKey = (userId, endpoint) => `s:${userId}:${hashOf(endpoint)}`;
const cleanSub = (s) => s && typeof s.endpoint === "string" && /^https:\/\//.test(s.endpoint) && s.keys && s.keys.p256dh && s.keys.auth ? { endpoint: s.endpoint, keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) } } : null;

/** Saves a device for an account. A device belongs to one account at a time, so it's
    removed from any other account first (e.g. a shared family tablet). */
export async function saveSubscription(userId, sub, info = {}) {
  const s = cleanSub(sub); if (!s) return { error: "That isn't a valid notification subscription." };
  const h = hashOf(s.endpoint), { blobs } = await store().list({ prefix: "s:" });
  await Promise.all(blobs.filter((b) => b.key.endsWith(":" + h) && b.key !== subKey(userId, s.endpoint)).map((b) => store().delete(b.key)));
  await store().setJSON(subKey(userId, s.endpoint), { ...s, userId, at: Date.now(), device: String(info.device || "").slice(0, 120) });
  return { ok: true };
}
export async function removeSubscription(userId, endpoint) { await store().delete(subKey(userId, endpoint)); }
export async function listSubscriptions(userId) { return listJSON(store(), `s:${userId}:`); }
/** Removes every device for an account (used when an account is deleted). */
export async function removeAllSubscriptions(userId) { const { blobs } = await store().list({ prefix: `s:${userId}:` }); await Promise.all(blobs.map((b) => store().delete(b.key))); }

/** Sends { title, body, url } to every device the account has switched on.
    Returns how many devices accepted it. Devices the push service says are gone are removed. */
export async function pushTo(userId, { title = "MEA", body = "", url = "/", tag } = {}) {
  try {
    if (!userId) return 0;
    const subs = await listSubscriptions(userId); if (!subs.length) return 0;
    const keys = await vapidKeys();
    const subject = process.env.SITE_URL ? process.env.SITE_URL.replace(/\/+$/, "") : "mailto:" + (process.env.ADMIN_NOTIFY_EMAIL || "hello@meatuition.org.uk");
    const payload = JSON.stringify({ title: String(title).slice(0, 80), body: String(body).slice(0, 240), url, tag: tag || undefined });
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        const res = await fetch(s.endpoint, { method: "POST", headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "normal", Authorization: vapidHeader(s.endpoint, keys, subject) }, body: encryptPayload(s, payload) });
        if (res.status === 404 || res.status === 410) await removeSubscription(userId, s.endpoint);
        else if (res.ok) sent++;
        else console.error("push rejected", res.status, await res.text().catch(() => ""));
      } catch (e) { console.error("push send failed", e); }
    }));
    return sent;
  } catch (e) { console.error("pushTo failed", e); return 0; }
}
/** Same notification to several accounts. */
export async function pushToMany(userIds, n) { let sent = 0; for (const id of [...new Set(userIds.filter(Boolean))]) sent += await pushTo(id, n); return sent; }
