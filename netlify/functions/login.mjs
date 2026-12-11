import { discountsForParent } from "./_lib/discounts.mjs";
import { verifyParentLogin } from "./_lib/parents.mjs";
import { verifyTeacherLogin } from "./_lib/teachers.mjs";
import { adminConfigured, verifyAdminLogin, signToken, sessionCookie, SESSION_SECONDS } from "./_lib/auth.mjs";
import { moderatorIdForEmail, getModerator, checkModeratorPassword } from "./_lib/moderators.mjs";
import { clientIp, lockStatus, recordFailure, clearFailures, tooMany } from "./_lib/ratelimit.mjs";
import { teacherView } from "./_lib/teacher-view.mjs";
import { rememberOrigin } from "./_lib/prefs.mjs";
import { json, err } from "./_lib/http.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async (req, context) => {
  if (req.method !== "POST") return err(405, "Method not allowed.");

  const ip = clientIp(req, context);
  let body;
  try { body = await req.json(); } catch { return err(400, "Invalid request."); }
  const { email, password } = body;

  // Check a parent account, a teacher account, a moderator account and the site admin
  // login (its "username" goes in the same field) all at the same time rather than one
  // after another — the first match in that order wins. Running them together is what
  // keeps sign-in quick: each check is a storage read plus a deliberately slow password hash.
  const checkModerator = async () => {
    const id = await moderatorIdForEmail(email);
    const m = id ? await getModerator(id) : null;
    return (await checkModeratorPassword(m, password)) ? m : null;
  };
  const [status, account, teacher, moderator, adminCreds] = await Promise.all([
    lockStatus("login", ip),
    verifyParentLogin(email, password),
    verifyTeacherLogin(email, password),
    checkModerator(),
    adminConfigured() ? verifyAdminLogin(email, password) : null,
  ]);
  if (status.locked) return err(429, tooMany(status.minutes));

  if (!account && !teacher && !moderator && !adminCreds) {
    await recordFailure("login", ip, status);
    await sleep(500);
    return err(401, "That email and password don't match. Check them and try again, or reset your password.");
  }
  if (status.rec) await clearFailures("login", ip);
  await rememberOrigin(new URL(req.url).origin); // for links in emails sent by the daily job

  if (account && !account.verified) {
    return err(403, "Please confirm your email address before signing in. Check your inbox for the verification link, or request a new one.", { needsVerification: true, email: account.email });
  }

  if (!account && !teacher && moderator) {
    const token = signToken({ role: "admin", id: "admin", mod: moderator.id, perms: moderator.perms, epoch: moderator.epoch, name: moderator.name, email: moderator.email, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
    return json({ ok: true, user: { role: "admin", id: "admin", name: moderator.name, email: moderator.email, mod: true, perms: moderator.perms } }, 200, { "set-cookie": sessionCookie(req, token, SESSION_SECONDS) });
  }
  if (!account && !teacher && adminCreds) {
    const token = signToken({ role: "admin", id: "admin", name: adminCreds.username, email: "", v: adminCreds.version, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
    return json({ ok: true, user: { role: "admin", id: "admin", name: adminCreds.username, email: "" } }, 200, { "set-cookie": sessionCookie(req, token, SESSION_SECONDS) });
  }
  if (!account && teacher) {
    const token = signToken({ role: "teacher", id: teacher.id, name: teacher.name, email: teacher.email, epoch: teacher.epoch, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
    return json({ ok: true, user: await teacherView(teacher) }, 200, { "set-cookie": sessionCookie(req, token, SESSION_SECONDS) });
  }
  const token = signToken({ role: "parent", id: account.id, name: account.name, email: account.email, epoch: account.epoch, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
  return json(
    { ok: true, user: { role: "parent", id: account.id, name: account.name, email: account.email, phone: account.phone, whatsapp: account.whatsapp || "", discounts: await discountsForParent(account) } },
    200,
    { "set-cookie": sessionCookie(req, token, SESSION_SECONDS) }
  );
};

export const config = { path: "/api/login" };
