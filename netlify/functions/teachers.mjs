import { readToken, adminCan } from "./_lib/auth.mjs";
import { listTeachers, createTeacher, updateTeacher, deleteTeacher } from "./_lib/teachers.mjs";
import { listClasses, updateClass } from "./_lib/classes.mjs";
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
  if (!payload || payload.role !== "admin") return err(401, "Admin sign-in required.");
  const NOPE = () => err(403, "Your account doesn't have access to this area.");

  if (req.method === "POST") {
    if (!(await adminCan(payload, "teachers"))) return NOPE();
    let body; try { body = await req.json(); } catch { return err(400, "Invalid request."); }
    const { teacher, error, field } = await createTeacher(body);
    if (error) return err(400, error, { field });
    const { salt, hash, ...safe } = teacher;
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
    if (error) return err(404, error);
    const { salt, hash, ...safe } = teacher;
    return json({ teacher: safe });
  }
  if (req.method === "DELETE") {
    if (!(await adminCan(payload, "teachers"))) return NOPE();
    let body; try { body = await req.json(); } catch { body = {}; }
    const id = body.id || new URL(req.url).searchParams.get("id");
    if (!id) return err(400, "Missing teacher id.");
    // Clear this teacher from any classes assigned to them, so the class survives
    // (just unassigned) rather than pointing at a deleted account.
    const theirs = (await listClasses()).filter((c) => c.teacherId === id);
    for (const c of theirs) await updateClass(c.id, { teacherId: "" });
    const { error } = await deleteTeacher(id);
    if (error) return err(404, error);
    return json({ ok: true, unassigned: theirs.length });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/teachers" };
