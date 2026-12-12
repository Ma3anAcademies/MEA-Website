/**
 * Shared fee math for per-lesson pricing. Mirrors the frontend's logic in
 * public/js/data3.js (lessonsInTerm / lessonsInMonth / periodTotal) exactly,
 * so an invoice generated here always matches what a family was shown when
 * they chose "pay monthly" or "pay termly" at enrolment.
 */
const todayISO = () => new Date().toISOString().slice(0, 10);
const isoAdd = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Last day (as ISO) of the billing month containing iso, when billing months start on
    day `startDay` (1-28). With startDay 1 this is simply the end of the calendar month;
    with e.g. 15 it is the 14th of the following month (or of this month, before the 15th). */
export const endOfPeriodMonthISO = (iso, startDay = 1) => {
  const sd = Math.max(1, Math.min(28, Math.round(Number(startDay)) || 1));
  const d = new Date(iso + "T12:00:00Z");
  const nextStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (d.getUTCDate() >= sd ? 1 : 0), sd, 12));
  nextStart.setUTCDate(nextStart.getUTCDate() - 1);
  return nextStart.toISOString().slice(0, 10);
};

/** Start (ISO) of the billing month containing iso — the key used to make sure a family
    is only ever billed once for a given month. */
export const startOfPeriodMonthISO = (iso, startDay = 1) => {
  const sd = Math.max(1, Math.min(28, Math.round(Number(startDay)) || 1));
  const d = new Date(iso + "T12:00:00Z");
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (d.getUTCDate() >= sd ? 0 : 1), sd, 12)).toISOString().slice(0, 10);
};

/** True when no lesson happens on this date for this class (and, if given, this
    enrolment): a cancelled lesson, a holiday, a paused stretch, or after a family's
    leaving date. Billing, wages and timetables all use the same rule. */
export function lessonSkipped(dateISO, cls, prices, enrolment) {
  if ((cls.cancelled || []).some((c) => c.date === dateISO)) return true;
  if (((prices && prices.holidays) || []).some((h) => dateISO >= h.from && dateISO <= (h.to || h.from))) return true;
  if (enrolment) {
    if (enrolment.leaveOn && dateISO > enrolment.leaveOn) return true;
    if (enrolment.pause && dateISO >= enrolment.pause.from && dateISO <= enrolment.pause.until) return true;
  }
  return false;
}

/** Counts how many of a class's weekly lessons fall within [fromISO, toISO], clamped to
    the class's own start/end dates, leaving out skipped dates (see lessonSkipped). */
export function countSessions(cls, fromISO, toISO, prices, enrolment) {
  const from = fromISO > cls.startDate ? fromISO : cls.startDate;
  const to = toISO < cls.endDate ? toISO : cls.endDate;
  if (from > to) return 0;
  const dows = new Set((cls.days || []).map((d) => d.d));
  let count = 0;
  for (let d = from; d <= to; d = isoAdd(d, 1)) {
    const dow = new Date(d + "T12:00:00Z").getUTCDay();
    if (dows.has(dow) && !lessonSkipped(d, cls, prices, enrolment)) count++;
  }
  return count;
}

/* Paying monthly near the end of a month: if fewer than MONTH_MIN_LESSONS lessons are left
   in the current billing month, the monthly payment covers the rest of this month AND the
   whole of next month, so it's never 0 (or just 1) lesson. Both months are then marked as
   billed, so next month's invoice run doesn't charge for them again. */
export const MONTH_MIN_LESSONS = 2;
export function monthWindow(cls, fromISO, prices, enrolment) {
  const sd = prices && prices.billingMonthStart, end = endOfPeriodMonthISO(fromISO, sd);
  const n = countSessions(cls, fromISO, end, prices, enrolment);
  if (n >= MONTH_MIN_LESSONS) return { to: end, lessons: n, months: [startOfPeriodMonthISO(fromISO, sd)], extended: false };
  const nextEnd = endOfPeriodMonthISO(isoAdd(end, 1), sd);
  return { to: nextEnd, lessons: countSessions(cls, fromISO, nextEnd, prices, enrolment), months: [startOfPeriodMonthISO(fromISO, sd), startOfPeriodMonthISO(isoAdd(end, 1), sd)], extended: true };
}

/** Lessons in the chosen billing period, counted from today (or the class's own start
    date if later). "Month" is the rest of the current billing month (admin sets which
    day it starts), plus next month when this one has fewer than 2 lessons left; "term" runs to the class's end date; "custom" is a fixed block picked
    at enrolment (an exact lesson count, or every lesson until a chosen date). Cancelled
    lessons, holidays and paused weeks aren't counted. `custom` is the enrolment. */
export function lessonsForPeriod(cls, period, termEnd, custom, prices) {
  const today = todayISO();
  if (period === "custom") {
    if (custom && custom.customUntil) return countSessions(cls, today, custom.customUntil, prices, custom);
    const n = Math.round(Number(custom && custom.customLessons)) || 1;
    return Math.max(1, Math.min(60, n));
  }
  if (period === "term") return countSessions(cls, today, termEnd || cls.endDate, prices, custom);
  return monthWindow(cls, today, prices, custom).lessons;
}

/** The per-lesson fee for a group class: the class's own override if admin set one,
    otherwise the admin-set group price for the course's level, otherwise the
    course's legacy fee. `prices` is the settings doc from getPricing(). */
export function classFeePerLesson(cls, course, prices) {
  if (cls.feeOverride != null && cls.feeOverride !== "") return Number(cls.feeOverride);
  const lp = prices && prices.levelPrices && prices.levelPrices[course.level];
  if (lp && lp.group != null) return Number(lp.group);
  return Number(course.fee || 0);
}

/** Full total for a class + billing period: { feePerLesson, lessons, total }.
    `custom` carries { customLessons, customUntil } for period === "custom". */
export function periodTotal(cls, course, period, termEnd, custom, prices) {
  const feePerLesson = classFeePerLesson(cls, course, prices);
  const lessons = lessonsForPeriod(cls, period, termEnd, custom, prices);
  return { feePerLesson, lessons, total: Math.round(feePerLesson * lessons * 100) / 100 };
}

/** For a place booked for a set number of lessons (or until a date): the date of its last
    booked lesson, counted from the day it started. null for monthly/termly places, which
    carry on until stopped. Used to end the place automatically once that lesson is over. */
export function bookedEndDate(e, cls, prices) {
  if (!e || !cls || e.billingPeriod !== "custom") return null;
  if (e.customUntil) return e.customUntil < (cls.endDate || e.customUntil) ? e.customUntil : cls.endDate;
  const n = Math.max(1, Math.round(Number(e.customLessons)) || 1);
  const start = e.activeFrom || (e.created ? new Date(Number(e.created)).toISOString().slice(0, 10) : null);
  if (!start) return null;
  let from = start > (cls.startDate || "") ? start : cls.startDate, count = 0;
  const dows = new Set((cls.days || []).map((d) => d.d));
  for (let d = from, i = 0; i < 800 && (!cls.endDate || d <= cls.endDate); d = isoAdd(d, 1), i++) {
    if (dows.has(new Date(d + "T12:00:00Z").getUTCDay()) && !lessonSkipped(d, cls, prices, e) && ++count >= n) return d;
  }
  return cls.endDate || null;
}
