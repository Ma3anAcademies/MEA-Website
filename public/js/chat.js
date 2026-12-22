'use strict';
/* =====================================================================
   MEA – help chatbot (floating widget on public + parent pages).
   Asks /api/chat (Claude, when ANTHROPIC_API_KEY is set on Netlify) and falls
   back to the built-in answers below when that is unavailable, so it always
   replies. Self-contained: builds its own DOM and listeners.
   ===================================================================== */
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const signedIn = () => { try { return !!(typeof me === 'function' && me()); } catch (e) { return false; } };
  const isParent = () => { try { const u = me(); return !!u && u.role === 'parent'; } catch (e) { return false; } };
  const L = (t, p) => `[${t}](#${p})`;

  /* ---- built-in answers (used when the AI service is off or fails) ---- */
  const disc = () => {
    if (!signedIn()) return '';
    const bits = [];
    if (+SITE.siblingDiscount) bits.push(`${SITE.siblingDiscount}% off for siblings`);
    if (+SITE.multiCourseDiscount && +SITE.multiCourseLessons) bits.push(`${SITE.multiCourseDiscount}% off when a selection reaches ${SITE.multiCourseLessons} lessons`);
    return bits.length ? ` Current discounts: ${bits.join(' and ')}, applied automatically.` : '';
  };
  const INTENTS = [
    { k: ['pay', 'paying', 'payment', 'invoice', 'invoices', 'card', 'bank', 'transfer', 'owe', 'bill', 'billing'], a: () => signedIn()
      ? `To pay, go to ${L('Payments', '/my-mea/payments')}, open the invoice and follow the pay option. Card payments are secure. If you would rather pay by bank transfer, contact us and we will mark it as paid when it arrives. After we accept an enrolment you get a first-payment invoice, and your child’s place is confirmed as soon as it is paid.`
      : `Sign in and go to Payments in My MEA to see and pay your invoices. After we accept an enrolment you receive a first-payment invoice, and the place is confirmed once it is paid. ${L('Sign in', '/account/sign-in')} or ${L('create a free account', '/account/create')}. For bank transfer, contact us.` },
    { k: ['price', 'prices', 'cost', 'fee', 'fees', 'much', 'expensive', 'discount', 'discounts', 'sibling', 'cheap'], a: () => signedIn()
      ? `Prices are per lesson and shown on each course and class card.${disc()} You can see them in ${L('Find a Course', '/my-mea/courses/find')}.`
      : `Prices are shown once you have signed in. ${L('Create a free account', '/account/create')} to see them, no payment needed.` },
    { k: ['trial', 'free', 'taster', 'try'], a: () => `Your child’s first lesson with each teacher is free, with nothing to pay before it: once we approve the place your child can join straight away, and any further lessons are billed after the free one. Classes your child hasn’t had with that teacher show a “First lesson free” label in ${signedIn() ? L('Find a Course', '/my-mea/courses/find') : L('the Course Finder', '/courses')}, so it works as a free trial.` },
    { k: ['one-to-one', 'private', '1:1', 'tutor', 'individual', 'onetoone'], a: () => `One-to-one lessons give your child a tutor of their own. Choose a subject, pick “One-to-one”, then tick every time you are free from the times shown on the form. We then arrange a teacher and weekly time from your slots and send the first invoice. Start from ${signedIn() ? L('Find a Course', '/my-mea/courses/find') : L('the courses', '/courses')}.` },
    { k: ['group', 'class', 'classes', 'slots', 'times', 'timeslot'], a: () => `Group classes are small live online classes at fixed weekly times. Pick a subject and choose “Group sessions” to see every current time slot, then request a place. ${signedIn() ? L('Find a Course', '/my-mea/courses/find') : L('Browse courses', '/courses')}.` },
    { k: ['enrol', 'enroll', 'enrolment', 'register', 'sign', 'signup', 'join', 'start', 'begin'], a: () => `1. ${signedIn() ? 'Add your child in My Children' : L('Create a parent account', '/account/create')} and verify your email.\n2. Add your child’s details.\n3. Find a Course, choose Group or One-to-one, and request a place.\n4. Once accepted, pay the first invoice and the place is confirmed.` },
    { k: ['password', 'forgot', 'login', 'log', 'locked', 'reset'], a: () => `On the ${L('Sign In', '/account/sign-in')} page choose “Forgot password?” and follow the emailed link. If that does not work, contact us and we can reset it for you.` },
    { k: ['child', 'children', 'second', 'another', 'sibling'], a: () => `Yes, one parent account can have several children. Go to My Children > Add Child; your contact details are reused. You can switch between children at any time.` },
    { k: ['timetable', 'schedule', 'join', 'link', 'zoom', 'meeting', 'online', 'live'], a: () => `Classes are live online. Your child joins from ${isParent() ? L('Timetable', '/my-mea/timetable') : 'the Timetable in My MEA'} at lesson time.` },
    { k: ['app', 'install', 'download', 'phone', 'iphone', 'android', 'homescreen', 'notification', 'notifications', 'alerts', 'push'], a: () => `There’s no App Store download: on your phone, open this site and add it to your home screen. iPhone: in Safari tap Share, then “Add to Home Screen”. Android: tap the ⋮ menu, then “Install app”. Then in ${isParent() ? L('Settings > Notifications', '/my-mea/settings?tab=notifications') : 'Settings > Notifications'} tap “Turn on notifications on this device” to get alerts for messages, lessons and payments.` },
    { k: ['receipt', 'receipts', 'invoice', 'invoices', 'overdue', 'reminder'], a: () => `Your invoices are in ${isParent() ? L('Payments', '/my-mea/payments') : 'Payments in My MEA'}. Open a paid one and press “Print / save receipt” to print it or save a PDF. We email you when an invoice is issued, 2 days before it’s due, and if it becomes overdue.` },
    { k: ['cancelled', 'holiday', 'holidays', 'break', 'half-term', 'halfterm'], a: () => `If we cancel a lesson, or it falls in an MEA holiday, it’s taken off your timetable and you aren’t charged for it. We notify and email you when a lesson is cancelled.` },
    { k: ['homework', 'resources', 'worksheet', 'materials', 'learning'], a: () => `Homework and resources are in the Learning Hub in My MEA, organised by course and week.` },
    { k: ['miss', 'missed', 'absent', 'absence', 'ill', 'sick', 'catch'], a: () => `If your child misses a lesson, the resources and homework stay in the Learning Hub. Message the team through Help & Support if you would like advice on catching up.` },
    { k: ['cancel', 'withdraw', 'stop', 'leave', 'quit', 'refund', 'change', 'move', 'switch'], a: () => `Open the course in ${isParent() ? L('My Courses', '/my-mea/courses') : 'My Courses'} and use Make a change: “Request to stop” or “Change class time”. Both are requests that MEA confirms; stopping takes 7 days’ notice and lessons after the confirmed date aren’t charged. For refunds, contact us through ${isParent() ? L('Support', '/my-mea/support') : L('Contact', '/contact')} with the invoice number.` },
    { k: ['job', 'jobs', 'vacancy', 'vacancies', 'career', 'careers', 'hiring', 'apply', 'tutor', 'teach', 'teaching', 'cv', 'recruit', 'recruitment'], a: () => `Teachers can apply to work with MEA on ${L('the Work with us page', '/work-with-us')}: tell us your subjects, levels and experience, and attach a CV if you like. Our team reads every application and gets in touch if it's a good match.` },
    { k: ['level', 'levels', 'year', 'gcse', 'a-level', 'alevel', 'ks3', 'ks2', 'ks1', 'scotland', 'scottish', 'national', 'higher', 'btec', 'subject', 'subjects', 'maths', 'english', 'science', 'board', 'aqa', 'edexcel', 'ocr', 'sqa'], a: () => `We teach Primary, KS3, GCSE and A-Level (England, Wales, NI) and Primary, S1–S3, National 5, Higher and Advanced Higher (Scotland), with the exam board shown on each course. See what is running in ${L('the Course Finder', '/courses')}.` },
    { k: ['safe', 'safeguarding', 'worried', 'concern', 'bullying', 'abuse', 'unsafe'], a: () => `If you are worried about a child, please contact the MEA team straight away using ${L('Contact', '/contact')}. If a child is in immediate danger, call 999.` },
    { k: ['hours', 'open', 'phone', 'call', 'email', 'contact', 'whatsapp', 'speak', 'person', 'human', 'someone', 'admin', 'talk', 'help'], a: () => `You can reach the team on ${SITE.phone || 'the Contact page'}${SITE.hours ? ' (' + SITE.hours + ')' : ''} or via ${L('Contact', '/contact')}.${SITE.whatsapp ? ' WhatsApp is also available using the button below.' : ''}` },
    { k: ['remove', 'delete', 'removing', 'deleting'], a: () => `To remove a child, open their profile in ${isParent() ? L('My Children', '/my-mea/children') : 'My Children'} and choose “Ask to remove”. MEA approves the request, which also ends their class places. To delete your whole account, go to ${isParent() ? L('Settings > Privacy & account', '/my-mea/settings?tab=privacy') : 'Settings > Privacy & account'} and choose Delete my account.` },
    { k: ['progress', 'attendance', 'grades', 'scores', 'feedback', 'results', 'report', 'doing'], a: () => `${isParent() ? L('Progress', '/my-mea/progress') : 'Progress in My MEA'} shows attendance, homework completed, assessment scores, upcoming assessments and teacher feedback for each child and course.` },
    { k: ['message', 'messages', 'teacher', 'teachers', 'contact', 'email'], a: () => `Signed-in parents can message the MEA team and their child’s teachers from ${isParent() ? L('Messages', '/my-mea/messages') : 'Messages in My MEA'}. When you get a reply we also email you the message, with a button that opens the conversation. For anything else use ${L('Contact', '/contact')}.` },
    { k: ['notification', 'notifications', 'reminders', 'unsubscribe', 'marketing', 'settings', 'profile', 'phone', 'number', 'details'], a: () => `In ${isParent() ? L('Settings', '/my-mea/settings') : 'Settings in My MEA'} you can update your name and phone, change your email address or password, choose which emails you get (lesson reminders, messages, announcements), and delete your account. Payment emails and lesson cancellations are always sent.` },
    { k: ['data', 'privacy', 'gdpr', 'personal'], a: () => `You can ask to see, correct or delete your data from Help & Support (Data & privacy topic). See our ${L('Privacy Policy', '/privacy')}.` },
    { k: ['status', 'pending', 'awaiting', 'waitlist', 'waitlisted', 'confirmed', 'accepted', 'approved'], a: () => `After you request a class it shows as Pending Confirmation until we accept it. Then you get a first invoice and the place is held as Awaiting Payment, and it becomes Active once you pay. Waitlisted means the class is full and we’ll offer a place if one opens. Check ${isParent() ? L('My Courses', '/my-mea/courses') : 'My Courses'}.` },
    { k: ['hello', 'hi', 'hey', 'salam', 'assalamu', 'morning', 'afternoon'], a: () => `Hello! How can I help? You can ask about paying, enrolling, the free first lesson, one-to-one or group classes.` },
    { k: ['thanks', 'thank', 'cheers'], a: () => `You’re welcome! Anything else I can help with?` }
  ];
  const STOP = new Set('the a an is are to do i how can what my me of for and in on it we you your with about does this that there be will would get'.split(' '));
  const toks = s => String(s).toLowerCase().replace(/[^a-z0-9:\- ]/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w));
  const PATTERNS = [
    [/\b(remove|delete|deleting|removing|take off|get rid of)\b.*\b(child|children|kid|son|daughter|profile)\b|\b(child|children|kid|profile)\b.*\b(remove|delete)\b/i, () => INTENTS.find(i => i.k.includes('remove')).a()],
    [/\b(change|update|new|different|wrong)\b.*\b(email|e-mail)\b/i, () => `Go to ${isParent() ? L('Settings > Profile', '/my-mea/settings') : 'Settings > Profile in My MEA'}, enter your new email and your password. We’ll send a link to the new address to confirm it, then you sign in with it.`],
    [/\bfree (lesson|class|trial)\b.*\b(after|continue|carry on|keep|pay|more lessons|next)\b|\b(after|continue|carry on|pay)\b.*\bfree (lesson|class|trial)\b/i, () => `After the free lesson, open ${signedIn() ? L('your Dashboard', '/my-mea') : 'your Dashboard'}: "Enjoyed the free lesson?" shows it with a Continue and pay button. Choose monthly, termly or custom and we'll confirm the place. The lessons after the free one are paid as normal.`],
    [/\b(outlook|google calendar|apple calendar|ical|ics|(add|sync|export|upload|download|put).*\bcalendar)\b/i, () => { const u = me(), p = u && u.role === 'teacher' ? '/teacher/timetable' : '/my-mea/timetable'; return `Open ${u && u.role !== 'admin' ? L('your Timetable', p) : 'your Timetable (after signing in)'} and press Add to my calendar. It works with Outlook, Google Calendar, Apple Calendar and most other calendar apps, and updates by itself when lessons change.`; }],
    [/\b(job|jobs|vacanc|career|hiring|work (for|with) (you|mea|us)|become a (tutor|teacher)|apply to teach)/i, () => INTENTS.find(i => i.k.includes('vacancy')).a()],
    [/\b(awaiting payment|pending confirmation|waitlisted|what does .* mean)\b/i, () => INTENTS.find(i => i.k.includes('awaiting')).a()],
    [/\b(change|update|edit)\b.*\b(child|year|school|name)\b/i, () => `You can edit your child’s name, school year, date of birth and school from My Children > your child’s profile > Edit.${isParent() ? ' ' + L('My Children', '/my-mea/children') : ''} To change their education system, contact the team.`]
  ];
  function localAnswer(q) {
    for (const [re, fn] of PATTERNS) if (re.test(q)) return fn();
    const t = toks(q), set = new Set(t);
    let best = null, bs = 0;
    for (const it of INTENTS) { const s = it.k.reduce((a, w) => a + (set.has(w) ? 1 : 0), 0); if (s > bs) { bs = s; best = it; } }
    // Fall back to the best-matching published FAQ.
    let faq = null, fs = 0;
    try { (S.faqs || []).forEach(f => { const ft = new Set(toks(f.q + ' ' + f.a)); const s = t.reduce((a, w) => a + (ft.has(w) ? 1 : 0), 0) / (1 + Math.log(1 + ft.size) / 3); if (s > fs) { fs = s; faq = f; } }); } catch (e) { }
    if (best && bs >= 1) return best.a();
    if (faq && fs >= 2) return `${faq.a}`;
    return `I’m not sure about that one. The quickest way is to ask the team: ${L('Contact us', '/contact')}${SITE.phone ? ' or call ' + SITE.phone : ''}.`;
  }

  /* ---- widget ---- */
  const KEY = 'mea.chat.v1';
  let msgs = [], open = false, busy = false, root;
  try { msgs = JSON.parse(sessionStorage.getItem(KEY) || '[]').slice(-30); } catch (e) { }
  const persist = () => { try { sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-30))); } catch (e) { } };

  function fmt(t) {
    return esc(t).replace(/\[([^\]]+)\]\((#\/[^)\s]*)\)/g, (m, a, href) => `<a href="${href}" data-chat-link>${a}</a>`).replace(/\n/g, '<br>');
  }
  const waHref = () => SITE.whatsapp ? `https://wa.me/${String(SITE.whatsapp).replace(/\D/g, '')}` : '';
  const chips = () => ['How do I pay?', 'Is the first lesson free?', 'One-to-one lessons', 'How do I enrol?'];

  function draw() {
    const log = root.querySelector('.cb-log');
    log.innerHTML = (msgs.length ? '' : `<div class="cb-m bot">Hi! I’m the MEA assistant. Ask me about paying, enrolling, the free first lesson or classes.</div><div class="cb-chips">${chips().map(c => `<button type="button" data-cb-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>`)
      + msgs.map(m => `<div class="cb-m ${m.role === 'user' ? 'me' : 'bot'}">${fmt(m.content)}</div>`).join('')
      + (busy ? '<div class="cb-m bot cb-typing" aria-label="Typing"><i></i><i></i><i></i></div>' : '');
    log.scrollTop = log.scrollHeight;
    root.querySelector('.cb-panel').hidden = !open;
    root.querySelector('.cb-fab').setAttribute('aria-expanded', open);
    root.querySelector('.cb-fab').classList.toggle('on', open);
    root.querySelector('.cb-send').disabled = busy;
    const wa = root.querySelector('.cb-wa'); wa.hidden = !waHref(); wa.href = waHref() || '#';
  }

  async function ask(text) {
    text = String(text || '').trim().slice(0, 500); if (!text || busy) return;
    msgs.push({ role: 'user', content: text }); busy = true; persist(); draw();
    let reply = null;
    if (typeof LIVE_BACKEND === 'undefined' || LIVE_BACKEND) {
      try {
        const r = await Promise.race([api('chat', { method: 'POST', body: { messages: msgs.slice(-8) } }), new Promise(res => setTimeout(() => res({ ok: false, data: {}, timeout: true }), 16000))]);
        if (r.ok && r.data && r.data.reply) reply = r.data.reply;
        else if (r.data && r.status === 429) reply = r.data.error;
      } catch (e) { }
    }
    if (!reply) reply = localAnswer(text);
    msgs.push({ role: 'assistant', content: reply }); busy = false; persist(); draw();
  }

  function visible() { const hsh = location.hash || '#/'; return !/^#\/(admin|teacher)(\/|$)/.test(hsh); }
  function sync() { if (!root) return; root.hidden = !visible(); }

  function mount() {
    root = document.createElement('div'); root.className = 'cb'; root.hidden = !visible();
    root.innerHTML = `<div class="cb-panel" role="dialog" aria-label="MEA help assistant" hidden>
      <div class="cb-head"><div><strong>MEA assistant</strong><small>Automated answers · please don’t share personal details</small></div><button type="button" class="cb-x" aria-label="Close chat">×</button></div>
      <div class="cb-log" aria-live="polite"></div>
      <form class="cb-form" autocomplete="off"><input class="cb-in" type="text" maxlength="500" placeholder="Type your question…" aria-label="Your question"><button class="cb-send" type="submit">Send</button></form>
      <div class="cb-foot"><a href="#/contact" data-chat-link>Talk to a person</a><a class="cb-wa" target="_blank" rel="noopener" hidden>WhatsApp us</a><button type="button" class="cb-clear">Clear chat</button></div></div>
      <button type="button" class="cb-fab" aria-expanded="false" aria-label="Open help chat"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Help</span></button>`;
    document.body.appendChild(root);
    root.addEventListener('click', e => {
      const q = e.target.closest('[data-cb-q]'); if (q) { ask(q.dataset.cbQ); return; }
      if (e.target.closest('.cb-fab')) { open = !open; draw(); if (open) setTimeout(() => root.querySelector('.cb-in').focus(), 30); return; }
      if (e.target.closest('.cb-x')) { open = false; draw(); root.querySelector('.cb-fab').focus(); return; }
      if (e.target.closest('.cb-clear')) { msgs = []; persist(); draw(); return; }
      if (e.target.closest('[data-chat-link]') && window.innerWidth < 700) { open = false; draw(); }
    });
    root.querySelector('.cb-form').addEventListener('submit', e => { e.preventDefault(); const i = root.querySelector('.cb-in'); const v = i.value; i.value = ''; ask(v); });
    root.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { open = false; draw(); root.querySelector('.cb-fab').focus(); } });
    window.addEventListener('hashchange', sync); setInterval(sync, 400); // some in-app redirects change the route without a hashchange event
    draw();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
