import crypto from "node:crypto";
import { promisify } from "node:util";
import { getNamedStore, listJSON } from "./store.mjs";
import { hex, normEmail, EMAIL, passwordProblem, ADMIN_PERMS } from "./auth.mjs";

const scrypt = promisify(crypto.scrypt);
const store = () => getNamedStore("auth");
const DUMMY_SALT = crypto.randomBytes(16);
const safe = ({ salt, hash, ...m }) => m;
const cleanPerms = (perms) => [...new Set((Array.isArray(perms) ? perms : []).filter((p) => ADMIN_PERMS.includes(p)))];

export async function listModerators() { return (await listJSON(store(), "mod:")).map(safe).sort((a, b) => a.createdAt - b.createdAt); }
export async function getModerator(id) { return store().get(`mod:${id}`, { type: "json" }).catch(() => null); }

export async function createModerator({ name, email, password, perms }) {
  const e = normEmail(email);
  if (!name || String(name).trim().length < 2) return { error: "Enter the moderator's name.", field: "name" };
  if (!EMAIL.test(e)) return { error: "Enter a valid email address.", field: "email" };
  if (await store().get(`mode:${hex(e)}`, { type: "json" }).catch(() => null)) return { error: "A moderator with this email already exists.", field: "email" };
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  const id = crypto.randomUUID(), salt = crypto.randomBytes(16);
  const m = { id, name: String(name).trim(), email: e, perms: cleanPerms(perms), salt: salt.toString("hex"), hash: (await scrypt(String(password), salt, 64)).toString("hex"), epoch: 1, createdAt: Date.now() };
  await store().setJSON(`mod:${id}`, m);
  await store().setJSON(`mode:${hex(e)}`, id);
  return { moderator: safe(m) };
}

/** Changing permissions or the password signs the moderator out everywhere (epoch bump),
    so the new permissions apply from their next sign-in. */
export async function updateModerator(id, { name, perms, password }) {
  const m = await getModerator(id);
  if (!m) return { error: "That moderator wasn't found." };
  const next = { ...m };
  if (name !== undefined && String(name).trim().length >= 2) next.name = String(name).trim();
  if (perms !== undefined) next.perms = cleanPerms(perms);
  if (password) {
    const problem = passwordProblem(password);
    if (problem) return { error: problem };
    const salt = crypto.randomBytes(16);
    next.salt = salt.toString("hex"); next.hash = (await scrypt(String(password), salt, 64)).toString("hex");
  }
  if (perms !== undefined || password) next.epoch = (m.epoch || 1) + 1;
  await store().setJSON(`mod:${id}`, next);
  return { moderator: safe(next) };
}

export async function deleteModerator(id) {
  const m = await getModerator(id);
  if (!m) return { error: "That moderator wasn't found." };
  await store().delete(`mod:${id}`);
  await store().delete(`mode:${hex(m.email)}`);
  return { ok: true };
}

/** Moderator id for an email, or null (cheap lookup used by sign-in). */
export const moderatorIdForEmail = (email) => store().get(`mode:${hex(normEmail(email))}`, { type: "json" }).catch(() => null);
export async function checkModeratorPassword(m, password) {
  const given = await scrypt(String(password ?? ""), m?.salt ? Buffer.from(m.salt, "hex") : DUMMY_SALT, 64);
  return !!(m?.hash && crypto.timingSafeEqual(given, Buffer.from(m.hash, "hex")));
}
