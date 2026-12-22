'use strict';
/* =====================================================================
   MEA – parent portal part 2c: account settings, notifications, support
   ===================================================================== */
function settingsView(base, kind) {
  return (p, q, u) => {
    const tabs = [['profile', 'Profile'], ...(kind === 'teacher' ? [['availability', 'Availability']] : []), ['security', 'Security'], ['notifications', 'Notifications'], ...(kind === 'parent' ? [['privacy', 'Privacy & account']] : [])];
    const tab = tabs.some(t => t[0] === q.tab) ? q.tab : 'profile', prefs = UI.prefs || u.notify || {};
    const sw = (k, label, desc) => h`<label class="toggle"><span><strong>${label}</strong><br><span class="small muted">${desc}</span></span><span class="sw"><input type="checkbox" data-on="notifPref" data-k="${k}" ${prefs[k] !== false ? raw('checked') : ''}><span></span></span></label>`;
    let body;
    if (tab === 'profile') body = kind === 'teacher' ? h`<div class="panel" style="max-width:640px"><h2>Profile</h2><dl class="kv"><dt>Name</dt><dd>${u.name}</dd><dt>Email</dt><dd>${u.email}</dd>${u.subjects ? h`<dt>Subjects</dt><dd>${u.subjects}</dd>` : ''}${u.levels ? h`<dt>Levels</dt><dd>${u.levels}</dd>` : ''}</dl><p class="small muted">Your name, subjects, qualifications and bio are kept up to date by MEA. Message the MEA team if anything needs changing.</p></div>`
      : h`<div class="panel" style="max-width:640px"><h2>Profile</h2><form data-form="profile" novalidate><div class="form-grid">${fld({ name: 'name', label: 'Full name', req: 1, value: u.name, full: 1 })}${fld({ name: 'phone', label: 'Phone number', value: u.phone || '', auto: 'tel' })}${fld({ name: 'whatsapp', label: 'WhatsApp number', value: u.whatsapp || '', hint: 'Only if different.' })}</div><button class="btn btn-primary" type="submit" style="margin-top:16px">Save changes</button></form></div>
      <div class="panel" style="max-width:640px;margin-top:18px"><h2>Email address</h2><p class="muted">You sign in with <strong>${u.email}</strong>.${LIVE_BACKEND ? ' To change it, enter the new address and your password. We’ll send a link to the new address to confirm it.' : ''}</p>${LIVE_BACKEND ? h`<form data-form="changeEmail" novalidate><div class="form-grid">${fld({ name: 'email', label: 'New email address', type: 'email', req: 1, auto: 'email' })}${fld({ name: 'password', label: 'Your password', type: 'password', req: 1, auto: 'current-password' })}</div><button class="btn btn-outline" type="submit" style="margin-top:14px">Change email</button></form>` : ''}</div>`;
    else if (tab === 'availability') body = availabilityTab(u);
    else if (tab === 'security') body = h`<div class="panel" style="max-width:640px"><h2>Change password</h2><form data-form="changePw" novalidate class="stack">${fld({ name: 'current', label: 'Current password', type: 'password', req: 1, auto: 'current-password' })}${fld({ name: 'password', label: 'New password', type: 'password', req: 1, auto: 'new-password', hint: 'At least 8 characters, including a number.' })}${fld({ name: 'confirm', label: 'Confirm new password', type: 'password', req: 1, auto: 'new-password' })}<button class="btn btn-primary" type="submit">Update password</button></form><p class="small muted" style="margin-top:10px">Changing your password signs you out on your other devices.</p></div>`;
    else if (tab === 'notifications') body = h`${pushPanel(kind)}<div class="panel" style="max-width:640px"><h2>Email preferences</h2><p class="small muted">Payment emails, place confirmations and lesson cancellations are always sent.</p>${sw('email', 'Email updates', 'General updates by email. Turn this off to stop every optional email.')}${sw('messages', 'New messages', kind === 'parent' ? 'An email when a teacher or MEA sends you a message.' : 'An email when someone sends you a message.')}${sw('reminders', kind === 'parent' ? 'Lesson and homework reminders' : 'Lesson reminders', kind === 'parent' ? 'A reminder the day before each lesson, and when homework is set.' : 'A reminder the day before you teach.')}${sw('announcements', 'Announcements', 'Announcements from MEA and your teachers.')}</div>`;
    else body = h`<div class="panel" style="max-width:640px"><h2>Privacy</h2><label class="toggle"><span><strong>Marketing emails</strong><br><span class="small muted">Optional news and offers. This is separate from essential service messages.</span></span><span class="sw"><input type="checkbox" data-on="marketing" ${u.marketing ? raw('checked') : ''}><span></span></span></label><p style="margin-top:14px"><a href="#/terms">Terms &amp; Conditions</a> · <a href="#/privacy">Privacy Policy</a></p><p class="small muted">You can ask to see or correct your data at any time.</p><a class="btn btn-outline" href="#/my-mea/support?topic=data-request">Data request</a></div>
      ${LIVE_BACKEND ? h`<div class="panel" style="max-width:640px;margin-top:18px;border-color:#f3c4c0"><h2>Delete my account</h2><p class="muted">This permanently removes your account, your children's profiles, their class places and your messages. Lessons stop straight away. Paid invoices are kept as records, as the law requires.</p><button class="btn btn-danger" data-act="deleteAccount">Delete my account</button></div>` : ''}`;
    return { title: 'Account Settings', shell: kind, ptitle: kind === 'parent' ? 'Account Settings' : 'Profile & Settings', picon: 'settings', psub: 'Manage your account and preferences', body: h`<div class="tabs" role="navigation" aria-label="Settings sections">${tabs.map(([id, l]) => h`<a href="#${base}${qs({ tab: id })}" ${tab === id ? raw('aria-current="page"') : ''}>${l}</a>`)}</div>${body}`,
      after() { if (LIVE_BACKEND && tab === 'notifications') { liveRefresh(refreshPushState()); liveRefresh(api('notify-prefs').then(r => { if (r.ok) UI.prefs = r.data.prefs; })); } } };
  };
}
R('/my-mea/settings', settingsView('/my-mea/settings', 'parent'), PR);
/* Teachers tick the weekly times they're free; admin sees this when arranging one-to-one lessons. */
function availabilityTab(u) {
  const on = new Set(UI.availDraft || u.availability || []), hours = Array.from({ length: 15 }, (_, i) => i + 8);
  return h`<section class="panel"><h2><span class="l">${ic('clock')}When you're free to teach</span></h2><p class="muted">Tick the weekly times you can teach (UK time). MEA uses this to match you to one-to-one lessons.</p><p class="small muted" id="avCount">${plural(on.size, 'hour')} ticked</p>
    <div style="overflow:auto;max-height:520px"><table class="tbl o2o-grid"><thead><tr><th>Time</th>${O2O_DAYS_ALL.map(d => h`<th>${DS[d]}</th>`)}</tr></thead><tbody>${hours.map(hr => h`<tr><th scope="row">${fmtTime(hhmm(hr * 60))}</th>${O2O_DAYS_ALL.map(d => { const k = d + '-' + hr; return h`<td><input type="checkbox" data-on="availSlot" data-k="${k}" ${on.has(k) ? raw('checked') : ''} aria-label="${DAYS[d]} ${fmtTime(hhmm(hr * 60))}"></td>`; })}</tr>`)}</tbody></table></div>
    <div class="row" style="margin-top:14px"><button class="btn btn-primary" data-act="availSave">Save availability</button></div></section>`;
}
Changes.availSlot = el => { const set = new Set(UI.availDraft || me().availability || []); if (el.checked) set.add(el.dataset.k); else set.delete(el.dataset.k); UI.availDraft = [...set]; const c = $('#avCount'); if (c) c.textContent = plural(set.size, 'hour') + ' ticked'; };
Actions.availSave = async t => {
  const u = me(), slots = UI.availDraft || u.availability || [];
  if (LIVE_BACKEND) { t.disabled = true; const r = await api('teachers', { method: 'PATCH', body: { id: u.id, availability: slots } }); t.disabled = false; if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } u.availability = r.data.availability; }
  else u.availability = slots;
  UI.availDraft = null; save(); toast('Availability saved.'); render({ keepScroll: true });
};
Forms.profile = async (f, v) => {
  const u = me(), e = {}; if (!v.name || v.name.trim().length < 2) e.name = 'Enter your full name.'; if (v.phone && !isUKPhone(v.phone)) e.phone = 'Enter a UK phone number, or leave this blank.'; if (!showErrors(f, e)) return;
  if (LIVE_BACKEND && u.role === 'parent') { const r = await api('account', { method: 'PATCH', body: { name: v.name, phone: v.phone, whatsapp: v.whatsapp } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } }
  u.name = v.name.trim(); u.phone = v.phone; if (v.whatsapp !== undefined) u.whatsapp = v.whatsapp; save(); toast('Profile saved.'); render({ keepScroll: true });
};
Forms.changePw = async (f, v) => {
  const u = me(), e = {}; if (!v.current) e.current = 'Enter your current password.'; if (v.password.length < 8 || !/\d/.test(v.password)) e.password = 'Use at least 8 characters, including a number.'; if (v.confirm !== v.password) e.confirm = 'The passwords do not match.';
  if (!LIVE_BACKEND && v.current && u.pw !== hashPw(v.current, u.email)) e.current = 'That is not your current password.';
  if (!showErrors(f, e)) return;
  if (LIVE_BACKEND) {
    const r = u.role === 'teacher' ? await api('teachers', { method: 'POST', body: { action: 'password', current: v.current, password: v.password } }) : await api('account', { method: 'POST', body: { action: 'password', current: v.current, password: v.password } });
    if (!r.ok) { showErrors(f, { [(r.data && r.data.field) || 'current']: (r.data && r.data.error) || 'Could not change it — please try again.' }); return; }
  } else u.pw = hashPw(v.password, u.email);
  if (u.role === 'teacher') u.pwDefault = false;
  save(); f.reset(); toast('Password updated.');
};
Forms.changeEmail = async (f, v) => {
  const e = {}; if (!/^\S+@\S+\.\S+$/.test(v.email || '')) e.email = 'Enter a valid email address.'; if (!v.password) e.password = 'Enter your password.'; if (!showErrors(f, e)) return;
  const r = await api('account', { method: 'POST', body: { action: 'email', email: v.email, password: v.password } });
  if (!r.ok) { showErrors(f, { [(r.data && r.data.field) || 'email']: (r.data && r.data.error) || 'Could not change it — please try again.' }); return; }
  const u = me(); u.email = r.data.email; save();
  if (r.data.needsVerification) { S.session = null; save(); openModal({ title: 'Check your new email', body: h`<p>We've sent a link to <strong>${r.data.email}</strong>. Click it to confirm the address, then sign in with it.</p>`, foot: h`<button class="btn btn-primary" data-act="closeModal">OK</button>` }); go('/account/sign-in', true); return; }
  toast('Email address changed.'); render({ keepScroll: true });
};
Actions.deleteAccount = () => openModal({ title: 'Delete your account?', body: h`<form data-form="deleteAccountGo" novalidate><p>This can't be undone. Your children's places, one-to-one requests and messages are removed and lessons stop straight away. Any unpaid invoice for lessons already taught still needs paying.</p>${fld({ name: 'password', label: 'Enter your password to confirm', type: 'password', req: 1, auto: 'current-password' })}<div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Keep my account</button><button class="btn btn-danger" type="submit">Delete my account</button></div></form>` });
Forms.deleteAccountGo = async (f, v) => {
  if (!showErrors(f, v.password ? {} : { password: 'Enter your password.' })) return;
  const r = await api('account', { method: 'DELETE', body: { password: v.password } });
  if (!r.ok) { showErrors(f, { password: (r.data && r.data.error) || 'Could not delete — please try again.' }); return; }
  const id = me().id; S.children = S.children.filter(k => k.parentId !== id); S.users = S.users.filter(x => x.id !== id); S.session = null; save(); closeModal(); toast('Your account has been deleted.'); go('/', true);
};
Changes.notifPref = async el => {
  const k = el.dataset.k; UI.prefs = { ...(UI.prefs || me().notify || {}), [k]: el.checked }; me().notify = { ...(me().notify || {}), [k]: el.checked }; save();
  if (LIVE_BACKEND) { const r = await api('notify-prefs', { method: 'POST', body: { [k]: el.checked } }); if (!r.ok) { toast('Could not save — please try again.'); el.checked = !el.checked; return; } UI.prefs = r.data.prefs; }
  toast('Preferences saved.');
};
Changes.marketing = el => { me().marketing = el.checked; save(); toast('Preference saved.'); };

/* ---------------- Notifications ---------------- */
R('/my-mea/notifications', (p, q, u) => {
  const F = UI.nf || '', all = myNotifs(u.id), list = all.filter(n => !F || n.type === F), un = all.filter(n => !n.read).length;
  const IC = { Classes: 'calendar', Homework: 'pencil', Enrolments: 'user-plus', Announcements: 'megaphone', Payments: 'credit-card' };
  return {
    title: 'Notifications', shell: 'parent', ptitle: 'Notifications', picon: 'bell', psub: un ? `${un} unread` : 'You’re all caught up', body: h`
    <div class="toolbar"><div class="pills" role="group" aria-label="Filter notifications"><button class="pill" data-act="nfFilter" data-t="" aria-pressed="${!F}">All</button>${Object.keys(IC).map(t => h`<button class="pill" data-act="nfFilter" data-t="${t}" aria-pressed="${F === t}">${t}</button>`)}</div><div class="grow"></div><button class="btn btn-outline btn-sm" data-act="nfReadAll" ${un ? '' : raw('disabled')}>Mark All Read</button><a class="btn btn-ghost btn-sm" href="#/my-mea/settings?tab=notifications">Notification preferences</a></div>
    ${list.length ? h`<div class="panel list" style="padding:6px 16px">${list.map(n => { const k = n.childId ? childById(n.childId) : null; return h`<button class="li ${n.read ? '' : 'unread'}" data-act="openNotif" data-id="${n.id}" style="width:100%;text-align:left;background:none;border:0;border-top:1px solid var(--line);cursor:pointer;color:inherit;font:inherit"><span class="ico c-blue">${ic(IC[n.type] || 'bell')}</span><span class="grow"><span class="t" style="display:block;font-weight:${n.read ? 500 : 700}">${n.text}</span><span class="s" style="display:block">${n.type}${k ? ' · ' + k.first : ''} · ${ago(n.date)}${n.read ? '' : ' · Unread'}</span></span>${ic('chevron-right')}</button>`; })}</div>` : emptyState({ icon: 'bell', title: 'No notifications', text: 'Class changes, new homework and enrolment updates will appear here.' })}`,
    after() { if (LIVE_BACKEND) liveRefresh(mirrorNotifications(u)); }
  };
}, PR);
Actions.nfFilter = t => { UI.nf = t.dataset.t; render({ keepScroll: true }); };
Actions.nfReadAll = () => { S.notifications.filter(n => n.parentId === me().id).forEach(n => { n.read = true; }); save(); if (LIVE_BACKEND) api('notifications', { method: 'PATCH', body: { all: true } }); render({ keepScroll: true }); };
Actions.openNotif = t => { const n = S.notifications.find(x => x.id === t.dataset.id); if (!n) return; if (!n.read && LIVE_BACKEND && n.live) api('notifications', { method: 'PATCH', body: { id: n.id } }); n.read = true; save(); go(n.route || '/my-mea'); };

/* ---------------- Help & Support ---------------- */
const SUP_TOPICS = [['course', 'Course / enrolment', 'book-open', 'Course & registration'], ['timetable', 'Timetable / class changes', 'calendar', 'Timetable / class changes'], ['homework', 'Homework / resources', 'folder', 'General enquiry'], ['payments', 'Payments', 'credit-card', 'Fees / payment'], ['technical', 'Technical / account access', 'key', 'Technical / account access'], ['data-request', 'Data & privacy', 'shield-check', 'General enquiry']];
R('/my-mea/support', (p, q, u) => {
  const topic = q.topic || UI.supTopic || '', sent = UI.supportSent, term = (UI.supQ || '').toLowerCase(), needKid = ['course', 'timetable', 'homework'].includes(topic);
  const faqs = S.faqs.filter(x => !term || (x.q + x.a).toLowerCase().includes(term)).slice(0, 5);
  return {
    title: 'Help & Support', shell: 'parent', ptitle: 'Help & Support', picon: 'help-circle', psub: 'We’re here to help', body: h`
    <div class="grid g3" style="margin-bottom:22px">${SUP_TOPICS.map(([id, l, i]) => h`<button type="button" class="card link pad-s" data-act="supTopic" data-t="${id}" aria-pressed="${topic === id}" style="text-align:left;${topic === id ? 'border-color:var(--blue-d);background:var(--blue-50)' : ''}"><span class="feat"><span class="ico c-blue">${ic(i)}</span><strong style="align-self:center">${l}</strong></span></button>`)}</div>
    <div class="cols-2b"><section class="panel"><h2><span class="l">${ic('search')}Quick answers</span></h2><div class="field"><label class="sr" for="sq">Search FAQs</label><input class="inp" id="sq" type="search" placeholder="Search common questions" value="${UI.supQ || ''}" data-on="supQ"></div><div style="margin-top:12px">${faqs.map(x => h`<details class="res-week"><summary>${x.q}${ic('chevron-down', 'chev')}</summary><div style="padding:0 18px 16px;color:#33506D">${x.a}</div></details>`)}</div><p class="small"><a href="#/faqs">View all FAQs</a></p></section>
    <section class="panel" id="support-form">${sent ? h`<div class="center" style="padding:14px 0"><div class="ico c-green lg" style="margin:0 auto 12px">${ic('check-circle')}</div><h2>Request sent</h2><p class="muted">Your reference is <strong>${sent.ref}</strong>. Our <strong>${sent.team}</strong> will reply by email within one working day.</p><button class="btn btn-outline" data-act="supAgain">Send another request</button></div>` : h`<h2><span class="l">${ic('send')}Contact support</span></h2><p class="form-note">Sending as <strong>${u.name}</strong> (${u.email}). We already have your account details.</p>
      <form data-form="support" novalidate class="stack">${fld({ name: 'topic', label: 'Topic', type: 'select', req: 1, ph: 'Choose a topic', value: topic, options: SUP_TOPICS.map(t => [t[0], t[1]]), attrs: 'data-on="supTopicSel"' })}${needKid ? fld({ name: 'child', label: 'Which child? (optional)', type: 'select', ph: 'Not about one child', options: myKids(u).map(k => [k.id, k.first]) }) : ''}${fld({ name: 'message', label: 'How can we help?', type: 'textarea', req: 1 })}<button class="btn btn-pink" type="submit">${ic('send')}Submit Support Request</button></form>`}</section></div>`
  };
}, PR);
Actions.supTopic = t => { UI.supTopic = t.dataset.t; UI.supportSent = null; setQuery({ topic: t.dataset.t }); };
Changes.supTopicSel = el => { UI.supTopic = el.value; setQuery({ topic: el.value }); };
Changes.supQ = el => { UI.supQ = el.value; render({ keepScroll: true }); };
Actions.supAgain = () => { UI.supportSent = null; render({ keepScroll: true }); };
Forms.support = async (f, v) => {
  const u = me(), e = {}; if (!v.topic) e.topic = 'Choose a topic.'; if (!v.message) e.message = 'Tell us how we can help.'; if (!showErrors(f, e)) return;
  const t = SUP_TOPICS.find(x => x[0] === v.topic), team = ENQ_TOPICS[t[3]];
  const msg = (v.child ? `[Child: ${childById(v.child).first}] ` : '') + v.message;
  let ref = 'MEA-' + (1040 + S.enquiries.length + 1), id = uid('q'), live = false;
  if (LIVE_BACKEND) {
    const r = await api('contact', { method: 'POST', body: { name: u.name, email: u.email, phone: u.phone, role: 'Parent (signed in)', topic: t[3], team, message: msg, portal: true } });
    if (r.ok) { ref = r.data.enquiry.ref; id = r.data.enquiry.id; live = true; }
  }
  S.enquiries.push({ id, ref, date: todayISO(), name: u.name, email: u.email, phone: u.phone, role: 'Parent (signed in)', topic: t[3], team, message: msg, status: 'New', portal: true, live });
  save(); UI.supportSent = { ref, team }; render({ keepScroll: true });
};
