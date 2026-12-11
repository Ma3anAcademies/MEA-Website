import crypto from "node:crypto";
import { promisify } from "node:util";
import { getNamedStore, listJSON } from "./store.mjs";
import { hex, normEmail, EMAIL, passwordProblem } from "./auth.mjs";
import { emailConfigured } from "./email.mjs";

const scrypt = promisify(crypto.scrypt);
const store = () => getNamedStore("parents");
const getAccount = (id) => store().get(`a:${id}`, { type: "json" }).catch(() => null);
const putAccount = (a) => store().setJSON(`a:${a.id}`, a);
const DUMMY_SALT = crypto.randomBytes(16);
const TOKEN_TTL_MS = 60 * 60 * 1000; // 60 minutes

/** Create a new parent account. If email sending is configured, the account starts
    unverified and { needsVerification, token } is returned for the caller to email —
    otherwise it's auto-verified immediately, so the site still works with zero setup. */
export async function registerParent({ name, email, phone, whatsapp, password }) {
  const e = normEmail(email);
  if (!name || String(name).trim().length < 2) return { error: "Enter your full name.", field: "name" };
  if (!EMAIL.test(e)) return { error: "Enter a valid email address.", field: "email" };
  if (!whatsapp || !String(whatsapp).trim()) return { error: "Enter a WhatsApp number.", field: "whatsapp" };
  const existing = await store().get(`e:${hex(e)}`, { type: "json" }).catch(() => null);
  if (existing) return { error: "An account with this email already exists. Sign in instead, or reset your password.", field: "email" };
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };

  const id = crypto.randomUUID();
  const salt = crypto.randomBytes(16);
  const hash = (await scrypt(String(password), salt, 64)).toString("hex");
  const willVerify = emailConfigured();
  const account = { id, role: "parent", name: String(name).trim(), email: e, phone: phone || "", whatsapp: String(whatsapp).trim(), salt: salt.toString("hex"), hash, epoch: 1, createdAt: Date.now(), verified: !willVerify };
  await putAccount(account);
  await store().setJSON(`e:${hex(e)}`, id);
  if (!willVerify) return { account };
  const token = await createVerificationToken(id);
  return { account, needsVerification: true, token };
}

/** Check email + password. Always does the same work, so timing can't reveal which emails exist. */
export async function verifyParentLogin(email, password) {
  const id = await store().get(`e:${hex(normEmail(email))}`, { type: "json" }).catch(() => null);
  const a = id ? await getAccount(id) : null;
  const salt = a?.salt ? Buffer.from(a.salt, "hex") : DUMMY_SALT;
  const given = await scrypt(String(password ?? ""), salt, 64);
  if (!a?.hash || !crypto.timingSafeEqual(given, Buffer.from(a.hash, "hex"))) return null;
  return a;
}

export async function getParent(id) { return getAccount(id); }
export async function getParentByEmail(email) {
  const id = await store().get(`e:${hex(normEmail(email))}`, { type: "json" }).catch(() => null);
  return id ? getAccount(id) : null;
}

/** Admin-only: every parent account, without password fields. */
export async function listAllParents() {
  return (await listJSON(store(), "a:")).map((v) => ({ id: v.id, name: v.name, email: v.email, phone: v.phone, whatsapp: v.whatsapp || "", createdAt: v.createdAt, verified: v.verified, invitedAt: v.invitedAt || null, discounts: v.discounts || [] }));
}

export async function changeParentPassword(id, current, next) {
  const a = await getAccount(id);
  if (!a) return { error: "Sign in again first." };
  const given = await scrypt(String(current ?? ""), Buffer.from(a.salt, "hex"), 64);
  if (!crypto.timingSafeEqual(given, Buffer.from(a.hash, "hex"))) return { error: "Your current password isn't right." };
  const problem = passwordProblem(next);
  if (problem) return { error: problem };
  const salt = crypto.randomBytes(16);
  const updated = { ...a, salt: salt.toString("hex"), hash: (await scrypt(String(next), salt, 64)).toString("hex"), epoch: a.epoch + 1 };
  await putAccount(updated);
  return { account: updated };
}

/** Admin-only: force-sets a parent's password, bypassing the normal "know your
    current password" or "click the emailed link" flows — for when a family can't
    get into their account any other way. Bumps epoch, which immediately signs
    them out of any device they're currently signed in on (session.mjs checks it
    on every request), same as a self-service reset does. */
export async function adminSetParentPassword(id, newPassword) {
  const a = await getAccount(id);
  if (!a) return { error: "That parent account wasn't found." };
  const problem = passwordProblem(newPassword);
  if (problem) return { error: problem };
  const salt = crypto.randomBytes(16);
  const updated = { ...a, salt: salt.toString("hex"), hash: (await scrypt(String(newPassword), salt, 64)).toString("hex"), epoch: a.epoch + 1 };
  await putAccount(updated);
  return { account: updated };
}

export async function updateParentProfile(id, { name, phone, whatsapp }) {
  const a = await getAccount(id);
  if (!a) return { error: "Sign in again first." };
  const updated = { ...a, name: name ? String(name).trim() : a.name, phone: phone ?? a.phone, whatsapp: whatsapp ?? a.whatsapp };
  await putAccount(updated);
  return { account: updated };
}

// ---------------------------------------------------------------------------
// Email verification and password reset tokens. Both are single-use, expire
// after an hour, and are looked up directly by the (cryptographically random,
// 32-byte) token value — there's no need to hash these the way passwords are,
// since they're short-lived, single-use, and unguessable.
// ---------------------------------------------------------------------------
const tokenStore = () => getNamedStore("auth");
const newToken = () => crypto.randomBytes(32).toString("base64url");

