'use strict';
/* =====================================================================
   MEA – selectors & business logic (single source of truth for classes:
   public timetable, course finder and family timetable all read from here)
   ===================================================================== */
const subj = id => SUBJECTS.find(s => s.id === id);
function levelInfo(id) { for (const s of Object.values(SYS)) { const l = s.levels.find(x => x.id === id); if (l) return { ...l, sys: s.id }; } return null; }
const isOff = (kind, id) => S.off[kind].includes(id);
const activeLevels = sys => SYS[sys].levels.filter(l => !isOff('levels', l.id));
const activeSubjects = () => SUBJECTS.filter(s => !isOff('subjects', s.id));
const courseById = id => S.courses.find(c => c.id === id);
const courseBySlug = s => S.courses.find(c => c.slug === s);
const classById = id => S.classes.find(c => c.id === id);
const childById = id => S.children.find(c => c.id === id);
const userById = id => S.users.find(u => u.id === id);
const clsCourse = cl => courseById(cl.courseId);
/* Every class has a teacher object to show, even when none is assigned yet (or the
   assigned account was removed), so pages never break on a missing teacher. */
const NO_TEACHER = { id: '', name: 'Teacher to be confirmed', publish: false, qual: '', subjects: '', levels: '', missing: true };
const teacherOf = cl => (cl && cl.teacherId && userById(cl.teacherId)) || NO_TEACHER;
const teacherLine = cl => h`<div class="small tline">${ic('graduation-cap')}<span>${teacherName(cl)}</span></div>`;
const teacherName = cl => teacherOf(cl).missing ? 'Teacher to be confirmed' : teacherOf(cl).name;
const levelName = id => (levelInfo(id) || {}).name || id;
const grpOf = subjectId => (subj(subjectId) || { grp: 'blue' }).grp;
const childrenOf = pid => S.children.filter(c => c.parentId === pid);
const enrolsOf = (cid, statuses) => S.enrolments.filter(e => e.childId === cid && (!statuses || statuses.includes(e.status)));
const OCCUPY = ['Active', 'Pending Confirmation', 'Awaiting Payment'];
const filledCount = cl => S.enrolments.filter(e => e.classId === cl.id && OCCUPY.includes(e.status)).length;
const seatsLeft = cl => Math.max(0, cl.capacity - filledCount(cl));
/* Fees are priced per lesson. A family pays for a term or a month at a time:
   we work out exactly how many lessons fall in that period from the class's
   real weekly schedule (not a flat assumption), then charge lessons × the
   per-lesson fee. "Month" means the rest of the current calendar month (from
   today's actual date through its last day) — not a fixed 4-week window —
   so a family joining late in the month is correctly charged for fewer
   lessons than one joining at the start of it. */
/* Prices are set once per level (Admin → Courses → Lesson prices), separately for group
   and one-to-one lessons. Until admin saves a price for a level, group falls back to the
   course's own fee and one-to-one to double that, so nothing ever shows as £0 by accident. */
function levelPrice(levelId, type) {
  const lp = (SITE.levelPrices || {})[levelId];
  if (lp && lp[type] != null) return +lp[type];
  const c = S.courses.find(x => x.level === levelId), g = c ? +c.fee || 0 : 0;
  return type === 'one2one' ? Math.round(g * 2) : g;
}
const classFee = cl => cl.feeOverride != null && cl.feeOverride !== '' ? +cl.feeOverride : levelPrice(clsCourse(cl).level, 'group');
/* One-to-one availability: admin chooses which weekly slots families can tick (any day,
   any hour — Admin → Classes → One-to-one times). A slot key is "<day of week>-<start
   hour>", e.g. "1-17" = Monday from 5pm; each lesson lasts SITE.lessonLength.o2o minutes. */
const O2O_DAYS_ALL = [1, 2, 3, 4, 5, 6, 0], O2O_HOURS_ALL = Array.from({ length: 24 }, (_, i) => i);
const o2oOffered = () => new Set(SITE.o2oSlots || []);
const O2O_DAYS_OFFERED = () => O2O_DAYS_ALL.filter(d => (SITE.o2oSlots || []).some(k => k.startsWith(d + '-')));
const O2O_HOURS_OFFERED = () => O2O_HOURS_ALL.filter(h => (SITE.o2oSlots || []).some(k => k.endsWith('-' + h)));
const hhmm = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const o2oLen = () => +((SITE.lessonLength || {}).o2o) || 60;
const o2oHourLabel = h => fmtRange(hhmm(h * 60), hhmm(h * 60 + o2oLen()));
function o2oSummary(slots) {
  return O2O_DAYS_ALL.map(d => {
    const hrs = O2O_HOURS_ALL.filter(h => (slots || []).includes(d + '-' + h)); if (!hrs.length) return '';
    return DS[d] + ' ' + hrs.map(h => fmtTime(hhmm(h * 60))).join(', ');
  }).filter(Boolean).join(' · ');
}
/* A one-to-one lesson is a private class made by "Arrange lesson" (kind "o2o"), or an
   older one recognised by its hidden "One-to-one …" course. */
