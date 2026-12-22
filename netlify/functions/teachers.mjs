import { readToken, adminCan, signToken, sessionCookie, SESSION_SECONDS } from "./_lib/auth.mjs";
import { listTeachers, createTeacher, updateTeacher, deleteTeacher, getTeacher, verifyTeacherLogin, adminSetTeacherPassword } from "./_lib/teachers.mjs";
import { listClasses, updateClass } from "./_lib/classes.mjs";
import { cleanSlotList } from "./_lib/pricing-settings.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

export default async (req) => {
  const payload = readToken(req);

  if (req.method === "GET") {
    const teachers = await listTeachers();
    // This GET is intentionally public (no sign-in required): a class's assigned teacher
    // is shown on course pages and to every family, so it carries only public profile
    // fields — never password data, email addresses or pay (admin gets those from
    // /api/admin-directory).
    return json({ teachers: teachers.map((t) => ({ id: t.id, name: t.name, subjects: t.subjects || "", levels: t.levels || "", qual: t.qual || "", bio: t.bio || "", publish: !!t.publish, createdAt: t.createdAt })) });
  }
  // A teacher can set their own weekly availability (used to match one-to-one lessons).
  if (payload && payload.role === "teacher" && req.method === "PATCH") {
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    if (body.id !== payload.id || Object.keys(body).some((k) => !["id", "availability"].includes(k))) return err(403, "You can only change your own availability.");
    const { teacher, error } = await updateTeacher(payload.id, { availability: cleanSlotList(body.availability) });
    if (error) return err(404, error);
    return json({ availability: teacher.availability });
  }
  // A teacher changing their own password (needs the current one). Other devices are signed out.
  if (payload && payload.role === "teacher" && req.method === "POST") {
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    if (body.action !== "password") return err(403, "Only admin can create teacher accounts.");
    const t = await getTeacher(payload.id);
    if (!t || !(await verifyTeacherLogin(t.email, body.current))) return err(400, "Your current password isn't right.", { field: "current" });
    if (String(body.password) === String(body.current)) return err(400, "Choose a new password that's different from your current one.", { field: "password" });
    const { teacher, error } = await adminSetTeacherPassword(t.id, body.password);
    if (error) return err(400, error, { field: "password" });
    if (teacher.pwDefault) await updateTeacher(t.id, { pwDefault: false });
    const token = signToken({ role: "teacher", id: teacher.id, name: teacher.name, email: teacher.email, epoch: teacher.epoch, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
    return json({ ok: true }, 200, { "set-cookie": sessionCookie(req, token, SESSION_SECONDS) });
  }
  if (!payload || payload.role !== "admin") return err(401, "Admin sign-in required.");
  const NOPE = () => err(403, "Your account doesn't have access to this area.");

  if (req.method === "POST") {
    if (!(await adminCan(payload, "teachers"))) return NOPE();
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    const { teacher, error, field } = await createTeacher(body);
    if (error) return err(400, error, { field });
    const { salt, hash, ...safe } = teacher;
    await logAction(payload, "Created a teacher account", teacher.name);
    return json({ teacher: safe });
  }
  if (req.method === "PATCH") {
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    const { id, ...patch } = body || {};
    if (!id) return err(400, "Missing teacher id.");
    // Only these profile fields can be changed here (password changes have their own flow).
    const clean = {};
    for (const k of ["name", "subjects", "levels", "qual", "bio"]) if (patch[k] !== undefined) clean[k] = String(patch[k]).slice(0, 2000);
    if (patch.publish !== undefined) clean.publish = !!patch.publish;
    if (Object.keys(clean).length && !(await adminCan(payload, "teachers"))) return NOPE();
    // Hourly pay (for the wage calculator) needs the "wages" permission.
    if (patch.hourlyRate !== undefined) {
      if (!(await adminCan(payload, "wages"))) return NOPE();
      const r = Number(patch.hourlyRate);
      if (!(r >= 0 && r <= 1000)) return err(400, "Enter an hourly rate between £0 and £1000.");
      clean.hourlyRate = Math.round(r * 100) / 100;
    }
    if (!Object.keys(clean).length) return err(400, "Nothing to update.");
    const { teacher, error } = await updateTeacher(id, clean);
    if (!error) await logAction(payload, clean.hourlyRate !== undefined ? "Changed a teacher's hourly pay" : "Edited a teacher", `${teacher.name}: ${Object.keys(clean).join(", ")}`);
    if (error) return err(404, error);
    const { salt, hash, ...safe } = teacher;
    return json({ teacher: safe });
  }
  if (req.method === "DELETE") {
    if (!(await adminCan(payload, "teachers"))) return NOPE();
    let body; try { body = await req.json(); } catch { body = {}; }
    const id = body.id || new URL(req.url).searchParams.get("id");
    if (!id) return err(400, "Missing teacher id.");
    const reason = String(body.reason || "").trim().slice(0, 500);
    if (!reason) return err(400, "Add a reason (it's kept in the activity log).", { field: "reason" });
    // Clear this teacher from any classes assigned to them, so the class survives
    // (just unassigned) rather than pointing at a deleted account.
    const theirs = (await listClasses()).filter((c) => c.teacherId === id);
    for (const c of theirs) await updateClass(c.id, { teacherId: "", teacherHistory: [...(c.teacherHistory || []), { at: Date.now(), from: id, to: "", reason: "Teacher account removed: " + reason, by: payload.mod ? payload.name || "Moderator" : "Admin" }] });
    const { error } = await deleteTeacher(id);
    if (error) return err(404, error);
    await logAction(payload, "Removed a teacher account", `${id}: ${reason}`);
    return json({ ok: true, unassigned: theirs.length });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/teachers" };
