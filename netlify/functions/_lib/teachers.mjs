import crypto from "node:crypto";
import { promisify } from "node:util";
import { getNamedStore, listJSON } from "./store.mjs";
import { hex, normEmail, EMAIL, passwordProblem } from "./auth.mjs";

const scrypt = promisify(crypto.scrypt);
const store = () => getNamedStore("teachers");
const DUMMY_SALT = crypto.randomBytes(16);

export async function listTeachers() {
  const out = await listJSON(store(), "t:");
  return out;
}
/** Is this address a teacher's sign-in email? (Used to hold back teacher emails.) */
export async function isTeacherEmail(email) {
  if (!email) return false;
  return !!(await store().get(`e:${hex(normEmail(email))}`, { type: "json" }).catch(() => null));
}
export async function getTeacher(id) { return store().get(`t:${id}`, { type: "json" }).catch(() => null); }

/** Admin creates a teacher account directly (there's no self-service sign-up for staff). */
export async function createTeacher({ name, email, password, subjects, levels, qual, bio, hourlyRate }) {
  const e = normEmail(email);
  if (!name || String(name).trim().length < 2) return { error: "Enter the teacher's name.", field: "name" };
  if (!EMAIL.test(e)) return { error: "Enter a valid email address.", field: "email" };
  const existing = await store().get(`e:${hex(e)}`, { type: "json" }).catch(() => null);
  if (existing) return { error: "A teacher account with this email already exists.", field: "email" };
  const problem = passwordProblem(password);
  if (problem) return { error: problem, field: "password" };
  const id = crypto.randomUUID();
  const salt = crypto.randomBytes(16);
  const hash = (await scrypt(String(password), salt, 64)).toString("hex");
  const teacher = { id, role: "teacher", name: String(name).trim(), email: e, salt: salt.toString("hex"), hash, epoch: 1, subjects: subjects || "", levels: levels || "", qual: qual || "", bio: bio || "", publish: false, hourlyRate: Number(hourlyRate) >= 0 ? Math.round(Number(hourlyRate) * 100) / 100 : 0, createdAt: Date.now() };
  await store().setJSON(`t:${id}`, teacher);
  await store().setJSON(`e:${hex(e)}`, id);
  return { teacher };
}

export async function verifyTeacherLogin(email, password) {
  const id = await store().get(`e:${hex(normEmail(email))}`, { type: "json" }).catch(() => null);
  const t = id ? await getTeacher(id) : null;
  const salt = t?.salt ? Buffer.from(t.salt, "hex") : DUMMY_SALT;
  const given = await scrypt(String(password ?? ""), salt, 64);
  if (!t?.hash || !crypto.timingSafeEqual(given, Buffer.from(t.hash, "hex"))) return null;
  return t;
}

/** Admin-only: force-sets a teacher's password. Bumps epoch, which immediately
    signs them out of any device they're currently signed in on (session.mjs
    checks it on every request) — same effect a parent's self-service reset has. */
export async function adminSetTeacherPassword(id, newPassword) {
  const t = await getTeacher(id);
  if (!t) return { error: "That teacher wasn't found." };
  const problem = passwordProblem(newPassword);
  if (problem) return { error: problem };
  const salt = crypto.randomBytes(16);
  const updated = { ...t, salt: salt.toString("hex"), hash: (await scrypt(String(newPassword), salt, 64)).toString("hex"), epoch: (t.epoch || 1) + 1 };
  await store().setJSON(`t:${id}`, updated);
  return { teacher: updated };
}

export async function updateTeacher(id, patch) {
  const existing = await getTeacher(id);
  if (!existing) return { error: "That teacher wasn't found." };
  const updated = { ...existing, ...patch };
  await store().setJSON(`t:${id}`, updated);
  return { teacher: updated };
}

/** Admin-only: permanently removes a teacher's sign-in account. Any classes
    assigned to them are NOT deleted — they're left with no teacher assigned
    (teacherId cleared) so admin can reassign rather than losing the class. */
export async function deleteTeacher(id) {
  const existing = await getTeacher(id);
  if (!existing) return { error: "That teacher wasn't found." };
  await store().delete(`t:${id}`);
  await store().delete(`e:${hex(normEmail(existing.email))}`);
  return { ok: true };
}
