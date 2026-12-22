import { getPricing } from "./pricing-settings.mjs";
/** What a signed-in teacher's browser gets about themselves. Their hourly pay is only
    included when admin has switched on "Teachers can see their own pay". */
export async function teacherView(t) {
  const prices = await getPricing();
  return { role: "teacher", id: t.id, name: t.name, email: t.email, subjects: t.subjects, levels: t.levels, qual: t.qual, bio: t.bio, publish: t.publish, availability: t.availability || [], pwDefault: !!t.pwDefault, code: t.code || "", ...(prices.teachersSeePay ? { hourlyRate: Number(t.hourlyRate) || 0 } : {}) };
}
