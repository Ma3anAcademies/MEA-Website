'use strict';
/* =====================================================================
   MEA – starting state (course catalogue fallback; no sample accounts).
   ===================================================================== */
const SEED_V = 7;
function termInfo(T) {
  const start = isoAdd(mondayOf(T), -14);
  const mid = +isoAdd(start, 28).slice(5, 7);
  const season = mid >= 9 ? 'Autumn' : mid >= 5 ? 'Summer' : mid >= 1 && mid <= 4 ? 'Spring' : 'Autumn';
  return { name: `${season} Term ${isoAdd(start, 28).slice(0, 4)}`, start, end: isoAdd(start, 15 * 7 - 3), season };
}
const CS_NAMES = { gcse: 1, alevel: 1, n5: 1, higher: 1, adv: 1 };
function subjectLabel(sub, lv) { return sub === 'computing' && CS_NAMES[lv] ? 'Computer Science' : subj(sub).name; }
function topicsFor(sub, lv) {
  const b = LEVEL_BUCKET[lv], t = TOPICS[sub] || {};
  const pick = t[b] || t.l || t.e || t.s || t.p || 'Core concepts|Key skills|Practice & application|Review & feedback|Assessment preparation|Extension';
  return pick.split('|');
}
const AUD_YEARS = l => { const y = l.years; return y.length === 1 ? y[0] : `${y[0]}–${y[y.length - 1].replace(/^Year /, '')}`; };
function courseFromRow(r) {
  const lv = levelInfo(r.lv), sn = subjectLabel(r.sub, r.lv);
  const title = r.title || `${lv.name} ${sn}${r.tier ? ' – ' + r.tier : ''}${r.board ? ' (' + r.board + ')' : ''}`;
  const b = LEVEL_BUCKET[r.lv];
  const desc = {
    p: `Engaging, structured ${sn.toLowerCase()} lessons that build strong foundations, confidence and a love of learning.`,
    l: `Builds core ${sn.toLowerCase()} knowledge and study skills, preparing students for the step up to ${r.sys === 'sco' ? 'National 5' : 'GCSE'}.`,
    e: `Focused ${sn.toLowerCase()} preparation${r.board ? ' for ' + r.board : ''}: clear teaching of the course content, exam technique, past papers and regular feedback.`,
    s: `Expert ${sn.toLowerCase()} tuition for top grades and university admission, with in-depth content, exam practice and personal feedback.`
  }[b];
  return {
    id: 'c_' + r.k, slug: r.k, title, sys: r.sys, level: r.lv, subject: r.sub, board: r.board, tier: r.tier, desc,
    audience: `Students in ${lv.years.length > 1 ? lv.years[0] + ' to ' + lv.years[lv.years.length - 1] : lv.years[0]} (ages ${lv.ages}) following the ${SYS[r.sys].short} curriculum.`,
    topics: topicsFor(r.sub, r.lv), fee: r.fee, trial: !!r.trial, active: true,
    needs: 'A computer or tablet with a camera and microphone, a stable internet connection, pen and paper' + (['maths', 'physics', 'chemistry', 'biology', 'science'].includes(r.sub) && b !== 'p' ? ' and a scientific calculator.' : '.')
  };
}

/* The site's starting state. There are no sample accounts, families, messages or
   invoices: every account and record comes from the live backend. The course and class
   catalogue below is only a fallback for a plain static preview — once the backend is
   connected, the real catalogue replaces it (see syncCatalog in backend.js). */
function buildSeed() {
  const T = todayISO(), term = termInfo(T);
  const S = {
    v: SEED_V, seedDate: T, session: null, term, users: [], children: [], courses: [], classes: [], enrolments: [], resources: [], homework: [], submissions: [],
    attendance: [], assessments: [], announcements: [], notifications: [], threads: [], invoices: [], faqs: [], enquiries: [], o2o: [],
    stories: STORIES.map(x => ({ ...x, pub: true })), testimonials: [], storiesShown: false, legal: {},
    off: { levels: [], subjects: [] }, siteNotice: `${term.season} term classes are open for enrolment. Places are limited in some classes.`, finder: { system: '', year: '', subject: '' },
    /* Editable in Admin → Setup & Integrations → Site Details. Starts as a copy of the SITE
       defaults in core.js so nothing changes until an admin actually saves an edit. */
    settings: JSON.parse(JSON.stringify(SITE)),
    backend: { supabaseUrl: '', supabaseAnonKey: '' } // set automatically once a backend is detected; never edited directly
  };
  const lateStart = isoAdd(mondayOf(T), 11);
  CAT_ROWS.forEach(r => {
    const c = courseFromRow(r); S.courses.push(c);
    S.classes.push({ id: 'cl_' + r.k, courseId: c.id, teacherId: '', days: r.sess.map(([d, s, e]) => ({ d, start: s, end: e })), term: term.name, startDate: r.late ? lateStart : term.start, endDate: term.end, capacity: r.cap, meetingUrl: '', feeOverride: null, enrolOpen: true, status: 'Running' });
  });
  S.faqs = FAQ_SEED.map((a, i) => ({ id: 'f' + i, cat: a[0], q: a[1], a: a[2] }));
  return S;
}

/* Browsers that visited before the sample accounts were removed still have them saved
   locally. This strips every sample record (anything not from the live backend) while
   keeping the visitor's real data and the admin's saved settings. */
const DEMO_AUTHORS = new Set(['MEA', 'u_admin', 't_hassan', 't_ibrahim', 't_aisha', 't_karim', 't_liam', 't_omar', 't_sarah', 't_layla', 't_reid', 't_fiona', 't_priya']);
function purgeDemo(S) {
  const live = x => x && x.live;
  ['users', 'children', 'enrolments', 'threads', 'invoices', 'enquiries', 'homework', 'resources', 'submissions', 'attendance', 'assessments'].forEach(k => { S[k] = (S[k] || []).filter(live); });
  S.o2o = (S.o2o || []).filter(live);
  const ids = new Set(S.users.map(u => u.id));
  S.notifications = (S.notifications || []).filter(n => ids.has(n.parentId));
  S.announcements = (S.announcements || []).filter(a => !DEMO_AUTHORS.has(a.by));
  (S.classes || []).forEach(c => { if (c.teacherId && !ids.has(c.teacherId)) c.teacherId = ''; });
  if (S.session && !ids.has(S.session)) S.session = null;
  if (!S.o2o) S.o2o = [];
  S.testimonials = (S.testimonials || []).filter(t => t.id);   // the bundled samples had no id
  S.v = SEED_V;
  return S;
}
