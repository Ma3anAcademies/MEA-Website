/* Website content edited in the admin portal and shown to every visitor: contact
   details, the homepage notice, which levels/subjects are offered, FAQs, testimonials,
   and the policy pages. (Before, these were only saved in the admin's own browser.) */
import { getNamedStore } from "./store.mjs";

const store = () => getNamedStore("settings");
const KEY = "site";
const str = (v, n = 500) => String(v ?? "").trim().slice(0, n);
const safeUrl = (v) => (/^https:\/\//i.test(String(v || "").trim()) ? str(v, 300) : "");
export const LEGAL_KEYS = ["privacy", "terms", "cookies", "safeguarding"];
export const SITE_PERMS = { details: "setup", notice: "announcements", off: "courses", faqs: "content", testimonials: "content", storiesShown: "content", legal: "content" };

export async function getSite() {
  const rec = await store().get(KEY, { type: "json" }).catch(() => null);
  return rec || {};
}

export async function saveSite(patch) {
  const cur = await getSite(), next = { ...cur };
  if (patch.details) {
    const d = patch.details, social = {};
    for (const k of ["facebook", "instagram", "youtube", "linkedin", "tiktok"]) { const u = safeUrl(d.social && d.social[k]); if (u) social[k] = u; }
    next.details = { name: str(d.name, 120), tagline: str(d.tagline, 200), phone: str(d.phone, 40), phoneHref: str(d.phoneHref, 40).replace(/[^\d+]/g, ""), email: str(d.email, 120), whatsapp: str(d.whatsapp, 20).replace(/\D/g, ""), hours: str(d.hours, 120), social };
  }
  if (patch.notice !== undefined) next.notice = str(patch.notice, 300);
  if (patch.off) next.off = { levels: (patch.off.levels || []).map((x) => str(x, 20)).slice(0, 50), subjects: (patch.off.subjects || []).map((x) => str(x, 30)).slice(0, 50) };
  if (Array.isArray(patch.faqs)) next.faqs = patch.faqs.slice(0, 200).map((f, i) => ({ id: str(f.id || "f" + i, 40), cat: str(f.cat, 60), q: str(f.q, 300), a: str(f.a, 3000) })).filter((f) => f.q && f.a);
  if (Array.isArray(patch.testimonials)) next.testimonials = patch.testimonials.slice(0, 50).map((t, i) => ({ id: str(t.id || "t" + i, 40), q: str(t.q, 600), by: str(t.by, 80), role: str(t.role, 80), place: str(t.place, 80), pub: !!t.pub })).filter((t) => t.q && t.by);
  if (patch.storiesShown !== undefined) next.storiesShown = !!patch.storiesShown;
  if (patch.legal) {
    next.legal = { ...(cur.legal || {}) };
    for (const k of LEGAL_KEYS) if (patch.legal[k]) next.legal[k] = { paras: (patch.legal[k].paras || []).map((p) => str(p, 3000)).filter(Boolean).slice(0, 60), final: !!patch.legal[k].final, updated: Date.now() };
  }
  next.updatedAt = Date.now();
  await store().setJSON(KEY, next);
  return next;
}
