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
  holidays: [],                           // [{ from, to, name }] — no lessons, billing or pay on these dates
  autoInvoices: false,                    // create each family's monthly invoice automatically on the billing day
  releaseUnpaidDays: 0,                   // free up a held place if its first invoice is this many days overdue (0 = never)
  teachersSeePay: false,                  // teachers see their own hours and pay on their dashboard
  wagesFrom: "timetable",                 // "timetable" (every finished lesson) or "attendance" (lessons with attendance taken)
  referralDiscount: 5, referralDiscountLabel: "Refer a friend",   // one-off % off a family's next invoice, added by admin
  groupDiscount: 50, groupDiscountLabel: "Group of 6",             // likewise, for a family who brings a group of 6
  groupDiscountInfo: "For a family who brings a group of 6 students to MEA.",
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
    holidays: Array.isArray(body.holidays) ? body.holidays.filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.from) && /^\d{4}-\d{2}-\d{2}$/.test(x.to || x.from)).map((x) => ({ from: x.from, to: (x.to || x.from) < x.from ? x.from : (x.to || x.from), name: String(x.name || "Holiday").slice(0, 80) })).slice(0, 60) : cur.holidays || [],
    autoInvoices: body.autoInvoices !== undefined ? !!body.autoInvoices : !!cur.autoInvoices,
    releaseUnpaidDays: body.releaseUnpaidDays !== undefined ? num(Math.round(body.releaseUnpaidDays), 0, 60) ?? 0 : cur.releaseUnpaidDays || 0,
    teachersSeePay: body.teachersSeePay !== undefined ? !!body.teachersSeePay : !!cur.teachersSeePay,
    wagesFrom: body.wagesFrom !== undefined ? (body.wagesFrom === "attendance" ? "attendance" : "timetable") : cur.wagesFrom || "timetable",
    referralDiscount: body.referralDiscount !== undefined ? num(body.referralDiscount, 0, 100) ?? cur.referralDiscount : cur.referralDiscount,
    referralDiscountLabel: body.referralDiscountLabel !== undefined ? String(body.referralDiscountLabel).trim().slice(0, 40) || "Refer a friend" : cur.referralDiscountLabel,
    groupDiscount: body.groupDiscount !== undefined ? num(body.groupDiscount, 0, 100) ?? cur.groupDiscount : cur.groupDiscount,
    groupDiscountLabel: body.groupDiscountLabel !== undefined ? String(body.groupDiscountLabel).trim().slice(0, 40) || "Group of 6" : cur.groupDiscountLabel,
    groupDiscountInfo: body.groupDiscountInfo !== undefined ? String(body.groupDiscountInfo).trim().slice(0, 300) : cur.groupDiscountInfo,
    updatedAt: Date.now(),
  };
  await store().setJSON(KEY, next);
  return next;
}

/** Which admin permission each settings field needs (for moderator accounts). */
export const SETTING_PERMS = {
  levelPrices: "courses", multiCourseLessons: "setup", multiCourseDiscount: "setup", siblingDiscount: "setup",
  o2oSlots: "classes", lessonLength: "classes", minStudents: "classes", billingMonthStart: "invoices", wageMonthStart: "wages",
  holidays: "classes", autoInvoices: "invoices", releaseUnpaidDays: "invoices", teachersSeePay: "wages", wagesFrom: "wages",
  referralDiscount: "setup", referralDiscountLabel: "setup", groupDiscount: "setup", groupDiscountLabel: "setup", groupDiscountInfo: "setup",
};