const isO2OClass = cl => cl.kind === 'o2o' || (() => { const co = clsCourse(cl); return !!(co && !co.active && /^One-to-one/.test(co.title || '')); })();
const classMinutes = cl => (cl.days || []).reduce((a, x) => a + Math.max(0, toMin(x.end) - toMin(x.start)), 0) / Math.max(1, (cl.days || []).length);
const activeCount = cl => S.enrolments.filter(e => e.classId === cl.id && e.status === 'Active').length;
/* A group class is only shown to its teacher once at least SITE.minStudents students
   are enrolled (one-to-one lessons always show). */
const teacherCanSee = cl => isO2OClass(cl) || activeCount(cl) >= (+SITE.minStudents || 1);
/* First lesson free: a child's first lesson with each teacher costs nothing. Mirrors the
   server rule (netlify/functions/_lib/freelesson.mjs) so families see it before enrolling. */
const teacherKey = cl => !teacherOf(cl).missing ? 't:' + cl.teacherId : 'c:' + cl.id;   // no teacher yet: the class counts as "the teacher"
const freeLessonLikely = (childId, cl) => !!cl && !!childId && !S.enrolments.some(e => e.childId === childId && (e.classId !== cl.id || e.freeOnly || e.freeLessonApplied) && ['Active', 'Completed', 'Awaiting Payment'].includes(e.status) && classById(e.classId) && teacherKey(classById(e.classId)) === teacherKey(cl));
/* A billing total with the free first lesson taken off: { ...t, free, rest, restTotal }. */
const withFreeLesson = (t, free) => free && t.lessons >= 1 ? { ...t, free: true, rest: t.lessons - 1, restTotal: Math.round(t.feePerLesson * (t.lessons - 1) * 100) / 100 } : { ...t, free: false, rest: t.lessons, restTotal: t.total };
const lessonsInTerm = cl => { const from = todayISO() > S.term.start ? todayISO() : S.term.start; return classSessions(cl, from, S.term.end).length; };
/* Paying monthly near the end of a month: with fewer than 2 lessons left this billing month,
   the monthly payment covers the rest of this month and all of next month (never 0 lessons).
   Mirrors monthWindow() in netlify/functions/_lib/pricing.mjs. */
const MONTH_MIN_LESSONS = 2;
function monthWindow(cl, fromISO) {
  const from = fromISO || todayISO(), pm = periodMonth(from, SITE.billingMonthStart), n = classSessions(cl, from, pm.end).length;
  if (n >= MONTH_MIN_LESSONS) return { lessons: n, extended: false };
  const next = periodMonth(isoAdd(pm.end, 1), SITE.billingMonthStart);
  return { lessons: classSessions(cl, from, next.end).length, extended: true, thisLabel: periodLabel(pm, SITE.billingMonthStart), nextLabel: periodLabel(next, SITE.billingMonthStart) };
}
const lessonsInMonth = (cl, fromISO) => monthWindow(cl, fromISO).lessons;
function periodLessons(cl, period) { return period === 'term' ? lessonsInTerm(cl) : period === 'free' ? 1 : lessonsInMonth(cl); }
function periodTotal(cl, period) {
  const feePerLesson = classFee(cl), lessons = periodLessons(cl, period), mw = period === 'month' ? monthWindow(cl) : null;
  return { feePerLesson, lessons, total: Math.round(feePerLesson * lessons * 100) / 100, extended: !!(mw && mw.extended), coverNote: mw && mw.extended ? `Only ${mw.lessons ? 'a few' : 'no'} lessons left in ${mw.thisLabel}, so this covers the rest of it and ${mw.nextLabel}.` : '' };
}
/* "Custom" billing: either an exact number of lessons (counted forward from
   today across this class's real weekly schedule, so it always lands on a
   real session date) or an end date picked on a calendar (counted back the
   other way — how many real sessions fall between today and that date). */
function customEndDateForLessons(cl, n) {
  const from = todayISO() > cl.startDate ? todayISO() : cl.startDate;
  let count = 0;
  for (let d = from; d <= cl.endDate; d = isoAdd(d, 1)) { if (cl.days.some(x => x.d === dowOf(d))) { count++; if (count >= n) return d; } }
  return cl.endDate;
}
function customLessons(cl, custom) {
  if (custom.until) return classSessions(cl, todayISO(), custom.until).length;
  return Math.max(1, Math.round(+custom.lessons) || 1);
}
function customPeriodTotal(cl, custom) {
  const feePerLesson = classFee(cl), lessons = customLessons(cl, custom);
  return { feePerLesson, lessons, total: Math.round(feePerLesson * lessons * 100) / 100 };
}
/* Multi-course discount: set by admin (Settings → Discounts) as a
   lesson-count threshold + a %. totalLessons is the sum of lessons across every
   course a parent is selecting together (see the enrolment "basket" screen). */
