import { getNamedStore } from "./store.mjs";

const store = () => getNamedStore("settings");
const KEY = "pricing";

/* One-to-one availability: which weekly slots families may tick. A slot key is
   "<day of week>-<start hour>" (0 = Sunday ... 6 = Saturday, hour 0-23), e.g.
   "1-17" = Monday from 5pm. Until admin changes it, the original grid applies:
   every day except Saturday, 5pm to 10pm. */
export const DEFAULT_O2O_SLOTS = [0, 1, 2, 3, 4, 5].flatMap((d) => [17, 18, 19, 20, 21].map((h) => `${d}-${h}`));
const DEFAULTS = {
  levelPrices: {}, multiCourseLessons: null, multiCourseDiscount: null, siblingDiscount: null,
  o2oSlots: DEFAULT_O2O_SLOTS,
  lessonLength: { group: 60, o2o: 60 },   // minutes, used for new classes and "apply to all"
  minStudents: 2,                         // a group class is hidden from its teacher until this many have enrolled
  billingMonthStart: 1,                   // day of the month a family's billing month starts
  wageMonthStart: 1,                      // day of the month a teacher's pay month starts
};

/** Server-side settings shared by every visitor: lesson prices and discounts, plus
    the one-to-one slots, lesson lengths, the minimum class size before a teacher
    sees a class, and the day each billing / wage month starts. levelPrices is keyed
    by level id (ks1, gcse, alevel, n5 ...) -> { group, one2one } in GBP per lesson. */
export async function getPricing() {
  const rec = await store().get(KEY, { type: "json" }).catch(() => null);
  const out = { ...DEFAULTS, ...(rec || {}) };
  out.lessonLength = { ...DEFAULTS.lessonLength, ...((rec && rec.lessonLength) || {}) };
  if (!Array.isArray(out.o2oSlots)) out.o2oSlots = DEFAULT_O2O_SLOTS;
  return out;
}

const num = (v, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : null; };
export function cleanSlotList(slots) {
  const seen = new Set();
  for (const s of Array.isArray(slots) ? slots : []) {
    const [d, h] = String(s).split("-").map(Number);
    if (!Number.isInteger(d) || !Number.isInteger(h) || d < 0 || d > 6 || h < 0 || h > 23) continue;
    seen.add(`${d}-${h}`);
  }
  return [...seen];
}

export async function savePricing(body) {
  const cur = await getPricing();
  const levelPrices = { ...cur.levelPrices };
  for (const [lv, p] of Object.entries(body.levelPrices || {})) {
    if (!/^[a-z0-9]{1,20}$/.test(lv) || !p) continue;
    const group = num(p.group, 0, 1000), one2one = num(p.one2one, 0, 1000);
    levelPrices[lv] = { group: group ?? levelPrices[lv]?.group ?? 0, one2one: one2one ?? levelPrices[lv]?.one2one ?? 0 };
  }
  const len = body.lessonLength || {};
  const next = {
    levelPrices,
    multiCourseLessons: body.multiCourseLessons !== undefined ? num(body.multiCourseLessons, 0, 500) : cur.multiCourseLessons,
    multiCourseDiscount: body.multiCourseDiscount !== undefined ? num(body.multiCourseDiscount, 0, 100) : cur.multiCourseDiscount,
    siblingDiscount: body.siblingDiscount !== undefined ? num(body.siblingDiscount, 0, 100) : cur.siblingDiscount,
    o2oSlots: body.o2oSlots !== undefined ? cleanSlotList(body.o2oSlots) : cur.o2oSlots,
    lessonLength: {
      group: len.group !== undefined ? num(len.group, 15, 240) ?? cur.lessonLength.group : cur.lessonLength.group,
      o2o: len.o2o !== undefined ? num(len.o2o, 15, 240) ?? cur.lessonLength.o2o : cur.lessonLength.o2o,
    },
    minStudents: body.minStudents !== undefined ? num(Math.round(body.minStudents), 1, 30) ?? cur.minStudents : cur.minStudents,
    billingMonthStart: body.billingMonthStart !== undefined ? num(Math.round(body.billingMonthStart), 1, 28) ?? cur.billingMonthStart : cur.billingMonthStart,
    wageMonthStart: body.wageMonthStart !== undefined ? num(Math.round(body.wageMonthStart), 1, 28) ?? cur.wageMonthStart : cur.wageMonthStart,
    updatedAt: Date.now(),
  };
  await store().setJSON(KEY, next);
  return next;
}

/** Which admin permission each settings field needs (for moderator accounts). */
export const SETTING_PERMS = {
  levelPrices: "courses", multiCourseLessons: "setup", multiCourseDiscount: "setup", siblingDiscount: "setup",
  o2oSlots: "classes", lessonLength: "classes", minStudents: "classes", billingMonthStart: "invoices", wageMonthStart: "wages",
};
