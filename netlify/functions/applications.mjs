/* "Work with us": teachers apply from the public website; admin (or a moderator with the
   Teachers permission) reviews applications in Admin → Job applications.
   - POST (public, rate-limited): a new application, with an optional CV (PDF or Word, up to 3 MB).
   - GET (admin): the list, or ?cv=<id> to download that application's CV.
   - PATCH (admin): change an application's status or notes.  DELETE (admin): remove it.
   The MEA team is alerted (email + phone notification). Applicants are not emailed. */
import crypto from "node:crypto";
import { readToken, adminCan, EMAIL, normEmail } from "./_lib/auth.mjs";
import { getNamedStore, listJSON } from "./_lib/store.mjs";
import { clientIp, allowAction, tooMany } from "./_lib/ratelimit.mjs";
import { emailAdmins } from "./_lib/recipients.mjs";
import { siteUrl } from "./_lib/prefs.mjs";
import { logAction } from "./_lib/audit.mjs";
import { json, err } from "./_lib/http.mjs";

const store = () => getNamedStore("applications");
export const APP_STATUSES = ["New", "Reviewing", "Interview", "Offered", "Not progressed"];
const CV_TYPES = { "application/pdf": "pdf", "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx" };
const MAX_CV = 3 * 1024 * 1024;
const str = (v, n) => String(v ?? "").trim().slice(0, n);
const list = (v, n) => (Array.isArray(v) ? v : []).map((x) => str(x, 60)).filter(Boolean).slice(0, n);

export default async (req, context) => {
  if (req.method === "POST") {
    const ip = clientIp(req, context);
    if (!(await allowAction("apply", ip, { max: 5, windowMs: 60 * 60 * 1000 }))) return err(429, tooMany(60));
    let b; try { b = await req.json(); } catch { return err(400, "Invalid request."); }
    if (b.website) return json({ ok: true, ref: "MEA-J" }); // hidden field: bots fill it in
    const a = {
      name: str(b.name, 120), email: normEmail(b.email).slice(0, 200), phone: str(b.phone, 40), location: str(b.location, 120),
      subjects: list(b.subjects, 20), otherSubjects: str(b.otherSubjects, 300), levels: list(b.levels, 20),
      experience: str(b.experience, 4000), qualifications: str(b.qualifications, 2000), availability: str(b.availability, 1000),
      rightToWork: str(b.rightToWork, 40), dbs: str(b.dbs, 60), heard: str(b.heard, 200),
    };
    const e = {};
    if (a.name.length < 2) e.name = "Enter your full name.";
    if (!EMAIL.test(a.email)) e.email = "Enter a valid email address.";
    if (!a.subjects.length && !a.otherSubjects) e.subjects = "Choose at least one subject.";
    if (!a.levels.length) e.levels = "Choose at least one level.";
    if (a.experience.length < 20) e.experience = "Tell us a little about your teaching experience.";
    if (!b.consent) e.consent = "Please agree so we can store your application.";
    let cv = null;
    if (b.cv && b.cv.data) {
      const ext = CV_TYPES[b.cv.type];
      const buf = Buffer.from(String(b.cv.data).replace(/^data:[^,]*,/, ""), "base64");
      if (!ext) e.cv = "Upload your CV as a PDF or Word document.";
      else if (buf.length > MAX_CV) e.cv = "Your CV must be 3 MB or smaller.";
      else cv = { buf, name: str(b.cv.name, 120).replace(/[^\w .()-]/g, "_") || `cv.${ext}`, type: b.cv.type, size: buf.length };
    }
    const first = Object.keys(e)[0];
    if (first) return err(400, e[first], { field: first, errors: e });
    const id = crypto.randomUUID(), ref = "MEA-J" + Date.now().toString(36).toUpperCase().slice(-6);
    const rec = { id, ref, ...a, status: "New", notes: "", createdAt: Date.now(), cv: cv ? { name: cv.name, type: cv.type, size: cv.size } : null };
    if (cv) await store().setBinary(`cv:${id}`, cv.buf, { name: cv.name, type: cv.type });
    await store().setJSON(`a:${id}`, rec);
    const site = await siteUrl(new URL(req.url).origin);
    await emailAdmins("teachers", { subject: `New teacher application: ${a.name}`, heading: "New teacher application", paragraphs: [`${a.name} has applied to teach ${[...a.subjects, a.otherSubjects].filter(Boolean).join(", ")} (${a.levels.join(", ")}).`, `Reference: ${ref}`], button: { label: "Open applications", link: `${site}/#/admin/applications` } });
    return json({ ok: true, ref });
  }

  const payload = readToken(req);
  if (!payload || payload.role !== "admin") return err(401, "Admin sign-in required.");
  if (!(await adminCan(payload, "teachers"))) return err(403, "Your account doesn't have access to this area.");
  const url = new URL(req.url);

  if (req.method === "GET") {
    const cvId = url.searchParams.get("cv");
    if (cvId) {
      const rec = await store().get(`a:${cvId}`, { type: "json" }).catch(() => null);
      const file = rec && rec.cv ? await store().getBinary(`cv:${cvId}`) : null;
      if (!file) return err(404, "That CV wasn't found.");
      return new Response(file.data, { headers: { "content-type": rec.cv.type, "content-disposition": `attachment; filename="${rec.cv.name.replace(/"/g, "")}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
    }
    const all = (await listJSON(store(), "a:")).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
    return json({ applications: all, statuses: APP_STATUSES });
  }
  let b; try { b = await req.json(); } catch { return err(400, "Invalid request."); }
  const rec = b.id ? await store().get(`a:${b.id}`, { type: "json" }).catch(() => null) : null;
  if (!rec) return err(404, "That application wasn't found.");
  if (req.method === "PATCH") {
    const patch = {};
    if (b.status !== undefined) { if (!APP_STATUSES.includes(b.status)) return err(400, "Unknown status."); patch.status = b.status; }
    if (b.notes !== undefined) patch.notes = str(b.notes, 4000);
    if (!Object.keys(patch).length) return err(400, "Nothing to change.");
    const updated = { ...rec, ...patch, updatedAt: Date.now() };
    await store().setJSON(`a:${rec.id}`, updated);
    if (patch.status) await logAction(payload, "Changed a job application's status", `${rec.name}: ${patch.status}`);
    return json({ application: updated });
  }
  if (req.method === "DELETE") {
    await store().delete(`a:${rec.id}`);
    if (rec.cv) { await store().delete(`cv:${rec.id}`); await store().delete(`cv:${rec.id}:meta`).catch(() => {}); }
    await logAction(payload, "Deleted a job application", rec.name + (b.reason ? ": " + str(b.reason, 500) : ""));
    return json({ ok: true });
  }
  return err(405, "Method not allowed.");
};

export const config = { path: "/api/applications" };