function multiCourseDiscountPct(totalLessons) { return SITE.multiCourseLessons > 0 && totalLessons >= SITE.multiCourseLessons ? SITE.multiCourseDiscount : 0; }
const weekOf = iso => Math.floor(daysBetween(S.term.start, iso) / 7) + 1;
function levelOfStage(sys, stage) { const l = SYS[sys].levels.find(x => x.years.includes(stage)); return l ? l.id : null; }
const stageMismatch = (child, course) => child.sys !== course.sys || levelOfStage(child.sys, child.stage) !== course.level;

function avail(cl) {
  if (!cl.enrolOpen || cl.status !== 'Running') return { k: 'closed', label: 'Enrolment closed', cls: 'chip-grey', icon: 'lock' };
  const l = seatsLeft(cl);
  if (l === 0) return { k: 'full', label: 'Full – join waitlist', cls: 'chip-pink', icon: 'clock' };
  if (l <= 2) return { k: 'limited', label: 'Limited places', cls: 'chip-yellow', icon: 'alert-triangle' };
  return { k: 'open', label: 'Places available', cls: 'chip-green', icon: 'check-circle' };
}
/* No lesson on a cancelled date or a holiday (admin sets both); for one child, also none
   while their place is paused or after their leaving date. Same rule as billing and pay. */
const isHoliday = d => (SITE.holidays || []).some(x => d >= x.from && d <= (x.to || x.from));
const lessonCancelled = (cl, d) => (cl.cancelled || []).some(c => c.date === d);
const enrolSkips = (e, d) => !!e && ((e.leaveOn && d > e.leaveOn) || (e.pause && d >= e.pause.from && d <= e.pause.until));
function classSessions(cl, from, to, opts = {}) {
  const out = [];
  for (let d = from; d <= to; d = isoAdd(d, 1)) {
    if (d < cl.startDate || d > cl.endDate) continue;
    if (!opts.withCancelled && (lessonCancelled(cl, d) || isHoliday(d))) continue;
    const dw = dowOf(d);
    cl.days.forEach(x => { if (x.d === dw) out.push({ id: `${cl.id}@${d}@${x.start}`, classId: cl.id, date: d, start: x.start, end: x.end }); });
  }
  return out;
}
function sessionById(id) {
  const [classId, date, start] = id.split('@'), cl = classById(classId); if (!cl) return null;
  const x = cl.days.find(d => d.start === start); return x ? { id, classId, date, start, end: x.end } : null;
}
function upcomingSessions(cl, n = 1) {
  const now = ukNow(), out = [];
  classSessions(cl, now.date, isoAdd(now.date, 28)).forEach(s => { if (s.date > now.date || toMin(s.end) > now.min) out.push(s); });
  return out.slice(0, n);
}
const nextSession = cl => upcomingSessions(cl, 1)[0] || null;
function schedText(cl) {
  const groups = [];
  [...cl.days].sort((a, b) => ((a.d + 6) % 7) - ((b.d + 6) % 7)).forEach(x => {
    const g = groups.find(g => g.s === x.start && g.e === x.end); if (g) g.d.push(x.d); else groups.push({ s: x.start, e: x.end, d: [x.d] });
  });
  return { days: groups.map(g => g.d.map(d => DAYS[d] + 's').join(' & ')).join('; '), time: groups.map(g => fmtRange(g.s, g.e)).join('; '), short: groups.map(g => g.d.map(d => DS[d]).join(' & ') + ' ' + fmtRange(g.s, g.e)).join('; ') };
}
/* The success stories bundled with the site are samples, so they're hidden unless admin
   switches them on (Admin → Content). Testimonials are only the real ones admin adds. */
const shownStories = () => S.storiesShown ? (S.stories || []).filter(x => x.pub) : [];
const shownTestimonials = () => (S.testimonials || []).filter(x => x.pub);
const startsLater = cl => cl.startDate > todayISO();
/* "Starts 3 Dec", or the term name — or, for classes made without a term name (e.g.
   one-to-one lessons), when they run until. Never blank. */
const classWhen = cl => startsLater(cl) ? 'Starts ' + fmtDate(cl.startDate) : (cl.term || (cl.endDate ? 'Runs until ' + fmtDate(cl.endDate, 'dmy') : 'Running now'));

/* class search used by public Course Finder, Timetables & the parent portal.
   The free-text search matches every word in the query independently and in
   any order (so "math" finds all Mathematics classes, and "KS3 English"
   finds every KS3 English year, regardless of word order), rather than
   requiring the whole phrase to appear verbatim. */