export async function createVerificationToken(parentId) {
  const token = newToken();
  await tokenStore().setJSON(`vtok:${token}`, { parentId, expires: Date.now() + TOKEN_TTL_MS });
  return token;
}
export async function consumeVerificationToken(token) {
  const rec = await tokenStore().get(`vtok:${token}`, { type: "json" }).catch(() => null);
  if (!rec || rec.expires < Date.now()) return { error: "That verification link has expired. Request a new one." };
  await tokenStore().delete(`vtok:${token}`);
  const account = await getAccount(rec.parentId);
  if (!account) return { error: "That account no longer exists." };
  const updated = { ...account, verified: true };
  await putAccount(updated);
  return { account: updated };
}

export async function createResetToken(email) {
  const account = await getParentByEmail(email);
  if (!account) return { account: null }; // caller sends no email but still reports success, for privacy
  const token = newToken();
  await tokenStore().setJSON(`rtok:${token}`, { parentId: account.id, expires: Date.now() + TOKEN_TTL_MS });
  return { account, token };
}
export async function consumeResetToken(token, newPassword) {
  const rec = await tokenStore().get(`rtok:${token}`, { type: "json" }).catch(() => null);
  if (!rec || rec.expires < Date.now()) return { error: "That link has expired. Use \"Forgot password?\" on the sign-in page to get a new one." };
  const problem = passwordProblem(newPassword);
  if (problem) return { error: problem };
  const account = await getAccount(rec.parentId);
  if (!account) return { error: "That account no longer exists." };
  await tokenStore().delete(`rtok:${token}`);
  const salt = crypto.randomBytes(16);
  const updated = { ...account, salt: salt.toString("hex"), hash: (await scrypt(String(newPassword), salt, 64)).toString("hex"), epoch: account.epoch + 1, verified: true };
  await putAccount(updated);
  return { account: updated };
}

/** Admin-only: permanently removes a parent's sign-in account (record + email index). */
export async function deleteParentAccount(id) {
  const a = await getAccount(id);
  if (!a) return { error: "That parent account wasn't found." };
  await store().delete(`a:${id}`);
  await store().delete(`e:${hex(normEmail(a.email))}`);
  return { ok: true, account: a };
}

/** Checks a parent's current password (for self-service changes like email or deleting the account). */
export async function checkParentPassword(id, password) {
  const a = await getAccount(id);
  if (!a || !a.hash) return false;
  const given = await scrypt(String(password ?? ""), Buffer.from(a.salt, "hex"), 64);
  return crypto.timingSafeEqual(given, Buffer.from(a.hash, "hex"));
}
/** Moves a parent's sign-in to a new email address. If email sending is on, the account
    needs re-confirming from the new address (returns a token to email). Signs out other devices. */
export async function changeParentEmail(id, newEmail) {
  const a = await getAccount(id);
  if (!a) return { error: "Sign in again first." };
  const e = normEmail(newEmail);
  if (!EMAIL.test(e)) return { error: "Enter a valid email address." };
  if (e === a.email) return { error: "That's already your email address." };
  if (await store().get(`e:${hex(e)}`, { type: "json" }).catch(() => null)) return { error: "Another account already uses that email address." };
  const willVerify = emailConfigured();
  const updated = { ...a, email: e, verified: !willVerify, epoch: a.epoch + 1 };
  await putAccount(updated);
  await store().setJSON(`e:${hex(e)}`, id);
  await store().delete(`e:${hex(normEmail(a.email))}`);
  return { account: updated, token: willVerify ? await createVerificationToken(id) : null };
}

/** Admin creates a parent's account for them (e.g. moving existing families over at
    launch). It starts unverified with an unusable random password; the parent sets their
    own password from the emailed link (createSetupToken), which also verifies the email. */
export async function adminCreateParent({ name, email, phone, whatsapp }) {
  const e = normEmail(email);
  if (!name || String(name).trim().length < 2) return { error: "Enter the parent's full name.", field: "name" };
  if (!EMAIL.test(e)) return { error: "Enter a valid email address.", field: "email" };
  if (await store().get(`e:${hex(e)}`, { type: "json" }).catch(() => null)) return { error: "An account with this email already exists.", field: "email" };
  const id = crypto.randomUUID(), salt = crypto.randomBytes(16);
  const hash = (await scrypt(crypto.randomBytes(32).toString("hex"), salt, 64)).toString("hex");
  const account = { id, role: "parent", name: String(name).trim().slice(0, 120), email: e, phone: String(phone || "").slice(0, 30), whatsapp: String(whatsapp || "").slice(0, 30), salt: salt.toString("hex"), hash, epoch: 1, createdAt: Date.now(), verified: false, invitedAt: Date.now() };
  await putAccount(account);
  await store().setJSON(`e:${hex(e)}`, id);
  return { account };
}
const SETUP_TTL_MS = 14 * 24 * 60 * 60 * 1000; // invite links last 14 days
/** A "set up your account" link for an admin-created account: choosing a password through
    it signs the parent in and marks the email as verified (same as a password reset). */
export async function createSetupToken(parentId) {
  const a = await getAccount(parentId);
  if (!a) return { error: "That parent account wasn't found." };
  const token = newToken();
  await tokenStore().setJSON(`rtok:${token}`, { parentId, expires: Date.now() + SETUP_TTL_MS, setup: true });
  await putAccount({ ...a, invitedAt: Date.now() });
  return { account: a, token };
}

/** Saves extra fields on a parent account (discounts, removal requests …). Never touches sign-in fields. */
export async function updateParentFields(id, patch) {
  const a = await getAccount(id); if (!a) return { error: "That parent account wasn't found." };
  const { salt, hash, epoch, email, id: _i, ...safe } = patch || {};
  const updated = { ...a, ...safe };
  await putAccount(updated);
  return { account: updated };
}