function findClasses(f = {}) {
  const words = (f.q || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  return S.classes.filter(cl => {
    const co = clsCourse(cl); if (!co.active) return false;
    if (isOff('levels', co.level) || isOff('subjects', co.subject)) return false;
    if (f.sys && co.sys !== f.sys) return false;
    if (f.level && co.level !== f.level) return false;
    if (f.year) { const l = levelOfStage(co.sys, f.year); if (l !== co.level) return false; }
    if (f.subject && co.subject !== f.subject) return false;
    if (f.board && co.board !== f.board) return false;
    if (f.day !== undefined && f.day !== '' && !cl.days.some(d => d.d === +f.day)) return false;
    if (f.trial && !co.trial) return false;
    if (words.length) {
      const lv = levelInfo(co.level);
      const hay = (co.title + ' ' + subj(co.subject).name + ' ' + levelName(co.level) + ' ' + co.board + ' ' + lv.years.join(' ')).toLowerCase();
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  }).sort((a, b) => SYS[clsCourse(a).sys].levels.findIndex(l => l.id === clsCourse(a).level) - SYS[clsCourse(b).sys].levels.findIndex(l => l.id === clsCourse(b).level) || clsCourse(a).title.localeCompare(clsCourse(b).title));
}
const subjectsAt = (sys, level) => { const ids = new Set(findClasses({ sys, level }).map(c => clsCourse(c).subject)); return SUBJECTS.filter(s => ids.has(s.id)); };
const stagesForSubject = (sys, subject) => { const ids = new Set(findClasses({ sys, subject }).map(c => clsCourse(c).level)); return SYS[sys].levels.filter(l => ids.has(l.id)); };

/* Course Finder results: splits a class whose level spans several years
   (e.g. "KS3 Maths" covering Year 7–9) into one row per individual year, so
   results never group years together — the underlying class, teacher and
   schedule are shared, only the display row is per-year. When a specific
   year is already chosen (via the year carousel or the Year/level filter),
   this naturally yields just that one row. */
function courseFinderRows(f = {}) {
  return findClasses(f).flatMap(cl => {
    const lv = levelInfo(clsCourse(cl).level);
    if (f.year) return [{ cl, year: f.year, levelLabel: lv.name }];
    return lv.years.map(y => ({ cl, year: y, levelLabel: lv.name }));
  });
}

/* homework state for a child */
function subFor(hwId, childId) { return S.submissions.find(s => s.hwId === hwId && s.childId === childId); }
function hwStatus(hw, childId) {
  const s = subFor(hw.id, childId); if (s) return s.score != null ? 'Marked' : 'Submitted';
  const n = daysBetween(todayISO(), hw.due); return n < 0 ? 'Overdue' : n <= 2 ? 'Due soon' : 'To do';
}
/* notifications / messages */
const myNotifs = pid => S.notifications.filter(n => n.parentId === pid).sort((a, b) => b.date.localeCompare(a.date));
const unreadNotifs = pid => myNotifs(pid).filter(n => !n.read).length;
const lastAt = t => (t.messages && t.messages.length ? t.messages[t.messages.length - 1].at : '') || '';
const myThreads = u => S.threads.filter(t => u.role === 'parent' ? t.parentId === u.id : t.staffId === u.id || (u.role === 'teacher' && t.parentId === u.id) || (u.role === 'admin' && (t.staffId === 'admin' || (userById(t.staffId) || {}).role === 'admin'))).sort((a, b) => lastAt(b).localeCompare(lastAt(a)));
const unreadThreads = u => myThreads(u).filter(t => t.parentId === u.id ? t.unreadParent : t.unreadStaff).length;
/* With the live backend, notifications are created on the server when things happen (so
   families see them on any device); this local version is only for an offline preview. */
function addNotif(parentId, type, childId, text, route) { if (LIVE_BACKEND) return; S.notifications.push({ id: uid('nt'), parentId, type, childId, text, route, date: todayISO(), read: false }); }
const familyDiscount = pid => SITE.siblingDiscount && childrenOf(pid).filter(c => enrolsOf(c.id, ['Active']).length).length >= 2 ? SITE.siblingDiscount : 0;
function invoiceTotals(inv) { const sub = inv.lines.reduce((a, l) => a + l.amt, 0), disc = inv.discountPct ? Math.round(sub * inv.discountPct) / 100 : 0; return { sub, disc, total: sub - disc }; }
const ENQ_TOPICS = { 'Course & registration': 'Admissions team', 'Fees / payment': 'Accounts team', 'Technical / account access': 'Technical support', 'Timetable / class changes': 'Timetable team', 'General enquiry': 'Support team' };
