'use strict';
/* =====================================================================
   MEA – admin portal (single source of truth for classes, enrolments, content)
   ===================================================================== */
const AR = { role: ['admin'] };
const pname = id => (userById(id) || { name: '–' }).name;
function adminPage(title, icon, sub, body) { return { title, shell: 'admin', ptitle: title, picon: icon, psub: sub, body }; }
const searchBox = (id, val, on, ph) => h`<div class="field" style="min-width:260px"><label class="sr" for="${id}">${ph}</label><input class="inp" id="${id}" type="search" placeholder="${ph}" value="${val || ''}" data-on="${on}"></div>`;

/* ---- dashboard ---- */
/* Keeps the admin dashboard current: it fetches the latest requests, invoices and
   enquiries when opened, and again every 90 seconds while it's open. */
async function refreshAdminData(u) { await syncCatalog(u); await Promise.all([mirrorEnrolments(u), mirrorEnquiries(u), canAdmin('invoices') ? mirrorAllInvoices(u) : null, mirrorDirectory(u), canAdmin('teachers') ? loadJobApps() : null]); }
let adminPoll = 0;
R('/admin', (p, q, u) => {
  const active = new Set(S.enrolments.filter(e => e.status === 'Active').map(e => e.childId)), pend = S.enrolments.filter(e => e.status === 'Pending Confirmation'), wl = S.enrolments.filter(e => e.status === 'Waitlisted');
  const o2o = (S.o2o || []).filter(r => r.status === 'Requested'), moves = S.enrolments.filter(e => e.moveRequest && e.status === 'Active'), over = canAdmin('invoices') ? S.invoices.filter(isOverdue) : [];
  const full = S.classes.filter(c => c.status === 'Running' && avail(c).k === 'full'), newQ = S.enquiries.filter(e => e.status === 'New'), unread = unreadThreads(u);
  const tile = (i, c, n, l, href) => h`<a class="sum" href="#${href}" style="text-decoration:none;color:inherit"><span class="ico c-${c}">${ic(i)}</span><div><div class="val">${n}</div><div class="lab">${l}</div></div></a>`;
  const alerts = [
    ...(pend.length ? [[`${plural(pend.length, 'enrolment request')} to approve`, '/admin/enrolments?status=Pending Confirmation']] : []),
    ...(o2o.length ? [[`${plural(o2o.length, 'one-to-one request')} to arrange`, '/admin/enrolments']] : []),
    ...(moves.length ? [[`${plural(moves.length, 'class change request')}`, '/admin/enrolments']] : []),
    ...(S.enrolments.some(e => e.stopRequest && e.status === 'Active') ? [[plural(S.enrolments.filter(e => e.stopRequest && e.status === 'Active').length, 'request to stop a course', 'requests to stop a course'), '/admin/enrolments']] : []),
    ...(S.children.some(k => k.removalRequest) ? [[plural(S.children.filter(k => k.removalRequest).length, 'request to remove a child', 'requests to remove a child'), '/admin/enrolments']] : []),
    ...(over.length ? [[`${plural(over.length, 'overdue invoice')} (${money(over.reduce((a, i) => a + invoiceTotals(i).total, 0))})`, '/admin/invoices?f=overdue']] : []),
    ...(newQ.length ? [[plural(newQ.length, 'new support enquiry', 'new support enquiries'), '/admin/support']] : []),
    ...(unread ? [[plural(unread, 'unread message'), '/admin/support?tab=messages']] : []),
    ...full.map(c => [`${clsCourse(c).title} (${schedText(c).short}) is full${S.enrolments.some(e => e.classId === c.id && e.status === 'Waitlisted') ? ' with a waitlist' : ''}`, '/admin/classes'])];
  const bySys = Object.values(SYS).map(s => ({ s, n: S.enrolments.filter(e => e.status === 'Active' && classById(e.classId) && clsCourse(classById(e.classId)).sys === s.id).length }));
  const page = adminPage('Admin dashboard', 'home', 'Operations overview — updates automatically', h`<div class="sumcards">${tile('users', 'blue', active.size, 'Active students', '/admin/families')}${tile('check-square', 'yellow', pend.length + o2o.length, 'Requests to handle', '/admin/enrolments')}${over.length || canAdmin('invoices') ? tile('alert-triangle', 'pink', over.length, 'Overdue invoices', '/admin/invoices?f=overdue') : ''}${tile('clock', 'purple', wl.length, 'Waitlisted', '/admin/enrolments?status=Waitlisted')}</div>
  <div class="cols-2b"><section class="panel"><h2><span class="l">${ic('alert-triangle')}Needs attention</span></h2>${alerts.length ? alerts.map(([a, href]) => h`<a class="alert alert-warn" href="#${href}" style="margin-bottom:8px;display:flex;text-decoration:none;color:inherit">${ic('alert-triangle')}<span>${a}</span></a>`) : raw('<p class="muted">Nothing needs attention right now.</p>')}</section>
  <div class="stack"><section class="panel"><h2><span class="l">${ic('globe')}Active enrolments by system</span></h2>${bySys.map(b => h`<div class="li"><div class="grow">${b.s.short}</div><strong>${b.n}</strong></div>`)}</section><section class="panel"><h2><span class="l">${ic('calendar')}Running classes</span></h2><p class="muted mb0">${plural(S.classes.filter(c => c.status === 'Running').length, 'class', 'classes')} running · ${plural(S.classes.filter(c => c.status === 'Running' && teacherOf(c).missing).length, 'without a teacher', 'without a teacher')}</p></section></div></div>`);
  page.after = () => {
    if (!LIVE_BACKEND) return;
    liveRefresh(refreshAdminData(u));
    clearInterval(adminPoll);
    adminPoll = setInterval(() => { if (!/^#\/admin\/?$/.test(location.hash) || !me() || document.hidden) { if (!/^#\/admin\/?$/.test(location.hash)) clearInterval(adminPoll); return; } refreshAdminData(me()).then(() => { const a = document.activeElement; if (/^#\/admin\/?$/.test(location.hash) && (!a || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) render({ keepScroll: true }); }); }, 90000);
  };
  return page;
}, AR);

/* ---- enrolments ---- */
R('/admin/enrolments', (p, q, u) => {
  const st = q.status || '', term = (UI.aeq || '').toLowerCase();
  const list = S.enrolments.filter(e => (!st || e.status === st) && childById(e.childId) && classById(e.classId)).map(e => ({ e, k: childById(e.childId), cl: classById(e.classId) })).filter(x => !term || (x.k.first + ' ' + x.k.last + ' ' + clsCourse(x.cl).title + ' ' + pname(x.k.parentId)).toLowerCase().includes(term)).sort((a, b) => b.e.created.localeCompare(a.e.created)).slice(0, 60);
  return adminPage('Enrolments', 'check-square', 'Approve, decline, withdraw, move class and manage the waitlist', h`
  <div class="toolbar"><div class="pills" role="group" aria-label="Filter by status">${['', 'Pending Confirmation', 'Waitlisted', 'Awaiting Payment', 'Active', 'Completed', 'Withdrawn', 'Declined'].map(s => h`<button class="pill" data-act="aeStatus" data-s="${s}" aria-pressed="${st === s}">${s || 'All'}</button>`)}</div><div class="grow"></div>${LIVE_BACKEND ? h`<button class="btn btn-outline btn-sm" data-act="aeRefresh">${ic('refresh')}Refresh</button>` : ''}${searchBox('aeq', UI.aeq, 'aeSearch', 'Search child, parent or course')}</div>
  ${familyRequestsPanel()}${o2oAdminPanel()}
  ${tableHTML(['Child', 'Parent', 'Course', 'Class time', 'Requested', 'Status', ''], list.map(({ e, k, cl }) => h`<tr>${td('Child', h`<strong>${k.first} ${k.last}</strong><br><span class="small muted">${k.stage}</span>`)}${td('Parent', pname(k.parentId))}${td('Course', clsCourse(cl).title)}${td('Class time', schedText(cl).short)}${td('Requested', fmtDate(e.created, 'dm'))}${td('Status', h`${statusChip(e.status)}${enrolNote(e)}`)}${td('', h`<div class="row" style="gap:6px;justify-content:flex-end">${e.status === 'Pending Confirmation' ? h`<button class="btn btn-primary btn-sm" data-act="aeDetails" data-id="${e.id}">Review &amp; approve</button><button class="btn btn-danger btn-sm" data-act="aeSet" data-id="${e.id}" data-s="Declined">Decline</button>` : ''}${e.status === 'Waitlisted' ? h`<button class="btn btn-primary btn-sm" data-act="aeDetails" data-id="${e.id}">Review &amp; offer place</button>` : ''}${!['Pending Confirmation', 'Waitlisted'].includes(e.status) ? h`<button class="btn btn-ghost btn-sm" data-act="aeDetails" data-id="${e.id}">Details</button>` : ''}${['Active', 'Pending Confirmation', 'Awaiting Payment', 'Waitlisted'].includes(e.status) ? h`<button class="btn btn-outline btn-sm" data-act="aeMove" data-id="${e.id}">Move</button>` : ''}${['Active', 'Awaiting Payment'].includes(e.status) ? h`<button class="btn btn-outline btn-sm" data-act="aeSet" data-id="${e.id}" data-s="Withdrawn">Withdraw</button>` : ''}</div>`, 'act')}</tr>`), { empty: 'No enrolments match.' })}<p class="form-note">Showing the latest ${list.length}. Filter or search to narrow down.${LIVE_BACKEND ? ' New requests from families elsewhere won\u2019t appear automatically \u2014 use Refresh to check for them.' : ''}</p>`);
}, AR);
/* Leaving date / pause / class-change request a family has set, shown under the status. */
function enrolNote(e) {
  const bits = [];
  if (e.freeOnly) bits.push('Free lesson only');
  if (e.leaveOn && e.status === 'Active') bits.push(`Leaving after ${fmtDate(e.leaveOn, 'dm')}`);
  if (e.pause) bits.push(`Paused ${fmtDate(e.pause.from, 'dm')} – ${fmtDate(e.pause.until, 'dm')}`);
  if (e.stopRequest) bits.push('Asked to stop');
  if (e.moveRequest) bits.push('Asked to change class');
  if (e.endReason && !['Active', 'Pending Confirmation', 'Waitlisted', 'Awaiting Payment'].includes(e.status)) bits.push('Reason: ' + e.endReason);
  return bits.length ? h`<div class="small muted" style="margin-top:4px">${bits.join(' · ')}</div>` : '';
}
/* Requests from families that need MEA's decision: stopping a course, changing class,
   removing a child from their account. */
function familyRequestsPanel() {
  const stops = S.enrolments.filter(e => e.stopRequest && e.status === 'Active' && childById(e.childId) && classById(e.classId));
  const moves = S.enrolments.filter(e => e.moveRequest && e.status === 'Active' && childById(e.childId) && classById(e.classId));
  const kids = S.children.filter(k => k.removalRequest);
  if (!stops.length && !moves.length && !kids.length) return '';
  const row = (title, sub, btns) => h`<div class="li"><div class="grow"><div class="t">${title}</div><div class="s">${sub}</div></div><div class="row" style="gap:6px;flex-wrap:wrap">${btns}</div></div>`;
  return h`<section class="panel" style="margin-bottom:18px"><h2><span class="l">${ic('inbox')}Requests from families</span>${chip(String(stops.length + moves.length + kids.length), 'chip-yellow')}</h2><div class="list">
    ${stops.map(e => { const k = childById(e.childId), cl = classById(e.classId); return row(h`${chip('Stop course', 'chip-pink')} ${k.first} ${k.last} · ${clsCourse(cl).title}`, h`${pname(k.parentId)} · asked ${fmtDate(new Date(e.stopRequest.at).toISOString().slice(0, 10), 'dm')} · last lesson on or before ${fmtDate(e.stopRequest.leaveOn, 'dmy')}${e.stopRequest.reason ? ' · “' + e.stopRequest.reason + '”' : ''}`, h`<button class="btn btn-primary btn-sm" data-act="stopReq" data-id="${e.id}" data-a="approveStop">Approve</button><button class="btn btn-outline btn-sm" data-act="stopReq" data-id="${e.id}" data-a="dismissStop">Decline</button><button class="btn btn-ghost btn-sm" data-act="aeDetails" data-id="${e.id}">Details</button>`); })}
    ${moves.map(e => { const k = childById(e.childId), from = classById(e.classId), to = classById(e.moveRequest.classId); return row(h`${chip('Change class', 'chip-blue')} ${k.first} ${k.last} · ${clsCourse(from).title}`, h`${pname(k.parentId)} · from ${schedText(from).short} to ${to ? `${clsCourse(to).title}, ${schedText(to).short} (${seatsLeft(to)} place${seatsLeft(to) === 1 ? '' : 's'} left)` : 'a class that no longer exists'}`, h`<button class="btn btn-primary btn-sm" data-act="moveReq" data-id="${e.id}" data-a="approveMove">Approve</button><button class="btn btn-outline btn-sm" data-act="moveReq" data-id="${e.id}" data-a="dismissMove">Decline</button>`); })}
    ${kids.map(k => row(h`${chip('Remove child', 'chip-pink')} ${k.first} ${k.last}`, h`${pname(k.parentId)} · asked ${fmtDate(new Date(k.removalRequest.at).toISOString().slice(0, 10), 'dm')}${k.removalRequest.reason ? ' · “' + k.removalRequest.reason + '”' : ''} · removes their profile, places and requests`, h`<button class="btn btn-danger btn-sm" data-act="kidRemovalReq" data-id="${k.id}" data-a="approveChildRemoval">Approve</button><button class="btn btn-outline btn-sm" data-act="kidRemovalReq" data-id="${k.id}" data-a="dismissChildRemoval">Decline</button><a class="btn btn-ghost btn-sm" href="#/admin/families/child/${k.id}">Profile</a>`))}
  </div></section>`;
}
Actions.moveReq = async t => {
  const e = S.enrolments.find(x => x.id === t.dataset.id), a = t.dataset.a;
  const reason = a === 'dismissMove' ? await askReason({ title: 'Decline class change', intro: 'Tell the family why (kept in the child’s history).', confirm: 'Decline request' }) : '';
  if (reason === null) return;
  if (LIVE_BACKEND && e.live) { const r = await api('enrolments', { method: 'PATCH', body: { id: e.id, action: a, reason } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; } Object.assign(e, { classId: r.data.enrolment.classId, moveRequest: null, history: r.data.enrolment.history || e.history, pastClassIds: r.data.enrolment.pastClassIds || e.pastClassIds }); }
  else { if (a === 'approveMove') e.classId = e.moveRequest.classId; e.moveRequest = null; }
  save(); toast(a === 'approveMove' ? 'Moved. The family has been emailed.' : 'Request declined.'); render({ keepScroll: true });
};
Actions.stopReq = async t => {
  const e = S.enrolments.find(x => x.id === t.dataset.id), a = t.dataset.a, k = childById(e.childId);
  const body = { id: e.id, action: a };
  if (a === 'dismissStop') { const reason = await askReason({ title: 'Decline stop request', intro: `Tell ${pname(k.parentId)} why. They're emailed this.`, confirm: 'Decline request' }); if (reason === null) return; body.reason = reason; }
  else { const v = await askReason({ title: `Approve: ${k.first} stops ${clsCourse(classById(e.classId)).title}`, intro: 'Lessons after the leaving date aren’t charged. The family is emailed the date.', label: 'Note (optional)', optional: true, date: { label: 'Last lesson on or before', value: e.stopRequest.leaveOn }, confirm: 'Approve' }); if (v === null) return; body.reason = v.reason; body.leaveOn = v.date; }
  const r = await api('enrolments', { method: 'PATCH', body }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; }
  Object.assign(e, { stopRequest: null, leaveOn: r.data.enrolment.leaveOn || '', history: r.data.enrolment.history || e.history }); save();
  toast(a === 'approveStop' ? `Approved. Leaving after ${fmtDate(e.leaveOn, 'dmy')}; the family has been emailed.` : 'Declined. The family has been told why.'); render({ keepScroll: true });
};
Actions.kidRemovalReq = async t => {
  const k = childById(t.dataset.id), a = t.dataset.a;
  const reason = await askReason(a === 'dismissChildRemoval' ? { title: `Decline removing ${k.first}`, intro: 'Tell the family why. They’re emailed this.', confirm: 'Decline request' } : { title: `Remove ${k.first} ${k.last}?`, intro: 'This removes their profile, class places, one-to-one requests and homework, and can’t be undone. The family is emailed.', label: 'Note (optional)', optional: true, confirm: 'Remove child', danger: true });
  if (reason === null) return;
  const r = await api('admin-accounts', { method: 'POST', body: { action: a, id: k.id, reason } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; }
  if (a === 'approveChildRemoval') { S.enrolments = S.enrolments.filter(e => e.childId !== k.id); S.o2o = (S.o2o || []).filter(o => o.childId !== k.id); S.children = S.children.filter(c => c.id !== k.id); }
  else k.removalRequest = null;
  save(); toast(a === 'approveChildRemoval' ? `${k.first} has been removed.` : 'Declined. The family has been told why.'); render({ keepScroll: true });
};

/* Everything about one place, before approving it (or any time after): who, which class,
   how they chose to pay, whether the first lesson is free, what happens on approval,
   and its history. */
function billingChoice(e, cl) {
  if (e.freeOnly) return { label: 'Free lesson only', lessons: 1 };
  if (e.billingPeriod === 'term') return { label: 'Pay termly', ...periodTotal(cl, 'term') };
  if (e.billingPeriod === 'custom') return { label: e.customUntil ? `Custom: every lesson until ${fmtDate(e.customUntil, 'dmy')}` : `Custom: ${plural(e.customLessons || 1, 'lesson')}`, ...customPeriodTotal(cl, { lessons: e.customUntil ? undefined : e.customLessons, until: e.customUntil || undefined }) };
  return { label: 'Pay monthly', ...periodTotal(cl, 'month') };
}
Actions.aeDetails = t => {
  const e = S.enrolments.find(x => x.id === t.dataset.id); if (!e) return;
  const k = childById(e.childId), cl = classById(e.classId), co = clsCourse(cl), par = userById(k.parentId), pending = ['Pending Confirmation', 'Waitlisted'].includes(e.status);
  const free = pending ? freeLessonLikely(k.id, cl) : !!e.freeLessonApplied, bc = billingChoice(e, cl), fee = classFee(cl), lessons = bc.lessons || 0;
  const gross = Math.round(fee * lessons * 100) / 100, bundle = +e.bundleDiscountPct || 0, afterFree = free ? Math.max(0, gross - fee) : gross, toPay = bundle ? Math.round(afterFree * (1 - bundle / 100) * 100) / 100 : afterFree;
  const discounts = ((par && par.discounts) || []).filter(d => !d.usedOn), other = S.enrolments.filter(x => x.childId === k.id && x.id !== e.id && ['Active', 'Awaiting Payment', 'Pending Confirmation'].includes(x.status) && classById(x.classId));
  const outcome = !pending ? '' : free ? (lessons <= 1 ? `${k.first} goes straight onto the class. The first lesson is free and nothing is charged.` : `${k.first} goes straight onto the class with nothing to pay first. An invoice for the other ${plural(lessons - 1, 'lesson')} (${money(toPay)}) is sent, due 2 days after the free lesson.`) : `An invoice for ${money(toPay)} (${plural(lessons, 'lesson')}) is sent, due in 5 days. The place is held as “Awaiting Payment” and becomes Active once it’s paid.`;
  const mm = stageMismatch(k, co), filled = filledCount(cl);
  openModal({ title: `${k.first} ${k.last} · ${co.title}`, wide: true, body: h`
    ${mm ? h`<div class="alert alert-warn" style="margin-bottom:12px">${ic('alert-triangle')}<span><strong>Different stage:</strong> ${k.first} is ${k.stage} (${SYS[k.sys].short}); this class is ${levelName(co.level)} (${SYS[co.sys].short}).</span></div>` : ''}
    ${pending && avail(cl).k === 'full' ? h`<div class="alert alert-warn" style="margin-bottom:12px">${ic('alert-triangle')}<span>This class is full (${filled}/${cl.capacity}). Increase the capacity or move the request before approving.</span></div>` : ''}
    <div class="cols-2" style="gap:18px"><div><h3 class="h3s">Child &amp; family</h3><dl class="kv"><dt>Child</dt><dd><a href="#/admin/families/child/${k.id}">${k.first} ${k.last}</a> · ${k.stage} (${SYS[k.sys].short})</dd><dt>Parent</dt><dd>${par ? h`<a href="#/admin/families/parent/${par.id}">${par.name}</a><br><span class="small muted">${par.email}${par.phone ? ' · ' + par.phone : ''}</span>` : '—'}</dd><dt>Other courses</dt><dd>${other.length ? other.map(x => clsCourse(classById(x.classId)).title + ' (' + x.status + ')').join(', ') : 'None'}</dd>${discounts.length ? h`<dt>Account discounts</dt><dd>${discounts.map(d => discountLabel(d.type)).join(', ')} — taken off their next invoice</dd>` : ''}</dl>
      <h3 class="h3s">Class</h3><dl class="kv"><dt>Course</dt><dd>${co.title} · ${subj(co.subject).name}, ${levelName(co.level)}</dd><dt>When</dt><dd>${schedText(cl).short}</dd><dt>Dates</dt><dd>${fmtDate(cl.startDate, 'dmy')} – ${fmtDate(cl.endDate, 'dmy')}</dd><dt>Teacher</dt><dd>${teacherName(cl)}</dd><dt>Places</dt><dd>${filled} of ${cl.capacity} taken</dd></dl></div>
    <div><h3 class="h3s">Request &amp; billing</h3><dl class="kv"><dt>Status</dt><dd>${statusChip(e.status)}</dd><dt>Requested</dt><dd>${fmtDate(e.created, 'dmy')}</dd><dt>Billing choice</dt><dd><strong>${bc.label}</strong>${e.billingPeriod === 'month' && bc.extended ? h`<br><span class="small muted">${bc.coverNote}</span>` : ''}</dd><dt>Lessons</dt><dd>${lessons} × ${money(fee)}</dd><dt>First lesson free?</dt><dd>${free ? h`<strong class="free-txt">Yes</strong> — first lesson with ${teacherOf(cl).missing ? 'this class' : teacherName(cl)}` : 'No'}</dd>${bundle ? h`<dt>Multi-course discount</dt><dd>${bundle}%</dd>` : ''}${pending ? h`<dt><strong>To pay</strong></dt><dd><strong>${money(toPay)}</strong>${free && lessons > 1 ? ' after the free lesson' : ''}</dd>` : ''}${e.leaveOn ? h`<dt>Leaving</dt><dd>On or before ${fmtDate(e.leaveOn, 'dmy')}</dd>` : ''}${e.endedOn ? h`<dt>Ended</dt><dd>${fmtDate(e.endedOn, 'dmy')}${e.endReason ? ' — ' + e.endReason : ''}</dd>` : ''}</dl>
      ${outcome ? h`<div class="alert alert-info" style="margin-top:10px">${ic('info')}<span><strong>If you approve:</strong> ${outcome}</span></div>` : ''}
      ${historyList(e)}</div></div>`,
    foot: pending ? h`<button class="btn btn-outline" data-act="closeModal">Close</button><button class="btn btn-danger" data-act="aeSet" data-id="${e.id}" data-s="Declined">Decline</button><button class="btn btn-primary" data-act="aeApprove" data-id="${e.id}">${e.status === 'Waitlisted' ? 'Offer place' : 'Approve'}</button>` : h`<button class="btn btn-primary" data-act="closeModal">Close</button>` });
};
Actions.aeApprove = async t => { closeModal(); await Actions.aeSet({ dataset: { id: t.dataset.id, s: 'Active' } }); };
const discountLabel = type => type === 'group' ? (SITE.groupDiscountLabel || 'Group of 6') : (SITE.referralDiscountLabel || 'Refer a friend');
const discountPct = type => type === 'group' ? (SITE.groupDiscount ?? 50) : (SITE.referralDiscount ?? 5);
/* A place's history: each change, when, by whom and why. */
function historyList(e) {
  const hs = (e.history || []).slice().reverse();
  if (!hs.length) return '';
  return h`<h3 class="h3s" style="margin-top:14px">History</h3><ol class="hist">${hs.map(x => h`<li><span class="small muted">${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span> <strong>${x.status}</strong>${x.detail ? h` <span class="small muted">· ${x.detail}</span>` : ''}${x.by ? h` <span class="small muted">· ${x.by}</span>` : ''}${x.reason ? h`<div class="small">“${x.reason}”</div>` : ''}</li>`)}</ol>`;
}
function o2oAdminPanel() {
  const all = (S.o2o || []).filter(x => childById(x.childId)).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  const open = all.filter(x => x.status === 'Requested'), past = all.filter(x => x.status !== 'Requested');
  if (!all.length) return '';
  const row = x => { const k = childById(x.childId), par = userById(x.parentId); return h`<div class="li"><div class="grow"><div class="t">${k.first} ${k.last} · ${subj(x.subject).name} (${levelName(x.level)}${x.board ? ', ' + x.board : ''})</div><div class="s">${pname(k.parentId)}${par && par.phone ? ' · ' + par.phone : ''} · ${money(x.pricePerLesson)}/lesson</div><div class="s">Free: ${o2oSummary(x.slots)}</div>${x.status === 'Arranged' && x.classId && classById(x.classId) ? h`<div class="s"><strong>${pname(classById(x.classId).teacherId)}</strong> · ${schedText(classById(x.classId)).short}</div>` : ''}${x.note ? h`<div class="s">Note: ${x.note}</div>` : ''}</div>${chip(x.status, x.status === 'Arranged' ? 'chip-green' : x.status === 'Requested' ? 'chip-yellow' : 'chip-grey')}${x.status === 'Requested' ? h`<button class="btn btn-primary btn-sm" data-act="o2oArrange" data-id="${x.id}">Arrange lesson</button><button class="btn btn-danger btn-sm" data-act="o2oSet" data-id="${x.id}" data-s="Declined">Decline</button>` : h`<button class="btn btn-ghost btn-sm" data-act="o2oRemove" data-id="${x.id}" title="Remove from this list (the arranged lesson is kept)">${ic('x')}Remove</button>`}</div>`; };
  return h`<section class="panel" style="margin-bottom:18px"><h2><span class="l">${ic('user')}One-to-one requests</span>${open.length ? chip(open.length + ' to arrange', 'chip-yellow') : ''}</h2>
    ${open.length ? h`<div class="list">${open.map(row)}</div>` : h`<p class="muted mb0">No requests waiting to be arranged.</p>`}
    ${past.length ? h`<div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap"><button class="link-btn" data-act="o2oPast">${UI.o2oPast ? 'Hide' : 'Show'} past requests (${past.length})</button>${UI.o2oPast ? h`<button class="btn btn-ghost btn-sm" data-act="o2oClearPast">${ic('trash')}Remove all past requests</button>` : ''}</div>${UI.o2oPast ? h`<div class="list" style="margin-top:8px">${past.map(row)}</div>` : ''}` : ''}</section>`;
}
Actions.o2oPast = () => { UI.o2oPast = !UI.o2oPast; render({ keepScroll: true }); };
async function o2oDelete(ids) {
  const live = (S.o2o || []).filter(x => ids.includes(x.id) && x.live).map(x => x.id);
  if (LIVE_BACKEND && live.length) { const r = await api('onetoone', { method: 'DELETE', body: { ids: live } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not remove — please try again.'); return false; } }
  S.o2o = (S.o2o || []).filter(x => !ids.includes(x.id)); save(); return true;
}
Actions.o2oRemove = async t => { if (await o2oDelete([t.dataset.id])) { toast('Removed from the list. Any arranged lesson is unchanged.'); render({ keepScroll: true }); } };
Actions.o2oClearPast = async () => { const ids = (S.o2o || []).filter(x => x.status !== 'Requested').map(x => x.id); if (await o2oDelete(ids)) { toast(`${plural(ids.length, 'past request')} removed. Arranged lessons are unchanged.`); render({ keepScroll: true }); } };
/* Arranging a one-to-one request turns it into a real lesson: a private class
   (capacity 1) with the chosen teacher and slot, and an enrolment for the child
   that follows the normal pay-first rule. Teacher, timetables and invoices then
   all work exactly as they do for group classes. */
const hh = n => String(n).padStart(2, '0') + ':00';
function nextOnOrAfter(iso, dow) { let d = iso; for (let i = 0; i < 7 && new Date(d + 'T12:00:00Z').getUTCDay() !== dow; i++) d = isoAdd(d, 1); return d; }
Actions.o2oArrange = t => {
  const x = (S.o2o || []).find(r => r.id === t.dataset.id), k = x && childById(x.childId); if (!x || !k) return;
  const teachers = realTeachers(), mine = tt => (String(tt.subjects || '').toLowerCase().includes(subj(x.subject).name.toLowerCase().slice(0, 5)) ? 0 : 1);
  if (!teachers.length) { toast('Add a teacher in Admin → Teachers first.'); return; }
  const freeN = tt => x.slots.filter(s => (tt.availability || []).includes(s)).length;
  teachers.sort((a, b) => mine(a) - mine(b) || freeN(b) - freeN(a) || a.name.localeCompare(b.name));
  openModal({ title: `Arrange ${subj(x.subject).name} for ${k.first}`, body: h`<p class="small muted">${pname(k.parentId)} is free: ${o2oSummary(x.slots)}. Pick a teacher and one of these times; it becomes a normal lesson and a first-payment invoice is sent.</p>
  <form data-form="o2oArrangeGo" data-id="${x.id}" novalidate><div class="form-grid">
    ${fld({ name: 'teacher', label: 'Teacher', type: 'select', req: 1, options: teachers.map(tt => { const free = x.slots.filter(s => (tt.availability || []).includes(s)); return [tt.id, tt.name + (mine(tt) === 0 ? ' · teaches this subject' : '') + (free.length ? ` · free at ${plural(free.length, 'of these times', 'of these times')}` : (tt.availability || []).length ? ' · not free at these times' : '')]; }), full: 1, hint: 'Teachers set when they\u2019re free in their Profile & Settings → Availability.' })}
    ${fld({ name: 'slot', label: `Lesson time (weekly, ${o2oLen()} minutes)`, type: 'select', req: 1, options: x.slots.map(s => { const [d, hr] = s.split('-').map(Number); return [s, `${DAYS[d]} ${o2oHourLabel(hr)}`]; }), full: 1 })}
    ${fld({ name: 'from', label: 'First lesson on or after', type: 'date', req: 1, value: isoAdd(todayISO(), 1) })}${fld({ name: 'until', label: 'Last lesson on or before', type: 'date', req: 1, value: S.term.end > todayISO() ? S.term.end : isoAdd(todayISO(), 84) })}
    ${fld({ name: 'fee', label: 'Fee (£/lesson)', type: 'number', req: 1, value: x.pricePerLesson != null ? x.pricePerLesson : levelPrice(x.level, 'one2one'), attrs: 'min="0" step="0.5"' })}${fld({ name: 'meeting', label: 'Meeting link (optional)', type: 'url', ph: 'https://…' })}
    ${fld({ name: 'note', label: 'Note for the parent (optional)', type: 'textarea', rows: 2, full: 1 })}</div>
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Arrange lesson</button></div></form>` });
};
Forms.o2oArrangeGo = async (f, v) => {
  const x = (S.o2o || []).find(r => r.id === f.dataset.id), k = x && childById(x.childId); if (!x || !k) return;
  const e = {}; if (!v.teacher) e.teacher = 'Choose a teacher.'; if (!v.slot) e.slot = 'Choose a time.'; if (!v.from) e.from = 'Choose a start date.'; if (!v.until || v.until < v.from) e.until = 'Choose an end date after the start.'; if (v.fee === '' || +v.fee < 0) e.fee = 'Enter a fee.';
  if (v.meeting && !/^https:\/\//i.test(v.meeting)) e.meeting = 'Enter a full link starting with https://'; if (!showErrors(f, e)) return;
  const [d, hr] = v.slot.split('-').map(Number), start = hh(hr), end = hhmm(Math.min(hr * 60 + o2oLen(), 23 * 60 + 59));
  const clash = S.classes.find(c => c.teacherId === v.teacher && c.status === 'Running' && (c.days || []).some(dd => dd.d === d && dd.start < end && dd.end > start) && c.startDate <= v.until && c.endDate >= v.from);
  if (clash) { toast(`${pname(v.teacher)} already teaches ${clsCourse(clash).title} at that time. Choose another teacher or time.`); return; }
  const lv = levelInfo(x.level), sys = lv ? lv.sys : k.sys;
  // A hidden course per subject/level/board holds the lesson, so it never appears on the public site.
  let co = S.courses.find(c => !c.active && c.title.startsWith('One-to-one') && c.subject === x.subject && c.level === x.level && (c.board || '') === (x.board || ''));
  if (!co) {
    const title = `One-to-one ${subj(x.subject).name} (${levelName(x.level)}${x.board ? ', ' + x.board : ''})`;
    const row = { id: uid('c'), slug: slugify(title) + '-' + Math.random().toString(36).slice(2, 5), title, sys, level: x.level, subject: x.subject, board: x.board || '', tier: '', desc: 'Private one-to-one lessons.', audience: `Students in ${lv ? lv.years.join(', ') : ''}.`, topics: topicsFor(x.subject, x.level), fee: +v.fee, trial: false, active: false, needs: 'A device with a camera and microphone, a stable internet connection, pen and paper.' };
    if (LIVE_BACKEND) { const r = await api('courses', { method: 'POST', body: row }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not create the lesson — please try again.'); return; } row.id = r.data.course.id; row.slug = r.data.course.slug; row.live = true; }
    S.courses.push(row); co = row;
  }
  const first = nextOnOrAfter(v.from, d);
  if (first > v.until) { toast('There is no lesson on that day between those dates.'); return; }
  const cls = { id: uid('cl'), courseId: co.id, teacherId: v.teacher, days: [{ d, start, end }], term: S.term.name, startDate: first, endDate: v.until, capacity: 1, meetingUrl: v.meeting || '', feeOverride: +v.fee, enrolOpen: false, status: 'Running', kind: 'o2o' };
  if (LIVE_BACKEND) { const r = await api('classes', { method: 'POST', body: cls }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not create the lesson — please try again.'); return; } cls.id = r.data.class.id; cls.live = true; }
  S.classes.push(cls);
  let enId = uid('en'), status = 'Active', invoice = false, freeL = false;
  if (LIVE_BACKEND) {
    const r = await api('enrolments', { method: 'POST', body: { childId: k.id, classId: cls.id, billingPeriod: 'month', awaitPayment: true } });
    if (!r.ok) { S.classes = S.classes.filter(c => c.id !== cls.id); await api('classes', { method: 'PATCH', body: { id: cls.id, status: 'Ended' } }); toast((r.data && r.data.error) || 'Could not enrol the child — please try again.'); return; }
    enId = r.data.enrolment.id; status = r.data.enrolment.status; invoice = !!r.data.invoice; freeL = !!r.data.freeLesson;
  }
  S.enrolments.push({ id: enId, childId: k.id, classId: cls.id, status, billingPeriod: 'month', created: todayISO(), live: LIVE_BACKEND });
  const note = (v.note || '').trim() || `${pname(v.teacher)}, ${DAYS[d]} ${o2oHourLabel(hr)} from ${fmtDate(first, 'dmy')}`;
  if (LIVE_BACKEND && x.live) { const r = await api('onetoone', { method: 'PATCH', body: { id: x.id, status: 'Arranged', note, classId: cls.id, enrolmentId: enId, teacherId: v.teacher } }); if (!r.ok) toast('Lesson created, but the request could not be marked arranged. Refresh and check.'); }
  Object.assign(x, { status: 'Arranged', note, classId: cls.id, enrolmentId: enId, teacherId: v.teacher });
  addNotif(k.parentId, 'Enrolments', k.id, `One-to-one ${subj(x.subject).name} for ${k.first} is arranged: ${note}.${freeL ? ' The first lesson is free — nothing to pay before it.' : status === 'Awaiting Payment' ? ' Pay the first invoice to confirm it.' : ''}`, status === 'Awaiting Payment' ? '/my-mea/payments' : '/my-mea/courses');
  save(); closeModal();
  if (invoice) await mirrorAllInvoices(me());
  toast(freeL ? 'Lesson arranged. The first lesson is free, so it is confirmed with nothing to pay first.' : status === 'Awaiting Payment' ? 'Lesson arranged. First-payment invoice sent to the parent.' : 'Lesson arranged.'); render({ keepScroll: true });
};
Actions.o2oSet = t => {
  const arr = t.dataset.s === 'Arranged';
  openModal({ title: arr ? 'Mark as arranged' : 'Decline request', body: h`<form data-form="o2oSetGo" data-id="${t.dataset.id}" data-s="${t.dataset.s}" novalidate>${fld({ name: 'note', label: arr ? 'Note for the parent (optional)' : 'Reason (optional)', type: 'textarea', rows: 3, value: '', hint: arr ? 'e.g. the agreed day and time.' : '', full: 1 })}<div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div></form>` });
};
Forms.o2oSetGo = async (f, v) => {
  const x = (S.o2o || []).find(r => r.id === f.dataset.id); if (!x) return; const note = (v.note || '').trim();
  if (LIVE_BACKEND && x.live) { const r = await api('onetoone', { method: 'PATCH', body: { id: x.id, status: f.dataset.s, note } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; } }
  x.status = f.dataset.s; x.note = note; save(); closeModal(); toast('Request updated.'); render({ keepScroll: true });
};
Actions.aeRefresh = async () => { toast('Checking for new requests…'); await syncCatalog(me()); await mirrorDirectory(me()); await Promise.all([mirrorEnrolments(me()), mirrorO2O()]); render({ keepScroll: true }); toast('Up to date.'); };
Actions.aeStatus = t => setQuery({ status: t.dataset.s });
Changes.aeSearch = el => { UI.aeq = el.value; render({ keepScroll: true }); };
Actions.aeSet = async t => {
  const e = S.enrolments.find(x => x.id === t.dataset.id), cl = classById(e.classId), co = clsCourse(cl), k = childById(e.childId), s = t.dataset.s;
  if (s === 'Active' && seatsLeft(cl) === 0 && e.status !== 'Pending Confirmation') { toast('This class is full. Increase the capacity first.'); return; }
  if (s === 'Active' && e.status === 'Pending Confirmation' && filledCount(cl) > cl.capacity) { toast('This class is over capacity.'); return; }
  let newStatus = s, invoice = null, freeL = false, reason = '';
  if (['Declined', 'Withdrawn', 'Completed', 'Cancelled'].includes(s)) {
    reason = await askReason({ title: s === 'Declined' ? `Decline ${k.first}'s request` : `Remove ${k.first} from ${co.title}`, intro: s === 'Declined' ? 'Tell the family why. It’s kept in the child’s history and sent to the family.' : 'Their place is freed up and they won’t be billed for this course from the next invoice run. The reason is kept in the child’s course history.', confirm: s === 'Declined' ? 'Decline' : 'Remove from course', danger: true });
    if (reason === null) return;
  }
  if (LIVE_BACKEND && e.live) {
    const r = await api('enrolments', { method: 'PATCH', body: { id: e.id, status: s, reason } });
    if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; }
    // Approving/offering a place ("Active") doesn't put the child straight on the roster
    // any more — the backend bills the first payment and hands back "Awaiting Payment"
    // instead, so reflect whatever status actually came back, not what was requested.
    newStatus = r.data.enrolment.status; invoice = r.data.invoice || null; freeL = !!r.data.freeLesson;
    Object.assign(e, { history: r.data.enrolment.history || e.history, endedOn: r.data.enrolment.endedOn || '', endReason: r.data.enrolment.endReason || '', activeFrom: r.data.enrolment.activeFrom || e.activeFrom, freeLessonApplied: !!r.data.enrolment.freeLessonApplied });
  }
  e.status = newStatus;
  const txt = freeL
    ? `${k.first}'s place in ${co.title} is confirmed. The first lesson is free, so there's nothing to pay before it.${invoice ? ` The invoice for the other lessons is due ${fmtDate(invoice.dueDate, 'dmy')}.` : ''}`
    : newStatus === 'Awaiting Payment'
    ? `${k.first}'s place in ${co.title} is reserved — pay the first invoice${invoice ? ` (due ${fmtDate(invoice.dueDate, 'dmy')})` : ''} to confirm it.`
    : newStatus === 'Active' ? `Enrolment confirmed: ${k.first} is now enrolled in ${co.title}.`
    : s === 'Declined' ? `Your enrolment request for ${co.title} (${k.first}) could not be accepted. Please contact support.`
    : `${k.first} has been withdrawn from ${co.title}.`;
  if (!k.synthetic) addNotif(k.parentId, 'Enrolments', k.id, txt, newStatus === 'Awaiting Payment' ? '/my-mea/payments' : '/my-mea/courses');
  save();
  if (freeL) { if (invoice) await mirrorAllInvoices(me()); toast(`Approved — first lesson free, so ${k.first} is enrolled now with nothing to pay first.`); }
  else if (invoice) { await mirrorAllInvoices(me()); toast('Approved — first-payment invoice sent to the parent.'); }
  else toast('Enrolment updated: ' + newStatus);
  render({ keepScroll: true });
};
/* Remove a child from one course, from their profile in Parents & Children. An active
   place (or one awaiting payment) is withdrawn; a request not yet approved is declined. */
Actions.childUnenrol = t => {
  const e = S.enrolments.find(x => x.id === t.dataset.id); if (!e) return;
  Actions.aeSet({ dataset: { id: e.id, s: ['Active', 'Awaiting Payment'].includes(e.status) ? 'Withdrawn' : 'Declined' } });
};
Actions.aeMove = t => {
  const e = S.enrolments.find(x => x.id === t.dataset.id), co = clsCourse(classById(e.classId)), opts = S.classes.filter(c => clsCourse(c).level === co.level && clsCourse(c).sys === co.sys && c.id !== e.classId);
  openModal({ title: 'Move to another class', body: h`<p>Choose a class at the same level.</p><div class="field"><label for="mv">New class</label><select class="sel" id="mv">${opts.map(c => h`<option value="${c.id}">${clsCourse(c).title} · ${schedText(c).short}</option>`)}</select></div><div class="field" style="margin-top:12px"><label for="mvr">Reason <span class="req">*</span></label><textarea class="inp" id="mvr" rows="2" placeholder="Kept in the child's course history"></textarea><div class="err" id="err_mvr" hidden></div></div>`, foot: h`<button class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" data-act="aeMoveGo" data-id="${e.id}">Move</button>` });
};
Actions.aeMoveGo = async t => {
  const e = S.enrolments.find(x => x.id === t.dataset.id), newClassId = $('#mv').value, reason = ($('#mvr').value || '').trim();
  if (!reason) { const er = $('#err_mvr'); if (er) { er.hidden = false; er.textContent = 'Please add a reason.'; } return; }
  if (LIVE_BACKEND && e.live) {
    const r = await api('enrolments', { method: 'PATCH', body: { id: e.id, classId: newClassId, reason } });
    if (!r.ok) { toast((r.data && r.data.error) || 'Could not move — please try again.'); return; }
    Object.assign(e, { history: r.data.enrolment.history || e.history, pastClassIds: r.data.enrolment.pastClassIds || e.pastClassIds });
  }
  e.classId = newClassId; save(); closeModal(); toast('Moved to the new class.'); render({ keepScroll: true });
};

/* ---- classes ---- */
const realTeachers = () => S.users.filter(x => x.role === 'teacher' && (!LIVE_BACKEND || x.live || !S.users.some(y => y.role === 'teacher' && y.live)));
const teacherOptions = () => [['', 'Not assigned yet'], ...realTeachers().sort((a, b) => a.name.localeCompare(b.name)).map(x => [x.id, x.name])];
const lenOf = x => Math.max(15, toMin(x.end) - toMin(x.start));
/* One form for creating and editing a class. Each weekly lesson has a day, a start time
   and a length (the end time is worked out from those). `preset.teacherId` pre-selects a
   teacher (used by "Add lesson" in Admin → Teachers). */
function classForm(cl, preset = {}) {
  const groupLen = +((SITE.lessonLength || {}).group) || 60;
  const c = cl || { courseId: (S.courses.find(x => x.active) || S.courses[0] || {}).id, teacherId: preset.teacherId || '', days: [{ d: 2, start: '17:00', end: hhmm(17 * 60 + groupLen) }], capacity: 8, meetingUrl: '', feeOverride: '', enrolOpen: true, status: 'Running' };
  const rows = c.days && c.days.length ? c.days : [{ d: 2, start: '17:00', end: hhmm(17 * 60 + groupLen) }];
  return h`<form data-form="classForm" data-id="${cl ? cl.id : ''}" data-back="${preset.back || ''}" novalidate><div class="form-grid">
    ${cl ? '' : fld({ name: 'course', label: 'Course', type: 'select', req: 1, value: c.courseId, options: S.courses.filter(x => x.active).map(x => [x.id, x.title]), full: 1 })}
    ${fld({ name: 'teacher', label: 'Teacher', type: 'select', value: c.teacherId || '', options: teacherOptions() })}${fld({ name: 'capacity', label: 'Capacity', type: 'number', req: 1, value: c.capacity, attrs: 'min="1" max="30"' })}</div>
    <fieldset class="fs"><legend>Weekly lessons</legend>${rows.map((x, i) => h`<div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-bottom:6px">${fld({ name: 'd_' + i, label: 'Day', type: 'select', value: x.d, options: [1, 2, 3, 4, 5, 6, 0].map(d => [d, DAYS[d]]) })}${fld({ name: 's_' + i, label: 'Start time', type: 'time', value: x.start })}${fld({ name: 'len_' + i, label: 'Length (minutes)', type: 'number', value: lenOf(x), attrs: 'min="15" max="240" step="5"' })}</div>`)}
    <input type="hidden" name="rows" value="${rows.length}"></fieldset>
    <div class="form-grid">${fld({ name: 'startDate', label: 'First lesson on or after', type: 'date', req: 1, value: c.startDate || S.term.start })}${fld({ name: 'endDate', label: 'Last lesson on or before', type: 'date', req: 1, value: c.endDate || S.term.end })}
    ${fld({ name: 'fee', label: 'Fee override (£/lesson)', type: 'number', value: c.feeOverride ?? '', hint: 'Leave blank to use the level price.', attrs: 'min="0" step="0.5"' })}${fld({ name: 'meeting', label: 'Class meeting link', type: 'url', value: c.meetingUrl, ph: 'https://…', hint: 'Zoom or Google Meet. Shown to enrolled families only.' })}
    ${fld({ name: 'status', label: 'Status', type: 'select', value: c.status, options: ['Running', 'Paused', 'Ended'] })}${fld({ name: 'open', label: 'Enrolment', type: 'select', value: c.enrolOpen ? 'open' : 'closed', options: [['open', 'Open'], ['closed', 'Closed']] })}</div>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">${cl ? 'Save class' : 'Create class'}</button></div></form>
    ${cl ? upcomingLessonsPanel(cl) : ''}${cl ? classPeoplePanel(cl) : ''}`;
}
/* Who's in a class now, who used to be (left, finished, or moved to another class), and
   its past teachers with the reason each was changed. */
const ENDED_ST = ['Completed', 'Withdrawn', 'Cancelled', 'Declined'];
function pastStudentsOf(classIds) {
  const ids = new Set(classIds);
  return S.enrolments.filter(e => (ids.has(e.classId) && ENDED_ST.includes(e.status) && e.status !== 'Declined') || (e.pastClassIds || []).some(c => ids.has(c))).filter(e => childById(e.childId) && classById(e.classId));
}
function pastLine(e, classIds) {
  const k = childById(e.childId), moved = !classIds.includes(e.classId);
  return h`<div class="li"><div class="grow"><div class="t"><a href="#/admin/families/child/${k.id}">${k.first} ${k.last}</a> <span class="small muted">${k.stage}</span></div><div class="s">${moved ? `Moved to ${clsCourse(classById(e.classId)).title} (${schedText(classById(e.classId)).short})` : `${e.status}${e.endedOn ? ' ' + fmtDate(e.endedOn, 'dmy') : ''}`}${e.endReason && !moved ? ' · ' + e.endReason : ''}</div></div><button type="button" class="btn btn-ghost btn-sm" data-act="aeDetails" data-id="${e.id}">History</button></div>`;
}
function classPeoplePanel(cl) {
  const now = S.enrolments.filter(e => e.classId === cl.id && ['Active', 'Awaiting Payment'].includes(e.status) && childById(e.childId)), past = pastStudentsOf([cl.id]), th = (cl.teacherHistory || []).slice().reverse();
  return h`<fieldset class="fs"><legend>Students &amp; history</legend>
    <h3 class="h3s">Current students (${now.length})</h3>${now.length ? h`<div class="list">${now.map(e => { const k = childById(e.childId); return h`<div class="li"><div class="grow"><div class="t"><a href="#/admin/families/child/${k.id}">${k.first} ${k.last}</a> <span class="small muted">${k.stage}</span></div><div class="s">${e.status}${e.activeFrom ? ' since ' + fmtDate(e.activeFrom, 'dmy') : ''}${e.leaveOn ? ' · leaving after ' + fmtDate(e.leaveOn, 'dmy') : ''}</div></div></div>`; })}</div>` : h`<p class="muted small">No students yet.</p>`}
    <h3 class="h3s" style="margin-top:12px">Past students (${past.length})</h3>${past.length ? h`<div class="list">${past.map(e => pastLine(e, [cl.id]))}</div>` : h`<p class="muted small">None yet.</p>`}
    ${th.length ? h`<h3 class="h3s" style="margin-top:12px">Teacher changes</h3><ol class="hist">${th.map(x => h`<li><span class="small muted">${new Date(x.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span> ${x.from ? pname(x.from) : 'No teacher'} → <strong>${x.to ? pname(x.to) : 'no teacher'}</strong>${x.by ? h` <span class="small muted">· ${x.by}</span>` : ''}${x.reason ? h`<div class="small">“${x.reason}”</div>` : ''}</li>`)}</ol>` : ''}</fieldset>`;
}
/* Cancel a single lesson (holiday, teacher ill…): it disappears from timetables, invoices
   and pay, and the families and teacher are told. Cancelled lessons can be restored. */
function upcomingLessonsPanel(cl) {
  const list = classSessions(cl, isoAdd(todayISO(), -7), isoAdd(todayISO(), 70), { withCancelled: true }).slice(0, 12);
  if (!list.length) return '';
  return h`<fieldset class="fs"><legend>Cancel a single lesson</legend><div class="list">${list.map(s => { const c = (cl.cancelled || []).find(x => x.date === s.date), hol = isHoliday(s.date); return h`<div class="li"><div class="grow"><div class="t">${fmtDate(s.date, 'long')}</div><div class="s">${fmtRange(s.start, s.end)}${c ? ` · Cancelled${c.reason ? ': ' + c.reason : ''}` : hol ? ' · Holiday' : ''}</div></div>${hol ? chip('Holiday', 'chip-grey') : c ? h`<button type="button" class="btn btn-outline btn-sm" data-act="lessonRestore" data-id="${cl.id}" data-d="${s.date}">Restore</button>` : h`<button type="button" class="btn btn-danger btn-sm" data-act="lessonCancel" data-id="${cl.id}" data-d="${s.date}">Cancel lesson</button>`}</div>`; })}</div></fieldset>`;
}
Actions.lessonCancel = t => {
  const cl = classById(t.dataset.id), d = t.dataset.d;
  openModal({ title: 'Cancel this lesson', body: h`<p><strong>${clsCourse(cl).title}</strong> on <strong>${fmtDate(d, 'long')}</strong>. Families in the class and the teacher will be emailed, and it won't be charged for or counted in pay.</p><form data-form="lessonCancelGo" data-id="${cl.id}" data-d="${d}" novalidate>${fld({ name: 'reason', label: 'Reason (shown to families, optional)', ph: 'e.g. Teacher unwell' })}<div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="acEdit" data-id="${cl.id}">Back</button><button class="btn btn-danger" type="submit">Cancel lesson</button></div></form>` });
};
Forms.lessonCancelGo = async (f, v) => {
  const cl = classById(f.dataset.id), d = f.dataset.d;
  if (LIVE_BACKEND && cl.live) { const r = await api('classes', { method: 'PATCH', body: { id: cl.id, cancelLesson: { date: d, reason: v.reason } } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not cancel — please try again.'); return; } Object.assign(cl, r.data.class); toast(`Lesson cancelled. ${plural(r.data.families || 0, 'family', 'families')} told.`); }
  else { cl.cancelled = [...(cl.cancelled || []), { date: d, reason: v.reason }]; toast('Lesson cancelled.'); }
  save(); openModal({ title: 'Edit class', body: classForm(cl) }); render({ keepScroll: true });
};
Actions.lessonRestore = async t => {
  const cl = classById(t.dataset.id), d = t.dataset.d;
  if (LIVE_BACKEND && cl.live) { const r = await api('classes', { method: 'PATCH', body: { id: cl.id, restoreLesson: d } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not restore — please try again.'); return; } Object.assign(cl, r.data.class); }
  else cl.cancelled = (cl.cancelled || []).filter(x => x.date !== d);
  save(); toast('Lesson restored.'); openModal({ title: 'Edit class', body: classForm(cl) }); render({ keepScroll: true });
};
const unknownTeacherClasses = () => S.classes.filter(c => c.teacherId && !userById(c.teacherId));
function classesListTab() {
  const term = (UI.acq || '').toLowerCase(), list = S.classes.filter(c => !term || (clsCourse(c).title + ' ' + teacherName(c)).toLowerCase().includes(term));
  const noT = S.classes.filter(c => teacherOf(c).missing && c.status === 'Running').length, unknown = unknownTeacherClasses().length, min = +SITE.minStudents || 1;
  return h`${unknown && LIVE_BACKEND ? h`<div class="alert alert-warn" style="margin-bottom:14px">${ic('alert-triangle')}<span><strong>${plural(unknown, 'class is', 'classes are')} still assigned to sample teachers</strong> that don't exist. Clear them so you can assign real teachers. <button class="btn btn-outline btn-sm" data-act="acClearSample">Clear sample teachers</button></span></div>` : ''}
  ${noT ? h`<div class="alert alert-info" style="margin-bottom:14px">${ic('info')}<span>${plural(noT, 'running class has', 'running classes have')} no teacher yet. Families see "Teacher to be confirmed".</span></div>` : ''}
  <div class="toolbar">${searchBox('acq', UI.acq, 'acSearch', 'Search class or teacher')}<div class="grow"></div><button class="btn btn-outline" data-act="acRollover">${ic('calendar')}Start a new term</button><button class="btn btn-pink" data-act="acNew">${ic('plus')}New class</button></div>
  ${tableHTML(['Course', 'Teacher', 'Schedule', 'Length', 'Seats', 'Enrolment', ''], list.map(c => { const a = avail(c), o2o = isO2OClass(c), shown = teacherCanSee(c); return h`<tr>${td('Course', h`<strong>${clsCourse(c).title}</strong>${o2o ? h` ${chip('1:1', 'chip-purple')}` : ''}`)}${td('Teacher', teacherOf(c).missing ? chip('Not assigned', 'chip-yellow') : h`${teacherName(c)}${!shown ? h`<br><span class="small muted">Hidden from teacher until ${plural(min, 'student')} enrol</span>` : ''}`)}${td('Schedule', schedText(c).short)}${td('Length', Math.round(classMinutes(c)) + ' min')}${td('Seats', `${filledCount(c)} / ${c.capacity}`)}${td('Enrolment', chip(a.label, a.cls, a.icon))}${td('', h`<button class="btn btn-outline btn-sm" data-act="acEdit" data-id="${c.id}">Edit</button>`, 'act')}</tr>`; }), { empty: 'No classes match.' })}`;
}
function classSettingsTab() {
  const L = SITE.lessonLength || {}, nO2O = S.classes.filter(isO2OClass).length, nGrp = S.classes.length - nO2O;
  return h`<div class="stack"><section class="panel"><h2><span class="l">${ic('clock')}Lesson length</span></h2><p class="muted">The length used for new lessons. "Apply" also changes every existing lesson of that type at once: each keeps its start time and its end time moves. You can still change a single class in its Edit form.</p>
    <div class="grid g2"><form data-form="bulkLen" data-kind="group" novalidate class="stack">${fld({ name: 'len', label: 'Group lessons (minutes)', type: 'number', req: 1, value: +L.group || 60, attrs: 'min="15" max="240" step="5"' })}<button class="btn btn-primary" type="submit">Apply to all ${plural(nGrp, 'group class', 'group classes')}</button></form>
    <form data-form="bulkLen" data-kind="o2o" novalidate class="stack">${fld({ name: 'len', label: 'One-to-one lessons (minutes)', type: 'number', req: 1, value: +L.o2o || 60, attrs: 'min="15" max="240" step="5"' })}<button class="btn btn-primary" type="submit">Apply to all ${plural(nO2O, 'one-to-one lesson')}</button></form></div></section>
  <section class="panel"><h2><span class="l">${ic('calendar')}Holidays</span></h2><p class="muted">No lessons on these dates: they're left off every timetable, invoice and teacher's pay. To cancel just one class's lesson instead, use Edit on that class.</p>
    ${(SITE.holidays || []).length ? h`<div class="list" style="margin-bottom:12px">${[...SITE.holidays].sort((a, b) => a.from.localeCompare(b.from)).map(x => h`<div class="li"><div class="grow"><div class="t">${x.name}</div><div class="s">${fmtDate(x.from, 'dmy')}${x.to && x.to !== x.from ? ' – ' + fmtDate(x.to, 'dmy') : ''}</div></div><button class="btn btn-outline btn-sm" data-act="holDel" data-f="${x.from}" data-n="${x.name}">Remove</button></div>`)}</div>` : raw('<p class="muted">No holidays set.</p>')}
    <form data-form="holAdd" class="form-grid" novalidate>${fld({ name: 'name', label: 'Name', req: 1, ph: 'e.g. Christmas break' })}${fld({ name: 'from', label: 'From', type: 'date', req: 1 })}${fld({ name: 'to', label: 'To (inclusive)', type: 'date', req: 1 })}<div><button class="btn btn-primary" type="submit" style="margin-top:22px">Add holiday</button></div></form></section>
  <section class="panel"><h2><span class="l">${ic('users')}When teachers see a group class</span></h2><p class="muted">A group class stays hidden from its teacher (their dashboard, timetable and class list) until this many students have an active place. One-to-one lessons always show.</p>
    <form data-form="minStudents" novalidate class="row" style="align-items:flex-end">${fld({ name: 'min', label: 'Minimum students', type: 'number', req: 1, value: +SITE.minStudents || 2, attrs: 'min="1" max="30"' })}<button class="btn btn-primary" type="submit">Save</button></form></section></div>`;
}
function o2oTimesTab() {
  const on = new Set(UI.o2oDraft || SITE.o2oSlots || []);
  return h`<section class="panel"><h2><span class="l">${ic('user')}One-to-one times</span></h2><p class="muted">Tick every weekly time families may choose for one-to-one lessons. Only the times ticked here appear on the parent's request form. Each lesson lasts ${o2oLen()} minutes (change that in Lesson settings).</p>
    <div class="row" style="gap:8px;margin-bottom:10px"><button class="btn btn-outline btn-sm" data-act="o2oGridAll" data-v="1">Tick all</button><button class="btn btn-outline btn-sm" data-act="o2oGridAll" data-v="0">Clear all</button><span class="small muted" id="o2oCount">${plural(on.size, 'time')} ticked</span></div>
    <div style="overflow:auto;max-height:520px"><table class="tbl o2o-grid"><thead><tr><th>Time</th>${O2O_DAYS_ALL.map(d => h`<th><button type="button" class="link-btn" data-act="o2oGridDay" data-d="${d}" title="Tick or clear every time on ${DAYS[d]}">${DS[d]}</button></th>`)}</tr></thead>
      <tbody>${O2O_HOURS_ALL.map(hr => h`<tr><th scope="row">${fmtTime(hhmm(hr * 60))}</th>${O2O_DAYS_ALL.map(d => { const k = d + '-' + hr; return h`<td><input type="checkbox" data-on="o2oGridSlot" data-k="${k}" ${on.has(k) ? raw('checked') : ''} aria-label="${DAYS[d]} ${fmtTime(hhmm(hr * 60))}"></td>`; })}</tr>`)}</tbody></table></div>
    <div class="row" style="margin-top:14px"><button class="btn btn-primary" data-act="o2oGridSave">Save one-to-one times</button><button class="btn btn-ghost" data-act="o2oGridReset" id="o2oUndo" style="${UI.o2oDraft ? '' : 'display:none'}">Undo changes</button></div></section>`;
}
R('/admin/classes', (p, q, u) => {
  const tab = ['settings', 'o2o'].includes(q.tab) ? q.tab : 'list';
  const tabs = [['list', 'Classes'], ['settings', 'Lesson settings'], ['o2o', 'One-to-one times']];
  return adminPage('Classes', 'calendar', 'A class is a scheduled delivery of a course. Changes here update the public timetable and every family timetable.', h`<div class="tabs">${tabs.map(([id, l]) => h`<a href="#/admin/classes${id === 'list' ? '' : qs({ tab: id })}" ${tab === id ? raw('aria-current="page"') : ''}>${l}</a>`)}</div>
  ${tab === 'settings' ? classSettingsTab() : tab === 'o2o' ? o2oTimesTab() : classesListTab()}`);
}, AR);
Changes.acSearch = el => { UI.acq = el.value; render({ keepScroll: true }); };
Actions.acNew = () => openModal({ title: 'New class', body: classForm(null) });
Actions.acEdit = t => openModal({ title: 'Edit class', body: classForm(classById(t.dataset.id)) });
Forms.classForm = async (f, v) => {
  const e = {}; if (!v.capacity || +v.capacity < 1) e.capacity = 'Enter a capacity of at least 1.'; if (v.meeting && !/^https:\/\//i.test(v.meeting)) e.meeting = 'Enter a full link starting with https://';
  const days = [];
  for (let i = 0; i < +v.rows; i++) {
    const len = Math.round(+v['len_' + i]);
    if (!/^\d{2}:\d{2}$/.test(v['s_' + i] || '')) { e['s_' + i] = 'Choose a start time.'; continue; }
    if (!(len >= 15 && len <= 240)) { e['len_' + i] = 'Between 15 and 240 minutes.'; continue; }
    const end = Math.min(toMin(v['s_' + i]) + len, 23 * 60 + 59);
    days.push({ d: +v['d_' + i], start: v['s_' + i], end: hhmm(end) });
  }
  if (!f.dataset.id && !v.course) e.course = 'Choose a course.';
  if (!v.startDate) e.startDate = 'Choose a start date.'; if (!v.endDate || v.endDate < v.startDate) e.endDate = 'Choose an end date after the start.';
  if (!showErrors(f, e)) return;
  if (f.dataset.id) {
    const c = classById(f.dataset.id), patch = { teacherId: v.teacher, capacity: +v.capacity, days, startDate: v.startDate, endDate: v.endDate, feeOverride: v.fee === '' ? null : +v.fee, meetingUrl: v.meeting, status: v.status, enrolOpen: v.open === 'open' };
    let reason = '';
    if (c.teacherId && v.teacher !== c.teacherId) {   // swapping the teacher needs a reason (kept on the class)
      reason = await askReason({ title: 'Why is the teacher changing?', intro: `${pname(c.teacherId)} → ${v.teacher ? pname(v.teacher) : 'no teacher'}. Kept in the class history.`, confirm: 'Save class' });
      if (reason === null) return;
    }
    if (LIVE_BACKEND && c.live) { const r = await api('classes', { method: 'PATCH', body: { id: c.id, ...patch, reason } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } patch.teacherHistory = r.data.class.teacherHistory || c.teacherHistory; }
    Object.assign(c, patch);
  } else {
    const row = { id: uid('cl'), courseId: v.course, teacherId: v.teacher, days, term: S.term.name, startDate: v.startDate, endDate: v.endDate, capacity: +v.capacity, meetingUrl: v.meeting, feeOverride: v.fee === '' ? null : +v.fee, enrolOpen: v.open === 'open', status: v.status };
    if (LIVE_BACKEND) { const r = await api('classes', { method: 'POST', body: row }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } row.id = r.data.class.id; row.live = true; }
    S.classes.push(row);
  }
  save(); closeModal(); toast(f.dataset.id ? 'Class saved. Timetables now show the change.' : `Class created${v.teacher ? ' for ' + pname(v.teacher) : ''}.`);
  if (f.dataset.back) { Actions.atView({ dataset: { id: f.dataset.back } }); }
  render({ keepScroll: true });
};
/* New term: copy every running group class into new dates (same course, teacher, times,
   size and price), optionally moving the current students across. */
Actions.acRollover = () => {
  const running = S.classes.filter(c => c.status === 'Running' && !isO2OClass(c));
  const start = isoAdd(S.term.end > todayISO() ? S.term.end : todayISO(), 7);
  openModal({ title: 'Start a new term', body: h`<p class="muted">Copies the ${plural(running.length, 'running group class', 'running group classes')} into the new term's dates. One-to-one lessons aren't copied (change their dates in Edit).</p><form data-form="rolloverGo" novalidate><div class="form-grid">${fld({ name: 'name', label: 'Term name', req: 1, value: '', ph: 'e.g. Spring Term 2027', full: 1 })}${fld({ name: 'start', label: 'First day', type: 'date', req: 1, value: start })}${fld({ name: 'end', label: 'Last day', type: 'date', req: 1, value: isoAdd(start, 15 * 7 - 3) })}</div>
    <div style="margin-top:10px">${chk('move', "Move each class's current students into the new class (their old place is marked Completed). Leave unticked to start every class empty.", true)}</div>
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Copy ${plural(running.length, 'class', 'classes')}</button></div></form>` });
};
Forms.rolloverGo = async (f, v) => {
  const e = {}; if (!v.name) e.name = 'Name the term.'; if (!v.start) e.start = 'Choose the first day.'; if (!v.end || v.end <= v.start) e.end = 'Choose a last day after the first.'; if (!showErrors(f, e)) return;
  if (!LIVE_BACKEND) { toast('Connect the live backend to start a new term.'); return; }
  const r = await api('classes', { method: 'POST', body: { rollover: { name: v.name, start: v.start, end: v.end, moveStudents: !!v.move } } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not copy the classes — please try again.'); return; }
  closeModal(); toast(`${plural(r.data.created, 'class', 'classes')} copied into ${v.name}${v.move ? `, ${plural(r.data.moved, 'student')} moved across` : ''}.`);
  await Promise.all([syncCatalog(me()), mirrorEnrolments(me())]); render({ keepScroll: true });
};
Actions.acClearSample = async () => {
  if (LIVE_BACKEND) { const r = await api('classes', { method: 'POST', body: { clearUnknownTeachers: true } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; } }
  unknownTeacherClasses().forEach(c => { c.teacherId = ''; }); save(); toast('Sample teachers cleared. Assign real teachers with Edit.'); render({ keepScroll: true });
};
/* settings shared with the server (Admin → Classes → Lesson settings / One-to-one times) */
async function saveSettings(patch, okMsg) {
  if (LIVE_BACKEND) { const r = await api('pricing', { method: 'POST', body: patch }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return false; } Object.assign(patch, pick(r.data.pricing, Object.keys(patch))); }
  S.settings = { ...S.settings, ...patch }; applySiteSettings(); save(); if (okMsg) toast(okMsg); render({ keepScroll: true }); return true;
}
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o && o[k] !== undefined).map(k => [k, o[k]]));
Forms.bulkLen = async (f, v) => {
  const kind = f.dataset.kind, len = Math.round(+v.len);
  if (!showErrors(f, len >= 15 && len <= 240 ? {} : { len: 'Choose a length between 15 and 240 minutes.' })) return;
  const targets = S.classes.filter(c => (kind === 'o2o') === isO2OClass(c));
  if (LIVE_BACKEND) { const r = await api('classes', { method: 'POST', body: { bulkLength: len, kind } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; } }
  targets.forEach(c => { c.days = c.days.map(d => ({ ...d, end: hhmm(Math.min(toMin(d.start) + len, 23 * 60 + 59)) })); });
  await saveSettings({ lessonLength: { ...(SITE.lessonLength || {}), [kind]: len } }, `${kind === 'o2o' ? 'One-to-one' : 'Group'} lessons are now ${len} minutes (${plural(targets.length, 'class', 'classes')} updated).`);
};
Forms.holAdd = async (f, v) => {
  const e = {}; if (!v.name) e.name = 'Name it.'; if (!v.from) e.from = 'Choose a start date.'; if (!v.to || v.to < v.from) e.to = 'Choose an end on or after the start.'; if (!showErrors(f, e)) return;
  await saveSettings({ holidays: [...(SITE.holidays || []), { from: v.from, to: v.to, name: v.name }] }, `${v.name} added. No lessons, charges or pay on those dates.`);
};
Actions.holDel = async t => { await saveSettings({ holidays: (SITE.holidays || []).filter(x => !(x.from === t.dataset.f && x.name === t.dataset.n)) }, 'Holiday removed.'); };
Forms.minStudents = async (f, v) => {
  const n = Math.round(+v.min); if (!showErrors(f, n >= 1 && n <= 30 ? {} : { min: 'Enter a number from 1 to 30.' })) return;
  await saveSettings({ minStudents: n }, `Saved. Teachers now see a group class once ${plural(n, 'student is', 'students are')} enrolled.`);
};
/* Ticking a time only updates the draft and the count — no full redraw, so the grid
   keeps its scroll position while you tick down a column. */
Changes.o2oGridSlot = el => { const set = new Set(UI.o2oDraft || SITE.o2oSlots || []); if (el.checked) set.add(el.dataset.k); else set.delete(el.dataset.k); UI.o2oDraft = [...set]; const c = $('#o2oCount'); if (c) c.textContent = plural(set.size, 'time') + ' ticked'; const un = $('#o2oUndo'); if (un) un.style.display = ''; };
Actions.o2oGridAll = t => { UI.o2oDraft = t.dataset.v === '1' ? O2O_DAYS_ALL.flatMap(d => O2O_HOURS_ALL.map(hr => d + '-' + hr)) : []; render({ keepScroll: true }); };
Actions.o2oGridDay = t => { const d = t.dataset.d, set = new Set(UI.o2oDraft || SITE.o2oSlots || []), keys = O2O_HOURS_ALL.map(hr => d + '-' + hr), all = keys.every(k => set.has(k)); keys.forEach(k => all ? set.delete(k) : set.add(k)); UI.o2oDraft = [...set]; render({ keepScroll: true }); };
Actions.o2oGridReset = () => { UI.o2oDraft = null; render({ keepScroll: true }); };
Actions.o2oGridSave = async () => { const slots = UI.o2oDraft || SITE.o2oSlots || []; if (await saveSettings({ o2oSlots: slots }, `Saved. Families can now choose from ${plural(slots.length, 'time')}.`)) UI.o2oDraft = null; render({ keepScroll: true }); };

/* ---- courses ---- */
function courseForm(c) {
  const x = c || { title: '', sys: 'eng', level: 'gcse', subject: 'maths', board: '', tier: '', fee: 150, desc: '', active: true };
  return h`<form data-form="courseForm" data-id="${c ? c.id : ''}" novalidate><div class="form-grid">${fld({ name: 'title', label: 'Course title', req: 1, value: x.title, full: 1 })}
    ${c ? '' : h`${fld({ name: 'sys', label: 'Education system', type: 'select', value: x.sys, options: Object.values(SYS).map(s => [s.id, s.short]) })}${fld({ name: 'level', label: 'Level', type: 'select', value: x.level, options: Object.values(SYS).flatMap(s => s.levels.map(l => [l.id, `${l.name} (${s.id === 'sco' ? 'Scotland' : 'England/Wales/NI'})`])) })}${fld({ name: 'subject', label: 'Subject', type: 'select', value: x.subject, options: SUBJECTS.map(s => [s.id, s.name]) })}`}${fld({ name: 'board', label: 'Exam board', value: x.board, hint: 'e.g. AQA, Edexcel, OCR, SQA. Leave blank if not applicable.' })}
    ${fld({ name: 'active', label: 'Visibility', type: 'select', value: x.active ? '1' : '0', options: [['1', 'Active (public)'], ['0', 'Hidden']] })}${fld({ name: 'desc', label: 'Public description', type: 'textarea', rows: 3, value: x.desc, full: 1 })}</div>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save course</button></div></form>`;
}
function levelPricesPanel() {
  return h`<section class="panel" style="margin-bottom:22px"><h2><span class="l">${ic('credit-card')}Lesson prices by level</span></h2><p class="muted">One price per level, per lesson. It applies to every course at that level. Group and one-to-one are priced separately. A class can still have its own price set in Classes.</p>
  <form data-form="levelPrices" novalidate>${Object.values(SYS).map(s => h`<h3 style="font-size:1rem;margin-top:14px">${s.short}</h3><div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Level</th><th>Group (£/lesson)</th><th>One-to-one (£/lesson)</th></tr></thead><tbody>${s.levels.map(l => h`<tr><th scope="row">${l.name}</th><td><input class="inp" type="number" min="0" step="0.5" name="g_${l.id}" value="${levelPrice(l.id, 'group')}" aria-label="${l.name} group price" style="max-width:110px"></td><td><input class="inp" type="number" min="0" step="0.5" name="o_${l.id}" value="${levelPrice(l.id, 'one2one')}" aria-label="${l.name} one-to-one price" style="max-width:110px"></td></tr>`)}</tbody></table></div>`)}
  <div class="row" style="margin-top:14px"><button class="btn btn-primary" type="submit">Save prices</button></div></form></section>`;
}
Forms.levelPrices = async (f, v) => {
  const lp = {}; for (const s of Object.values(SYS)) for (const l of s.levels) { const g = +v['g_' + l.id], o = +v['o_' + l.id]; if (!(g >= 0) || !(o >= 0)) { toast('Prices must be 0 or more.'); return; } lp[l.id] = { group: g, one2one: o }; }
  if (LIVE_BACKEND) { const r = await api('pricing', { method: 'POST', body: { levelPrices: lp } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save prices — please try again.'); return; } lp && Object.assign(lp, r.data.pricing.levelPrices); }
  S.settings = { ...S.settings, levelPrices: { ...(S.settings.levelPrices || {}), ...lp } }; applySiteSettings(); save(); toast('Prices saved.'); render({ keepScroll: true });
};
function missingPriceLevels() {
  const used = [...new Set(S.courses.filter(c => c.active).map(c => c.level))], lp = SITE.levelPrices || {};
  return used.filter(l => !lp[l] || lp[l].group == null || lp[l].one2one == null).map(levelName);
}
R('/admin/courses', (p, q, u) => adminPage('Courses', 'book-open', 'The course catalogue: what MEA offers', h`${missingPriceLevels().length ? h`<div class="alert alert-warn" style="margin-bottom:16px">${ic('alert-triangle')}<span><strong>Prices not set for:</strong> ${missingPriceLevels().join(', ')}. Families are shown the course's default fee for these (one-to-one at double) until you save a price below.</span></div>` : ''}${levelPricesPanel()}<div class="toolbar"><div class="grow"></div><button class="btn btn-pink" data-act="coNew">${ic('plus')}New course</button></div>
  ${tableHTML(['Course', 'System', 'Level', 'Fee', 'Visibility', ''], S.courses.map(c => h`<tr>${td('Course', h`<strong>${c.title}</strong>${c.board ? h`<br><span class="small muted">${c.board}</span>` : ''}`)}${td('System', SYS[c.sys].short)}${td('Level', levelName(c.level))}${td('Fee', money(levelPrice(c.level, 'group')) + ' / lesson')}${td('Visibility', chip(c.active ? 'Active' : 'Hidden', c.active ? 'chip-green' : 'chip-grey'))}${td('', h`<button class="btn btn-outline btn-sm" data-act="coEdit" data-id="${c.id}">Edit</button>`, 'act')}</tr>`))}
  <section class="panel" style="margin-top:22px"><h2><span class="l">${ic('settings')}Levels and subjects offered</span></h2><p class="muted">Switch off anything MEA is not currently teaching. It disappears from the public site and Course Finder.</p><div class="grid g2"><div>${Object.values(SYS).map(s => h`<h3 style="font-size:1rem">${s.short}</h3>${s.levels.map(l => h`<label class="check" style="padding:6px 0"><input type="checkbox" data-on="toggleOff" data-kind="levels" data-id="${l.id}" ${isOff('levels', l.id) ? '' : raw('checked')}><span>${l.name}</span></label>`)}`)}</div><div><h3 style="font-size:1rem">Subjects</h3>${SUBJECTS.map(s => h`<label class="check" style="padding:6px 0"><input type="checkbox" data-on="toggleOff" data-kind="subjects" data-id="${s.id}" ${isOff('subjects', s.id) ? '' : raw('checked')}><span>${s.name}</span></label>`)}</div></div></section>`), AR);
Changes.toggleOff = async el => { const off = { levels: [...S.off.levels], subjects: [...S.off.subjects] }, a = off[el.dataset.kind], id = el.dataset.id, i = a.indexOf(id); if (el.checked && i >= 0) a.splice(i, 1); if (!el.checked && i < 0) a.push(id); await saveSitePart({ off }, 'Saved. The public site has been updated for everyone.'); };
Actions.coNew = () => openModal({ title: 'New course', body: courseForm(null) });
Actions.coEdit = t => openModal({ title: 'Edit course', body: courseForm(courseById(t.dataset.id)) });
Forms.courseForm = async (f, v) => {
  const e = {}; if (!v.title) e.title = 'Enter a course title.'; if (!showErrors(f, e)) return;
  if (f.dataset.id) {
    const patch = { title: v.title, desc: v.desc, board: String(v.board || '').trim(), active: v.active === '1' };
    if (LIVE_BACKEND) { const r = await api('courses', { method: 'PATCH', body: { id: f.dataset.id, ...patch } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } }
    Object.assign(courseById(f.dataset.id), patch);
  } else {
    const lv = levelInfo(v.level);
    const row = { id: uid('c'), slug: slugify(v.title) + '-' + Math.random().toString(36).slice(2, 5), title: v.title, sys: lv.sys, level: v.level, subject: v.subject, board: v.board, tier: '', desc: v.desc || 'Course description coming soon.', audience: `Students in ${lv.years.join(', ')} (ages ${lv.ages}).`, topics: topicsFor(v.subject, v.level), fee: levelPrice(v.level, 'group'), trial: false, active: v.active === '1', needs: 'A device with a camera and microphone, a stable internet connection, pen and paper.' };
    if (LIVE_BACKEND) { const r = await api('courses', { method: 'POST', body: row }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } row.id = r.data.course.id; row.slug = r.data.course.slug; }
    S.courses.push(row);
  }
  save(); closeModal(); toast('Course saved.'); render({ keepScroll: true });
};

/* ---- teachers ---- */
/* Subjects and levels are ticked from fixed lists (more than one of each allowed);
   qualifications stay a plain text field. */
const ALL_SUBJECT_NAMES = () => SUBJECTS.map(s => s.name);
const ALL_LEVEL_NAMES = () => [...new Set(Object.values(SYS).flatMap(s => s.levels.map(l => l.name)))];
function checkGroup(o) {
  const sel = new Set(String(o.value || '').split(',').map(x => x.trim()).filter(Boolean));
  return h`<fieldset class="fs full"><legend>${o.label}</legend><div class="chk-grid">${o.options.map((v, i) => h`<label class="check"><input type="checkbox" name="${o.name}__${i}" data-val="${v}" ${sel.has(v) ? raw('checked') : ''}><span>${v}</span></label>`)}</div>${o.hint ? h`<div class="hint">${o.hint}</div>` : ''}<div class="err" id="err_${o.name}" aria-live="polite" hidden></div></fieldset>`;
}
const checkedVals = (f, name) => [...f.querySelectorAll(`input[type=checkbox][name^="${name}__"]`)].filter(x => x.checked).map(x => x.dataset.val).join(', ');
function teacherForm(t) {
  return h`<form data-form="teacherForm" data-id="${t ? t.id : ''}" novalidate><div class="form-grid">
    ${t ? '' : h`${fld({ name: 'name', label: 'Full name', req: 1, full: 1 })}${fld({ name: 'email', label: 'Email address', type: 'email', req: 1 })}${fld({ name: 'password', label: 'Password', type: 'password', req: 1, hint: 'At least 8 characters, including a number. Share this with the teacher yourself — there is no self-service sign-up for staff.' })}`}
    ${checkGroup({ name: 'subjects', label: 'Subjects taught', value: t ? t.subjects : '', options: ALL_SUBJECT_NAMES(), hint: 'Tick every subject this teacher teaches.' })}
    ${checkGroup({ name: 'levels', label: 'Levels taught', value: t ? t.levels : '', options: ALL_LEVEL_NAMES(), hint: 'Tick every level this teacher teaches.' })}
    ${fld({ name: 'qual', label: 'Qualifications', value: t ? t.qual : '', ph: 'e.g. BSc Mathematics, PGCE', full: 1 })}${fld({ name: 'bio', label: 'Short bio', type: 'textarea', rows: 2, value: t ? t.bio : '', full: 1 })}
    ${!t && canAdmin('wages') ? fld({ name: 'rate', label: 'Hourly pay (£)', type: 'number', value: '', attrs: 'min="0" step="0.5"', hint: 'Used for the wage calculator. You can change it later.' }) : ''}</div>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">${t ? 'Save teacher' : 'Create teacher account'}</button></div></form>`;
}
/* Wages: hours each teacher has taught in the pay month (lessons on the timetable that
   have already finished), × their hourly pay. The pay month starts on the day admin sets. */
function lessonFinished(s, now) { return s.date < now.date || (s.date === now.date && toMin(s.end) <= now.min); }
/* Pay counts either every finished lesson on the timetable, or (admin's choice) only
   lessons where the teacher took attendance. Cancelled lessons and holidays never count. */
function teacherHours(tid, period, taken) {
  const now = ukNow(), to = period.end < now.date ? period.end : now.date; let mins = 0, n = 0;
  S.classes.filter(c => c.teacherId === tid && c.status !== 'Paused' && teacherCanSee(c)).forEach(cl => classSessions(cl, period.start, to).forEach(s => { if (lessonFinished(s, now) && (!taken || taken.has(cl.id + '|' + s.date))) { mins += Math.max(0, toMin(s.end) - toMin(s.start)); n++; } }));
  return { hours: Math.round(mins / 60 * 100) / 100, lessons: n };
}
async function loadAttendanceTaken(period) {
  const r = await api(`attendance?taken=1&from=${period.start}&to=${period.end}`);
  UI.attTaken = { key: period.start, set: new Set(r.ok ? r.data.taken.map(x => x.classId + '|' + x.date) : []) };
}
function wagesTab() {
  const sd = +SITE.wageMonthStart || 1, shift = Math.min(0, +UI.wageShift || 0), period = periodMonth(todayISO(), sd, shift);
  const byAtt = SITE.wagesFrom === 'attendance', taken = byAtt ? (UI.attTaken && UI.attTaken.key === period.start ? UI.attTaken.set : null) : null;
  if (byAtt && !taken && LIVE_BACKEND) liveRefresh(loadAttendanceTaken(period));
  const rows = realTeachers().sort((a, b) => a.name.localeCompare(b.name)).map(t => ({ t, ...teacherHours(t.id, period, byAtt ? (taken || new Set()) : null), rate: +t.hourlyRate || 0 }));
  const total = rows.reduce((a, r) => a + r.hours * r.rate, 0);
  return h`<div class="toolbar"><div class="row" style="gap:6px"><button class="btn btn-outline btn-sm" data-act="wageShift" data-d="-1" aria-label="Previous pay month">${ic('chevron-left')}</button><strong style="min-width:190px;text-align:center">${periodLabel(period, sd)}</strong><button class="btn btn-outline btn-sm" data-act="wageShift" data-d="1" ${shift >= 0 ? raw('disabled') : ''} aria-label="Next pay month">${ic('chevron-right')}</button></div><div class="grow"></div>
    <form data-form="wageStart" class="row" style="align-items:flex-end;gap:8px" novalidate>${fld({ name: 'day', label: 'Pay month starts on day', type: 'number', value: sd, attrs: 'min="1" max="28" style="max-width:90px"' })}<button class="btn btn-outline btn-sm" type="submit">Save</button></form></div>
  <form data-form="wageOpts" class="panel" style="margin-bottom:14px" novalidate><div class="form-grid">${fld({ name: 'from', label: 'Count hours from', type: 'select', value: SITE.wagesFrom || 'timetable', options: [['timetable', 'The timetable (every finished lesson)'], ['attendance', 'Attendance (only lessons where the teacher took attendance)']] })}<div style="align-self:end">${chk('see', 'Teachers can see their own hours and pay on their dashboard', !!SITE.teachersSeePay)}</div></div><button class="btn btn-outline btn-sm" type="submit" style="margin-top:8px">Save</button></form>
  <p class="muted">${byAtt ? 'Hours count lessons in this pay month where attendance was taken.' : `Hours count every lesson in this pay month that has finished${shift === 0 ? ' so far' : ''}.`} Cancelled lessons, holidays, paused classes and classes hidden from a teacher (too few students) aren't counted.</p>
  ${tableHTML(['Teacher', 'Lessons', 'Hours', 'Hourly pay', 'Pay'], rows.map(r => h`<tr>${td('Teacher', h`<strong>${r.t.name}</strong>`)}${td('Lessons', r.lessons)}${td('Hours', r.hours)}${td('Hourly pay', h`<form data-form="wageRate" data-id="${r.t.id}" class="row" style="gap:6px;flex-wrap:nowrap" novalidate><label class="sr" for="rate_${r.t.id}">Hourly pay for ${r.t.name}</label><input class="inp" id="rate_${r.t.id}" name="rate" type="number" min="0" step="0.5" value="${r.rate}" style="max-width:100px"><button class="btn btn-outline btn-sm" type="submit">Save</button></form>`)}${td('Pay', h`<strong>${money(r.hours * r.rate)}</strong>`)}</tr>`), { plain: true, empty: 'No teachers yet.' })}
  <p style="margin-top:12px"><strong>Total for ${periodLabel(period, sd)}: ${money(total)}</strong></p>`;
}
Forms.wageOpts = async (f, v) => { UI.attTaken = null; await saveSettings({ wagesFrom: v.from, teachersSeePay: !!v.see }, 'Wage settings saved.'); };
Actions.wageShift = t => { UI.wageShift = Math.min(0, (+UI.wageShift || 0) + +t.dataset.d); render({ keepScroll: true }); };
Forms.wageStart = async (f, v) => { const n = Math.round(+v.day); if (!showErrors(f, n >= 1 && n <= 28 ? {} : { day: 'Choose a day from 1 to 28.' })) return; UI.wageShift = 0; await saveSettings({ wageMonthStart: n }, `Saved. Pay months now start on day ${n}.`); };
Forms.wageRate = async (f, v) => {
  const t = userById(f.dataset.id), rate = +v.rate; if (!(rate >= 0 && rate <= 1000)) { toast('Enter an hourly rate between £0 and £1000.'); return; }
  if (LIVE_BACKEND && t.live) { const r = await api('teachers', { method: 'PATCH', body: { id: t.id, hourlyRate: rate } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } }
  t.hourlyRate = rate; save(); toast(`Hourly pay for ${t.name} saved.`); render({ keepScroll: true });
};
R('/admin/teachers', (p, q, u) => {
  const tab = q.tab === 'wages' && canAdmin('wages') ? 'wages' : canAdmin('teachers') ? 'teachers' : 'wages';
  const term = (UI.atq || '').toLowerCase();
  const teachers = realTeachers().filter(x => !term || (x.name + ' ' + (x.subjects || '')).toLowerCase().includes(term)).sort((a, b) => a.name.localeCompare(b.name));
  const tabs = [...(canAdmin('teachers') ? [['teachers', 'Teachers']] : []), ...(canAdmin('wages') ? [['wages', 'Wages']] : [])];
  return adminPage('Teachers', 'graduation-cap', 'Every teacher, their lessons, students and pay, in one place', h`${tabs.length > 1 ? h`<div class="tabs">${tabs.map(([id, l]) => h`<a href="#/admin/teachers${id === 'wages' ? qs({ tab: 'wages' }) : ''}" ${tab === id ? raw('aria-current="page"') : ''}>${l}</a>`)}</div>` : ''}
  ${tab === 'wages' ? wagesTab() : h`<div class="toolbar">${searchBox('atq', UI.atq, 'atSearch', 'Search teacher or subject')}<div class="grow"></div>${LIVE_BACKEND ? h`<button class="btn btn-pink" data-act="atNew">${ic('plus')}Add teacher</button>` : h`<span class="small muted">Connect the live backend to create real teacher sign-in accounts.</span>`}</div>
  ${tableHTML(['Teacher', 'Subjects', 'Levels', 'Lessons', 'Students', 'Published', ''], teachers.map(t => {
    const classes = S.classes.filter(c => c.teacherId === t.id);
    const students = new Set(classes.flatMap(c => S.enrolments.filter(e => e.classId === c.id && ['Active', 'Pending Confirmation', 'Awaiting Payment'].includes(e.status)).map(e => e.childId))).size;
    return h`<tr>${td('Teacher', h`<strong>${t.name}</strong><br><span class="small muted">${t.email || ''}</span>`)}${td('Subjects', t.subjects || '–')}${td('Levels', t.levels || '–')}${td('Lessons', classes.length)}${td('Students', students)}${td('Published', h`<span class="sw"><input type="checkbox" data-on="toggleTeacher" data-id="${t.id}" ${t.publish ? raw('checked') : ''} aria-label="Published: ${t.name}"><span></span></span>`)}${td('', h`<div class="row" style="gap:6px;justify-content:flex-end"><button class="btn btn-primary btn-sm" data-act="atAddLesson" data-id="${t.id}">${ic('plus')}Add lesson</button><button class="btn btn-outline btn-sm" data-act="atView" data-id="${t.id}">Manage</button>${t.live ? h`<button class="btn btn-danger btn-sm" data-act="atDel" data-id="${t.id}">Remove</button>` : ''}</div>`, 'act')}</tr>`;
  }), { empty: 'No teachers yet. Add your first teacher above.' })}
  <p class="form-note">"Published" shows the teacher's qualifications to families on course pages. Their name is always shown on the classes they teach.</p>`}`);
}, { role: ['admin'] });
Changes.atSearch = el => { UI.atq = el.value; render({ keepScroll: true }); };
Actions.atNew = () => openModal({ title: 'Add teacher', body: teacherForm(null) });
Actions.atEdit = t => openModal({ title: 'Edit teacher', body: teacherForm(userById(t.dataset.id)) });
/* "Add lesson" for one teacher: the normal new-class form with that teacher already chosen. */
Actions.atAddLesson = t => { const te = userById(t.dataset.id); if (!te) return; openModal({ title: `New lesson for ${te.name}`, body: classForm(null, { teacherId: te.id }) }); };
Forms.teacherForm = async (f, v) => {
  const subjects = checkedVals(f, 'subjects'), levels = checkedVals(f, 'levels');
  if (f.dataset.id) {
    const patch = { subjects, levels, qual: v.qual, bio: v.bio };
    if (LIVE_BACKEND) { const r = await api('teachers', { method: 'PATCH', body: { id: f.dataset.id, ...patch } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } }
    Object.assign(userById(f.dataset.id), patch); save(); closeModal(); toast('Teacher saved.'); render({ keepScroll: true });
    return;
  }
  const e = {}; if (!v.name) e.name = 'Enter the teacher’s name.'; if (!isEmail(v.email)) e.email = 'Enter a valid email address.';
  if (v.password.length < 8 || !/\d/.test(v.password)) e.password = 'Use at least 8 characters, including a number.';
  if (!showErrors(f, e)) return;
  const r = await api('teachers', { method: 'POST', body: { name: v.name, email: v.email, password: v.password, subjects, levels, qual: v.qual, bio: v.bio, hourlyRate: v.rate === undefined || v.rate === '' ? 0 : +v.rate } });
  if (!r.ok) { showErrors(f, { [(r.data && r.data.field) || 'email']: (r.data && r.data.error) || 'Could not create the account — please try again.' }); return; }
  const t = r.data.teacher;
  S.users.push({ id: t.id, role: 'teacher', name: t.name, email: t.email, subjects: t.subjects, levels: t.levels, qual: t.qual, bio: t.bio, publish: false, hourlyRate: t.hourlyRate || 0, notify: { email: true, messages: true, reminders: true, announcements: true }, created: todayISO(), live: true });
  save(); closeModal(); toast(`Teacher account created for ${t.name}.`); render({ keepScroll: true });
};
Actions.atDel = async t => {
  const te = userById(t.dataset.id), classes = S.classes.filter(c => c.teacherId === te.id);
  const reason = await askReason({ title: `Remove ${te.name}?`, intro: `They will no longer be able to sign in. ${classes.length ? `${plural(classes.length, 'class', 'classes')} assigned to them will be left without a teacher — reassign ${classes.length > 1 ? 'them' : 'it'} in Admin → Classes.` : ''} This can’t be undone.`, confirm: 'Remove teacher', danger: true });
  if (reason === null) return;
  const id = te.id;
  if (LIVE_BACKEND) { const r = await api('teachers', { method: 'DELETE', body: { id, reason } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not remove — please try again.'); return; } }
  S.classes.filter(c => c.teacherId === id).forEach(c => { c.teacherHistory = [...(c.teacherHistory || []), { at: Date.now(), from: id, to: '', reason: 'Teacher account removed: ' + reason }]; c.teacherId = ''; });
  S.users = S.users.filter(x => x.id !== id);
  save(); toast('Teacher removed.'); render({ keepScroll: true });
};
Actions.atView = t => {
  const te = userById(t.dataset.id); if (!te) return; const classes = S.classes.filter(c => c.teacherId === te.id);
  const rosterRow = cl => { const roster = S.enrolments.filter(e => e.classId === cl.id && ['Active', 'Pending Confirmation', 'Awaiting Payment'].includes(e.status)).map(e => childById(e.childId)).filter(Boolean);
    return h`<div class="li" style="align-items:flex-start"><div class="grow"><div class="t">${clsCourse(cl).title}${isO2OClass(cl) ? h` ${chip('1:1', 'chip-purple')}` : ''}</div><div class="s">${schedText(cl).short} · ${filledCount(cl)}/${cl.capacity} seats${!teacherCanSee(cl) ? ' · hidden from teacher until ' + plural(+SITE.minStudents || 1, 'student') + ' enrol' : ''}</div>${roster.length ? h`<div class="chips" style="margin-top:6px">${roster.map(k => chip(k.first + ' ' + k.last, 'chip-grey'))}</div>` : h`<div class="small muted" style="margin-top:4px">No students yet.</div>`}</div><div class="row" style="gap:6px"><button class="btn btn-outline btn-sm" data-act="acEdit" data-id="${cl.id}">Edit</button><button class="btn btn-outline btn-sm" data-act="atAddStudent" data-class="${cl.id}">${ic('user-plus')}Add student</button></div></div>`; };
  openModal({ title: te.name, body: h`<div class="stack"><p class="small muted" style="margin:0">${te.subjects || ''}${te.levels ? ' · ' + te.levels : ''}</p>
  ${classes.length ? h`<div class="list">${classes.map(rosterRow)}</div>` : emptyState({ icon: 'calendar', title: 'No lessons yet', text: 'Use Add lesson to give this teacher a class.' })}</div>`, foot: h`<button class="btn btn-primary" data-act="atAddLesson" data-id="${te.id}">${ic('plus')}Add lesson</button><button class="btn btn-outline" data-act="atEdit" data-id="${te.id}">Edit profile</button>${te.live ? h`<button class="btn btn-outline" data-act="arpOpen" data-role="teacher" data-id="${te.id}">Reset password</button>` : ''}<button class="btn btn-outline" data-act="closeModal">Close</button>` });
};
Actions.atAddStudent = t => {
  const classId = t.dataset.class, cl = classById(classId);
  const already = new Set(S.enrolments.filter(e => e.classId === classId && ['Active', 'Pending Confirmation', 'Awaiting Payment', 'Waitlisted'].includes(e.status)).map(e => e.childId));
  const kids = S.children.filter(k => !already.has(k.id));
  openModal({ title: 'Add student to ' + clsCourse(cl).title, body: kids.length ? h`<div class="field"><label for="asKid">Student</label><select class="sel" id="asKid">${kids.map(k => h`<option value="${k.id}">${k.first} ${k.last} (${k.stage}) · ${pname(k.parentId)}</option>`)}</select></div><p class="small muted" style="margin-top:8px">${filledCount(cl)}/${cl.capacity} seats filled. The student is enrolled immediately as Active.</p>` : h`<p>Every known student is already in this class.</p>`, foot: h`<button class="btn btn-outline" data-act="closeModal">Cancel</button>${kids.length ? h`<button class="btn btn-primary" data-act="atAddStudentGo" data-class="${classId}">Add student</button>` : ''}` });
};
Actions.atAddStudentGo = async t => {
  const classId = t.dataset.class, childId = $('#asKid').value, cl = classById(classId), co = clsCourse(cl), k = childById(childId);
  if (!childId) { toast('Choose a student first.'); return; }
  if (seatsLeft(cl) <= 0) { toast('This class is full. Increase its capacity first.'); return; }
  let id = uid('en');
  if (LIVE_BACKEND) { const r = await api('enrolments', { method: 'POST', body: { childId, classId } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not add — please try again.'); return; } id = r.data.enrolment.id; }
  S.enrolments.push({ id, childId, classId, status: 'Active', created: todayISO(), live: LIVE_BACKEND });
  addNotif(k.parentId, 'Enrolments', k.id, `Enrolment confirmed: ${k.first} is now enrolled in ${co.title}.`, '/my-mea/courses');
  save(); closeModal(); toast(`${k.first} added to ${co.title}.`); render({ keepScroll: true });
};

/* ---- families ---- */
R('/admin/families', (p, q, u) => {
  const tab = q.tab || 'parents', term = (UI.afq || '').toLowerCase();
  const parents = S.users.filter(x => x.role === 'parent' && (!term || (x.name + x.email).toLowerCase().includes(term))).slice(0, 30);
  const kids = S.children.filter(k => !term || (k.first + ' ' + k.last).toLowerCase().includes(term)).slice(0, 30);
  return adminPage('Parents & Children', 'users', 'Search accounts and child profiles', h`<div class="toolbar"><div class="tabs" style="margin:0;border:0"><a href="#/admin/families?tab=parents" ${tab === 'parents' ? raw('aria-current="page"') : ''}>Parents</a><a href="#/admin/families?tab=children" ${tab === 'children' ? raw('aria-current="page"') : ''}>Children</a></div><div class="grow"></div>${LIVE_BACKEND ? h`<button class="btn btn-pink btn-sm" data-act="newParent">${ic('user-plus')}Create parent account</button><button class="btn btn-outline btn-sm" data-act="famRefresh">${ic('refresh')}Refresh</button>` : ''}${searchBox('afq', UI.afq, 'afSearch', 'Search by name or email')}</div>
  ${tab === 'parents' ? tableHTML(['Parent', 'Email', 'Phone', 'Children', 'Verified', ''], parents.map(x => h`<tr>${td('Parent', h`<a href="#/admin/families/parent/${x.id}"><strong>${x.name}</strong></a>`)}${td('Email', x.email)}${td('Phone', x.phone || '–')}${td('Children', childrenOf(x.id).length)}${td('Verified', !x.verified && x.invitedAt ? chip('Invite sent', 'chip-blue') : chip(x.verified ? 'Verified' : 'Not verified', x.verified ? 'chip-green' : 'chip-yellow'))}${td('', x.live ? h`<div class="row" style="gap:6px;justify-content:flex-end">${!x.verified ? h`<button class="btn btn-outline btn-sm" data-act="resendInvite" data-id="${x.id}">Send set-up email</button>` : ''}<button class="btn btn-outline btn-sm" data-act="arpOpen" data-role="parent" data-id="${x.id}">Reset password</button><button class="btn btn-danger btn-sm" data-act="famDel" data-kind="parent" data-id="${x.id}">Delete</button></div>` : '', 'act')}</tr>`), { plain: true }) : tableHTML(['Child', 'Stage', 'System', 'Parent', 'Courses'], kids.map(k => h`<tr>${td('Child', h`<a href="#/admin/families/child/${k.id}"><strong>${k.first} ${k.last}</strong></a>`)}${td('Stage', k.stage)}${td('System', SYS[k.sys].short)}${td('Parent', h`<a href="#/admin/families/parent/${k.parentId}">${pname(k.parentId)}</a>`)}${td('Courses', courseCount(k))}</tr>`), { plain: true })}<p class="form-note">Showing up to 30 matches. Search to narrow down.${LIVE_BACKEND ? ' New sign-ups elsewhere won\u2019t appear automatically \u2014 use Refresh to check for them.' : ''}</p>`);
}, AR);
const FAM_BACK = h`<div class="toolbar"><a class="btn btn-outline btn-sm" href="#/admin/families">${ic('arrow-left')}Back to Parents & Children</a></div>`;
R('/admin/families/parent/:id', (p, q, u) => {
  const x = userById(p.id); if (!x || x.role !== 'parent') return { redirect: '/admin/families' };
  const ks = childrenOf(x.id), inv = S.invoices.filter(i => i.parentId === x.id);
  return adminPage(x.name, 'users', 'Parent account', h`${FAM_BACK}
  <section class="panel" style="margin-bottom:18px"><h2>Account</h2><dl class="kv"><dt>Email</dt><dd>${x.email}</dd><dt>Phone</dt><dd>${x.phone || '–'}</dd><dt>Verified</dt><dd>${x.verified ? 'Yes' : x.invitedAt ? 'Not yet — set-up email sent' : 'No'}</dd><dt>Invoices</dt><dd>${inv.length} (${inv.filter(i => i.status === 'Due').length} due)</dd></dl>${x.live ? h`<div class="row" style="gap:8px">${!x.verified ? h`<button class="btn btn-outline btn-sm" data-act="resendInvite" data-id="${x.id}">Send set-up email again</button>` : ''}<button class="btn btn-outline btn-sm" data-act="arpOpen" data-role="parent" data-id="${x.id}">Reset password</button><button class="btn btn-danger btn-sm" data-act="famDel" data-kind="parent" data-id="${x.id}">Delete account</button></div>` : ''}</section>
  ${discountsPanel(x)}
  <section class="panel"><h2>Children (${ks.length})</h2>${tableHTML(['Child', 'Stage', 'System', 'Courses', ''], ks.map(k => h`<tr>${td('Child', h`<a href="#/admin/families/child/${k.id}"><strong>${k.first} ${k.last}</strong></a>`)}${td('Stage', k.stage)}${td('System', SYS[k.sys].short)}${td('Courses', courseCount(k))}${td('', h`<div class="row" style="gap:6px;justify-content:flex-end"><a class="btn btn-outline btn-sm" href="#/admin/families/child/${k.id}">View</a>${k.live ? h`<button class="btn btn-danger btn-sm" data-act="famDel" data-kind="child" data-id="${k.id}">Remove</button>` : ''}</div>`, 'act')}</tr>`), { plain: true, empty: 'No children added yet.' })}</section>`);
}, AR);
R('/admin/families/child/:id', (p, q, u) => {
  const k = childById(p.id); if (!k) return { redirect: '/admin/families?tab=children' };
  const en = S.enrolments.filter(e => e.childId === k.id && classById(e.classId)).sort((a, b) => (b.created || '').localeCompare(a.created || '')), cur = en.filter(e => !ENDED_ST.includes(e.status)), hist = en.filter(e => ENDED_ST.includes(e.status)), o2 = (S.o2o || []).filter(r => r.childId === k.id && r.status !== 'Withdrawn');
  return adminPage(`${k.first} ${k.last}`, 'users', `${k.stage} · ${SYS[k.sys].short}`, h`${FAM_BACK}
  ${k.live ? h`<div class="row" style="justify-content:flex-end;margin-bottom:12px"><button class="btn btn-danger btn-sm" data-act="famDel" data-kind="child" data-id="${k.id}">Remove child</button></div>` : ''}
  <section class="panel" style="margin-bottom:18px"><h2>Details</h2><dl class="kv"><dt>Parent</dt><dd><a href="#/admin/families/parent/${k.parentId}">${pname(k.parentId)}</a></dd><dt>Education system</dt><dd>${SYS[k.sys].short}</dd><dt>School year</dt><dd>${k.stage} (${levelName(levelOfStage(k.sys, k.stage))})</dd>${k.dob ? h`<dt>Date of birth</dt><dd>${fmtDate(k.dob, 'dmy')}</dd>` : ''}${k.school ? h`<dt>School</dt><dd>${k.school}</dd>` : ''}${k.notes ? h`<dt>Notes</dt><dd>${k.notes}</dd>` : ''}<dt>Active courses</dt><dd>${courseCount(k)}</dd></dl></section>
  ${k.removalRequest ? h`<div class="alert alert-warn" style="margin-bottom:14px">${ic('alert-triangle')}<span><strong>${pname(k.parentId)} has asked to remove ${k.first}</strong>${k.removalRequest.reason ? ` — “${k.removalRequest.reason}”` : ''}. <button class="link-btn" data-act="kidRemovalReq" data-id="${k.id}" data-a="approveChildRemoval">Approve</button> · <button class="link-btn" data-act="kidRemovalReq" data-id="${k.id}" data-a="dismissChildRemoval">Decline</button></span></div>` : ''}
  <section class="panel" style="margin-bottom:18px"><h2>Current courses (${cur.length})</h2>${tableHTML(['Course', 'Class time', 'Billing', 'Fee', 'Status', 'Since', ''], cur.map(e => { const cl = classById(e.classId), co = clsCourse(cl), canRemove = canAdmin('enrolments'); return h`<tr>${td('Course', h`<strong>${co.title}</strong>${enrolNote(e)}`)}${td('Class time', schedText(cl).short)}${td('Billing', billingChoice(e, cl).label)}${td('Fee', money(classFee(cl)) + ' / lesson')}${td('Status', statusChip(e.status))}${td('Since', fmtDate(e.activeFrom || e.created, 'dmy'))}${td('', h`<div class="row" style="gap:6px;justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-act="aeDetails" data-id="${e.id}">Details</button>${canRemove ? h`<button class="btn btn-danger btn-sm" data-act="childUnenrol" data-id="${e.id}">Remove from course</button>` : ''}</div>`, 'act')}</tr>`; }), { plain: true, empty: 'Not on any course at the moment.' })}</section>
  <section class="panel" style="margin-bottom:18px"><h2>Course history (${hist.length})</h2><p class="small muted">Courses ${k.first} used to take, or asked for and didn't start, with the reason each ended.</p>${tableHTML(['Course', 'Class time', 'Teacher', 'Started', 'Ended', 'Outcome', ''], hist.map(e => { const cl = classById(e.classId), co = clsCourse(cl); return h`<tr>${td('Course', h`<strong>${co.title}</strong>${e.freeOnly ? h`<div class="small muted">Free lesson only</div>` : ''}`)}${td('Class time', schedText(cl).short)}${td('Teacher', teacherName(cl))}${td('Started', e.activeFrom ? fmtDate(e.activeFrom, 'dmy') : '—')}${td('Ended', e.endedOn ? fmtDate(e.endedOn, 'dmy') : '—')}${td('Outcome', h`${statusChip(e.status)}${e.endReason ? h`<div class="small muted" style="margin-top:4px">${e.endReason}</div>` : ''}`)}${td('', h`<button class="btn btn-ghost btn-sm" data-act="aeDetails" data-id="${e.id}">History</button>`, 'act')}</tr>`; }), { plain: true, empty: 'No past courses.' })}</section>
  ${o2.length ? h`<section class="panel"><h2>One-to-one requests</h2><div class="list">${o2.map(r => h`<div class="li"><div class="grow"><div class="t">${subj(r.subject).name}</div><div class="s">${o2oSummary(r.slots)}${r.note ? ' · ' + r.note : ''}</div></div>${chip(r.status, r.status === 'Arranged' ? 'chip-green' : 'chip-yellow')}</div>`)}</div></section>` : ''}`);
}, AR);
/* Deleting a parent removes their account, children, class places, one-to-one requests,
   messages and unpaid invoices (paid invoices are kept as records). Removing a child
   removes that child, their class places and one-to-one requests. */
Actions.famDel = async t => {
  const kind = t.dataset.kind, id = t.dataset.id, x = kind === 'parent' ? userById(id) : childById(id); if (!x) return;
  const name = kind === 'parent' ? x.name : `${x.first} ${x.last}`, kids = kind === 'parent' ? childrenOf(id) : [];
  const reason = await askReason({ title: kind === 'parent' ? `Delete ${name}'s account?` : `Remove ${name}?`, intro: kind === 'parent'
    ? `This also removes ${kids.length ? plural(kids.length, 'child', 'children') + ' (' + kids.map(k => k.first).join(', ') + '), their class places' : 'their'} and one-to-one requests, their messages and any unpaid invoices. Paid invoices are kept as records. This can't be undone.`
    : `Remove ${name} from ${pname(x.parentId)}'s account? Their class places and one-to-one requests are removed too. This can't be undone.`, confirm: kind === 'parent' ? 'Delete account' : 'Remove child', danger: true });
  if (reason === null) return;
  if (LIVE_BACKEND) { const r = await api('admin-accounts', { method: 'DELETE', body: { kind, id, reason } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not delete — please try again.'); return; } }
  const kidIds = new Set(kind === 'parent' ? childrenOf(id).map(k => k.id) : [id]);
  S.enrolments = S.enrolments.filter(e => !kidIds.has(e.childId)); S.o2o = (S.o2o || []).filter(r => !kidIds.has(r.childId)); S.children = S.children.filter(k => !kidIds.has(k.id));
  if (kind === 'parent') { S.users = S.users.filter(u => u.id !== id); S.threads = S.threads.filter(th => th.parentId !== id); S.invoices = S.invoices.filter(i => i.parentId !== id || i.status === 'Paid'); }
  save(); toast(kind === 'parent' ? 'Parent account deleted.' : 'Child removed.');
  const back = kind === 'parent' ? '/admin/families' : location.hash.includes('/child/') ? '/admin/families?tab=children' : null;
  if (back) go(back, true); else render({ keepScroll: true });
};
/* One-off discounts admin adds to a family: each comes off their next invoice once. */
function discountsPanel(x) {
  if (!x.live || !LIVE_BACKEND) return '';
  const ds = x.discounts || [], open = ds.filter(d => !d.usedOn), used = ds.filter(d => d.usedOn);
  return h`<section class="panel" style="margin-bottom:18px"><h2><span class="l">${ic('sparkles')}Discounts</span></h2><p class="small muted">Each discount comes off ${x.name.split(' ')[0]}'s next invoice once. Change the percentages in Settings → Discounts.</p>
    ${open.length ? h`<div class="list">${open.map(d => h`<div class="li"><div class="grow"><div class="t">${discountLabel(d.type)} · ${discountPct(d.type)}% off</div><div class="s">Added ${fmtDate(new Date(d.addedAt).toISOString().slice(0, 10), 'dmy')}${d.by ? ' by ' + d.by : ''}${d.note ? ' · ' + d.note : ''} · waiting for the next invoice</div></div><button class="btn btn-ghost btn-sm" data-act="discRemove" data-p="${x.id}" data-id="${d.id}">Remove</button></div>`)}</div>` : h`<p class="muted small">No discounts waiting.</p>`}
    <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-outline btn-sm" data-act="discAdd" data-p="${x.id}" data-t="referral">${ic('plus')}${discountLabel('referral')} (${discountPct('referral')}%)</button><button class="btn btn-outline btn-sm" data-act="discAdd" data-p="${x.id}" data-t="group">${ic('plus')}${discountLabel('group')} (${discountPct('group')}%)</button></div>
    ${used.length ? h`<p class="small muted" style="margin-top:10px">Used: ${used.map(d => `${discountLabel(d.type)} on ${d.usedOn}`).join(', ')}</p>` : ''}</section>`;
}
Actions.discAdd = async t => {
  const x = userById(t.dataset.p), type = t.dataset.t;
  const note = await askReason({ title: `Add ${discountLabel(type)} discount`, intro: `${discountPct(type)}% comes off ${x.name}'s next invoice, once.${type === 'group' && SITE.groupDiscountInfo ? ' ' + SITE.groupDiscountInfo : ''}`, label: 'Note (optional)', ph: type === 'referral' ? 'e.g. referred the Khan family' : 'e.g. group with the Ali, Patel… families', optional: true, confirm: 'Add discount' });
  if (note === null) return;
  const r = await api('admin-accounts', { method: 'POST', body: { action: 'addDiscount', parentId: x.id, type, note } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not add — please try again.'); return; }
  x.discounts = r.data.discounts; save(); toast('Discount added. It comes off their next invoice.'); render({ keepScroll: true });
};
Actions.discRemove = async t => {
  const x = userById(t.dataset.p), r = await api('admin-accounts', { method: 'POST', body: { action: 'removeDiscount', parentId: x.id, id: t.dataset.id } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not remove — please try again.'); return; }
  x.discounts = r.data.discounts; save(); toast('Discount removed.'); render({ keepScroll: true });
};
Actions.famRefresh = async () => { toast('Checking for new families…'); await mirrorDirectory(me()); render({ keepScroll: true }); toast('Up to date.'); };
Changes.afSearch = el => { UI.afq = el.value; render({ keepScroll: true }); };

/* ---- admin password reset (parents & teachers) ---- */
/* Admin creates a family's account (e.g. existing families at launch): the parent gets an
   email with one button to choose their password, which also confirms their email. */
function npChildRow(i) {
  const stages = Object.values(SYS).map(s => h`<optgroup label="${s.short}">${s.levels.flatMap(lv => lv.years).map(y => h`<option value="${s.id}|${y}">${y} (${s.short})</option>`)}</optgroup>`);
  return h`<fieldset class="np-kid" style="border:1px solid var(--line);border-radius:10px;padding:12px;margin:0 0 10px"><legend class="small strong" style="padding:0 6px">Child ${i + 1}</legend><div class="form-grid">${fld({ name: 'k_first_' + i, label: 'First name' })}${fld({ name: 'k_last_' + i, label: 'Surname' })}<div class="field full"><label for="f_k_stage_${i}">School year</label><select class="sel" id="f_k_stage_${i}" name="k_stage_${i}"><option value="">Choose…</option>${stages}</select><div class="err" id="err_k_stage_${i}" aria-live="polite" hidden></div></div></div></fieldset>`;
}
Actions.newParent = () => {
  if (!EMAIL_CONFIGURED) { toast('Connect email sending first (Settings → System) so the family gets their set-up link.'); return; }
  openModal({ title: 'Create parent account', body: h`<form data-form="newParent" novalidate><p class="muted">Enter the family's details. We'll email the parent a link: they press it, choose a password, and they're signed in. Nothing else to fill in.</p><div class="form-grid">${fld({ name: 'name', label: 'Parent full name', req: 1, full: 1 })}${fld({ name: 'email', label: 'Email address', type: 'email', req: 1, full: 1 })}${fld({ name: 'phone', label: 'Phone number', auto: 'tel' })}${fld({ name: 'whatsapp', label: 'WhatsApp number', hint: 'Only if different.' })}</div>
    <h3 style="font-size:1rem;margin:18px 0 8px">Children <span class="small muted" style="font-weight:400">(optional — the parent can add them later)</span></h3><div id="npKids">${npChildRow(0)}</div><button type="button" class="btn btn-ghost btn-sm" data-act="npAddKid">${ic('plus')}Add another child</button>
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-pink" type="submit">${ic('send')}Create and send email</button></div></form>` });
};
Actions.npAddKid = () => { const box = $('#npKids'), n = box.querySelectorAll('.np-kid').length; if (n >= 10) return; box.insertAdjacentHTML('beforeend', String(npChildRow(n))); };
Forms.newParent = async (f, v) => {
  const e = {}; if (!v.name || v.name.length < 2) e.name = "Enter the parent's full name."; if (!isEmail(v.email)) e.email = 'Enter a valid email address.'; if (v.phone && !isUKPhone(v.phone)) e.phone = 'Enter a UK phone number, or leave this blank.';
  const children = [];
  for (let i = 0; f.elements['k_first_' + i]; i++) {
    const first = v['k_first_' + i], last = v['k_last_' + i], st = v['k_stage_' + i];
    if (!first && !last && !st) continue;
    if (!first) e['k_first_' + i] = 'Enter a first name.'; if (!last) e['k_last_' + i] = 'Enter a surname.'; if (!st) e['k_stage_' + i] = 'Choose the school year.';
    if (first && last && st) { const [sys, stage] = st.split('|'); children.push({ first, last, sys, stage }); }
  }
  if (!showErrors(f, e)) return;
  const b = f.querySelector('button[type=submit]'); b.disabled = true;
  const r = await api('admin-accounts', { method: 'POST', body: { action: 'createParent', name: v.name, email: v.email, phone: v.phone, whatsapp: v.whatsapp, children } }); b.disabled = false;
  if (!r.ok) { if (r.data && r.data.field) showErrors(f, { [r.data.field]: r.data.error }); else toast((r.data && r.data.error) || 'Could not create the account — please try again.'); return; }
  const p = r.data.parent;
  S.users.push({ id: p.id, role: 'parent', name: p.name, email: p.email, phone: p.phone || '', whatsapp: p.whatsapp || '', verified: false, invitedAt: p.invitedAt, notify: { email: true, messages: true, reminders: true, announcements: true }, created: todayISO(), live: true });
  r.data.children.forEach(c => S.children.push({ id: c.id, parentId: c.parentId, first: c.first, last: c.last, sys: c.sys, stage: c.stage, dob: '', school: '', status: 'Active', live: true }));
  save(); closeModal(); toast(`Account created. A set-up email has gone to ${p.email}.`); go('/admin/families/parent/' + p.id);
};
Actions.resendInvite = async t => {
  t.disabled = true; const r = await api('admin-accounts', { method: 'POST', body: { action: 'resendInvite', id: t.dataset.id } }); t.disabled = false;
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not send it — please try again.'); return; }
  const x = userById(t.dataset.id); if (x) x.invitedAt = Date.now(); save(); toast('Set-up email sent. The link works for 14 days.');
};
Actions.arpOpen = t => {
  const role = t.dataset.role, id = t.dataset.id, name = (userById(id) || { name: 'this account' }).name;
  openModal({
    title: 'Reset password', body: h`<p>Set a new password for <strong>${name}</strong>. They will be signed out of any device they are currently signed in on, and will need the new password to sign in again.</p>
    <form data-form="arpGo" data-role="${role}" data-id="${id}" novalidate>${fld({ name: 'password', label: 'New password', type: 'password', req: 1, auto: 'new-password', hint: 'At least 8 characters, including a number. Share this with them yourself.' })}
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Set new password</button></div></form>`
  });
};
Forms.arpGo = async (f, v) => {
  const e = {}; if (!v.password || v.password.length < 8 || !/\d/.test(v.password)) e.password = 'Use at least 8 characters, including a number.'; if (!showErrors(f, e)) return;
  const r = await api('admin-reset-password', { method: 'POST', body: { role: f.dataset.role, id: f.dataset.id, password: v.password } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not reset the password — please try again.'); return; }
  closeModal(); toast(`Password reset for ${r.data.name}.`);
};

/* Website content (shared with every visitor, stored on the server). */
async function saveSitePart(patch, okMsg) {
  if (LIVE_BACKEND) { const r = await api('site', { method: 'PATCH', body: patch }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return false; } }
  if (patch.notice !== undefined) S.siteNotice = patch.notice;
  if (patch.off) S.off = patch.off;
  if (patch.faqs) S.faqs = patch.faqs;
  if (patch.testimonials) S.testimonials = patch.testimonials;
  if (patch.storiesShown !== undefined) S.storiesShown = patch.storiesShown;
  if (patch.legal) S.legal = { ...(S.legal || {}), ...patch.legal };
  if (patch.details) { S.settings = { ...S.settings, ...patch.details }; applySiteSettings(); }
  save(); if (okMsg) toast(okMsg); render({ keepScroll: true }); return true;
}

/* ---- resources ---- */
R('/admin/resources', (p, q, u) => {
  const rs = [...S.resources].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25), cls = S.classes.filter(c => c.status === 'Running');
  return adminPage('Learning Resources', 'folder', 'Lesson resources for each class and week — families in the class are notified', h`<section class="panel" style="margin-bottom:20px"><h2>Add a resource</h2><form data-form="adminRes" novalidate><div class="form-grid">${fld({ name: 'class', label: 'Class', type: 'select', req: 1, options: cls.map(c => [c.id, `${clsCourse(c).title} · ${schedText(c).short}`]), full: 1 })}${fld({ name: 'week', label: 'Week', type: 'select', value: weekOf(todayISO()), options: Array.from({ length: 16 }, (_, i) => [i + 1, 'Week ' + (i + 1)]) })}${fld({ name: 'type', label: 'Type', type: 'select', options: ['Lesson slides', 'Worksheet', 'Worked examples', 'Answer sheet', 'Revision guide', 'Video'] })}${fld({ name: 'title', label: 'Title', req: 1, full: 1 })}${fld({ name: 'link', label: 'Google Drive link', type: 'url', req: 1, full: 1, ph: 'https://drive.google.com/…' })}</div><button class="btn btn-primary" type="submit" style="margin-top:14px">Publish and notify families</button></form></section>
  ${tableHTML(['Class', 'Week', 'Title', 'Type', 'Date'], rs.map(r => h`<tr>${td('Class', (classById(r.classId) ? clsCourse(classById(r.classId)).title : '–'))}${td('Week', r.week)}${td('Title', r.title)}${td('Type', r.type)}${td('Date', fmtDate(r.date, 'dmy'))}</tr>`), { plain: true, empty: 'No resources published from here yet.' })}`);
}, AR);
Forms.adminRes = async (f, v) => {
  const e = {}; if (!v.title) e.title = 'Enter a clear title.'; if (!/^https:\/\//i.test(v.link)) e.link = 'Paste a full link starting with https://'; if (!showErrors(f, e)) return;
  const cl = classById(v.class), co = clsCourse(cl); let id = uid('r'), live = false;
  if (LIVE_BACKEND && cl.live) { const r = await api('resources', { method: 'POST', body: { classId: cl.id, title: v.title, type: v.type, url: v.link, week: +v.week } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not publish — please try again.'); return; } id = r.data.resource.id; live = true; }
  S.resources.push({ id, classId: cl.id, week: +v.week, topic: co.topics[(+v.week - 1) % co.topics.length], title: v.title, type: v.type, date: todayISO(), link: v.link, live });
  save(); toast('Published. Families in the class have been notified.'); render({ keepScroll: true });
};

/* ---- announcements ---- */
R('/admin/announcements', (p, q, u) => {
  const an = S.announcements.filter(a => a.scope !== 'class').sort((a, b) => b.date.localeCompare(a.date));
  const page = adminPage('Announcements', 'megaphone', 'The homepage notice, and announcements to every family or every teacher', h`<div class="cols-2b"><section class="panel"><h2>Homepage notice</h2><form data-form="siteNotice" novalidate class="stack">${fld({ name: 'notice', label: 'Notice text', value: S.siteNotice, hint: 'Shown at the top of the homepage for every visitor. Leave blank to hide.' })}<button class="btn btn-primary" type="submit">Save notice</button></form></section>
  <section class="panel"><h2>Post an announcement</h2><form data-form="siteAnn" novalidate class="stack">${fld({ name: 'scope', label: 'Send to', type: 'select', value: 'site', options: [['site', 'Every family (My MEA, and by email if they have announcements switched on)'], ['staff', 'Every teacher (their dashboard)']] })}${fld({ name: 'title', label: 'Title', req: 1 })}${fld({ name: 'body', label: 'Message', type: 'textarea', rows: 3, req: 1 })}<button class="btn btn-primary" type="submit">Post announcement</button></form></section></div>
  <section class="panel" style="margin-top:20px"><h2>Announcements</h2>${an.length ? h`<div class="list">${an.map(a => h`<div class="li"><div class="grow"><div class="t">${a.title} ${chip(a.scope === 'staff' ? 'Teachers' : 'Families', a.scope === 'staff' ? 'chip-purple' : 'chip-blue')}</div><div class="s">${a.body}</div></div><div class="w small">${fmtDate(a.date, 'dm')}</div>${a.live ? h`<button class="btn btn-outline btn-sm" data-act="annDel" data-id="${a.id}">Delete</button>` : ''}</div>`)}</div>` : raw('<p class="muted">No announcements yet.</p>')}</section>`);
  page.after = () => { if (LIVE_BACKEND) liveRefresh(mirrorAnnouncements(u)); };
  return page;
}, AR);
Forms.siteNotice = async (f, v) => { await saveSitePart({ notice: v.notice || '' }, 'Homepage notice saved for every visitor.'); };
Forms.siteAnn = async (f, v) => {
  const e = {}; if (!v.title) e.title = 'Enter a title.'; if (!v.body) e.body = 'Write the announcement.'; if (!showErrors(f, e)) return;
  let a = { id: uid('an'), scope: v.scope, classId: '', title: v.title, body: v.body, date: todayISO(), by: me().id };
  if (LIVE_BACKEND) { const r = await api('announcements', { method: 'POST', body: { scope: v.scope, title: v.title, body: v.body } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not post — please try again.'); return; } a = { ...r.data.announcement, live: true }; }
  S.announcements.push(a); save(); f.reset(); toast(v.scope === 'staff' ? 'Posted to every teacher.' : 'Posted to every family.'); render({ keepScroll: true });
};
Actions.annDel = async t => {
  if (LIVE_BACKEND) { const r = await api('announcements', { method: 'DELETE', body: { id: t.dataset.id } }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not delete — please try again.'); return; } }
  S.announcements = S.announcements.filter(a => a.id !== t.dataset.id); save(); toast('Announcement deleted.'); render({ keepScroll: true });
};

/* ---- content: FAQs, testimonials, success stories, policy pages ---- */
function faqForm(x) { return h`<form data-form="faqForm" data-id="${x ? x.id : ''}" novalidate>${fld({ name: 'cat', label: 'Category', type: 'select', value: x ? x.cat : FAQ_CATS[0], options: FAQ_CATS })}${fld({ name: 'q', label: 'Question', req: 1, value: x ? x.q : '' })}${fld({ name: 'a', label: 'Answer', type: 'textarea', req: 1, value: x ? x.a : '' })}<div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save FAQ</button></div></form>`; }
function testiForm(x) { return h`<form data-form="testiForm" data-id="${x ? x.id : ''}" novalidate><div class="form-grid">${fld({ name: 'q', label: 'What they said', type: 'textarea', rows: 3, req: 1, value: x ? x.q : '', full: 1 })}${fld({ name: 'by', label: 'Name (as they agreed to be shown)', req: 1, value: x ? x.by : '' })}${fld({ name: 'role', label: 'Role', value: x ? x.role : 'Parent', ph: 'Parent, Year 11 student…' })}${fld({ name: 'place', label: 'Town or city (optional)', value: x ? x.place : '' })}</div><div style="margin-top:10px">${chk('pub', 'Show on the website (only with their permission)', x ? x.pub : true)}</div><div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save testimonial</button></div></form>`; }
const legalParas = k => ((S.legal || {})[k] && S.legal[k].paras && S.legal[k].paras.length ? S.legal[k].paras : LEGAL[k][1]);
R('/admin/content', (p, q, u) => adminPage('Content', 'file-text', 'Website text every visitor sees: FAQs, testimonials, success stories and policies', h`<div class="stack">
  <section class="panel"><h2><span class="l">${ic('help-circle')}FAQs</span><button class="btn btn-pink btn-sm" data-act="faqNew">${ic('plus')}Add FAQ</button></h2>${tableHTML(['Category', 'Question', ''], S.faqs.map(x => h`<tr>${td('Category', x.cat)}${td('Question', x.q)}${td('', h`<button class="btn btn-outline btn-sm" data-act="faqEdit" data-id="${x.id}">Edit</button> <button class="btn btn-danger btn-sm" data-act="faqDel" data-id="${x.id}">Delete</button>`, 'act')}</tr>`), { plain: true })}</section>
  <section class="panel"><h2><span class="l">${ic('star')}Testimonials</span><button class="btn btn-pink btn-sm" data-act="testiNew">${ic('plus')}Add testimonial</button></h2><p class="muted">Real comments from families, shown on the homepage. Only add them with the person's permission. (The made-up sample testimonials have been removed.)</p>
    ${(S.testimonials || []).length ? tableHTML(['Comment', 'From', 'Shown', ''], S.testimonials.map(x => h`<tr>${td('Comment', x.q)}${td('From', [x.by, x.role, x.place].filter(Boolean).join(', '))}${td('Shown', chip(x.pub ? 'Yes' : 'Hidden', x.pub ? 'chip-green' : 'chip-grey'))}${td('', h`<button class="btn btn-outline btn-sm" data-act="testiEdit" data-id="${x.id}">Edit</button> <button class="btn btn-danger btn-sm" data-act="testiDel" data-id="${x.id}">Delete</button>`, 'act')}</tr>`), { plain: true }) : raw('<p class="muted">No testimonials yet — the homepage section stays hidden until you add one.</p>')}</section>
  <section class="panel"><h2><span class="l">${ic('trophy')}Success stories</span></h2><p class="muted">The Student Success page currently has sample stories that aren't real students. They're hidden unless you switch this on.</p><label class="toggle"><span><strong>Show the sample success stories</strong></span><span class="sw"><input type="checkbox" data-on="storiesShown" ${S.storiesShown ? raw('checked') : ''} aria-label="Show the sample success stories"><span></span></span></label></section>
  <section class="panel"><h2><span class="l">${ic('shield-check')}Policy pages</span></h2><p class="muted">Each line is a paragraph. Pages show a "draft" warning until you tick that the wording is final — have them checked by your legal or data protection adviser first.</p>
    ${Object.keys(LEGAL).map(k => h`<form data-form="legalForm" data-k="${k}" novalidate class="stack" style="border-top:1px solid var(--line);padding-top:14px;margin-top:14px"><h3 style="margin:0;font-size:1.05rem">${LEGAL[k][0]} ${(S.legal || {})[k] && S.legal[k].final ? chip('Final', 'chip-green') : chip('Draft', 'chip-yellow')}</h3>${fld({ name: 'text', label: 'Wording', type: 'textarea', rows: 6, value: legalParas(k).join('\n') })}${chk('final', 'This is the final, approved wording (removes the draft warning)', (S.legal || {})[k] && S.legal[k].final)}<div><button class="btn btn-primary btn-sm" type="submit">Save ${LEGAL[k][0]}</button> <a class="btn btn-outline btn-sm" href="#/${k}" target="_blank">View page</a></div></form>`)}</section>
  <section class="panel"><h2><span class="l">${ic('graduation-cap')}Teacher profiles</span></h2><p class="muted">Teachers, and whether their qualifications are shown to families, are managed in the Teachers tab.</p>${btn('Go to Teachers', '/admin/teachers', 'btn-outline')}</section></div>`), AR);
Actions.faqNew = () => openModal({ title: 'Add FAQ', body: faqForm(null) });
Actions.faqEdit = t => openModal({ title: 'Edit FAQ', body: faqForm(S.faqs.find(x => x.id === t.dataset.id)) });
Actions.faqDel = async t => { await saveSitePart({ faqs: S.faqs.filter(x => x.id !== t.dataset.id) }, 'FAQ deleted.'); };
Forms.faqForm = async (f, v) => {
  const e = {}; if (!v.q) e.q = 'Enter the question.'; if (!v.a) e.a = 'Enter the answer.'; if (!showErrors(f, e)) return;
  const faqs = f.dataset.id ? S.faqs.map(x => x.id === f.dataset.id ? { ...x, cat: v.cat, q: v.q, a: v.a } : x) : [...S.faqs, { id: uid('f'), cat: v.cat, q: v.q, a: v.a }];
  if (await saveSitePart({ faqs }, 'FAQ saved for every visitor.')) closeModal();
};
Actions.testiNew = () => openModal({ title: 'Add testimonial', body: testiForm(null) });
Actions.testiEdit = t => openModal({ title: 'Edit testimonial', body: testiForm((S.testimonials || []).find(x => x.id === t.dataset.id)) });
Actions.testiDel = async t => { await saveSitePart({ testimonials: (S.testimonials || []).filter(x => x.id !== t.dataset.id) }, 'Testimonial deleted.'); };
Forms.testiForm = async (f, v) => {
  const e = {}; if (!v.q) e.q = 'Enter what they said.'; if (!v.by) e.by = 'Enter their name.'; if (!showErrors(f, e)) return;
  const row = { id: f.dataset.id || uid('t'), q: v.q, by: v.by, role: v.role, place: v.place, pub: !!v.pub };
  const list = f.dataset.id ? (S.testimonials || []).map(x => x.id === row.id ? row : x) : [...(S.testimonials || []), row];
  if (await saveSitePart({ testimonials: list }, 'Testimonial saved.')) closeModal();
};
Changes.storiesShown = async el => { await saveSitePart({ storiesShown: el.checked }, el.checked ? 'Sample stories are now shown.' : 'Sample stories are hidden.'); };
Forms.legalForm = async (f, v) => {
  const k = f.dataset.k, paras = (v.text || '').split('\n').map(x => x.trim()).filter(Boolean);
  if (!paras.length) { toast('Write at least one paragraph.'); return; }
  await saveSitePart({ legal: { [k]: { paras, final: !!v.final } } }, `${LEGAL[k][0]} saved.`);
};
Changes.toggleTeacher = async el => {
  const t = userById(el.dataset.id);
  if (LIVE_BACKEND && t.live) { const r = await api('teachers', { method: 'PATCH', body: { id: t.id, publish: el.checked } }); if (!r.ok) { el.checked = !el.checked; toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } }
  t.publish = el.checked; save(); toast(el.checked ? `${t.name}'s qualifications are now shown to families.` : `${t.name}'s qualifications are now hidden.`);
};

/* ---- support queue ---- */
function adminSupport(p, q, u) {
  const tab = q.tab === 'all' ? 'all' : p.id || q.tab === 'messages' ? 'messages' : 'enquiries';
  let body, active = null;
  if (tab === 'messages') { const list = myThreads(u); active = p.id ? openThread(u, p.id) : (window.innerWidth > 820 && list[0] ? openThread(u, list[0].id) : null); body = messagesPane(u, list, active, '/admin/support', '/admin/message-new'); }
  else if (tab === 'all') body = allConversationsPane();
  else body = h`${LIVE_BACKEND ? h`<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-outline btn-sm" data-act="enqRefresh">${ic('refresh')}Refresh</button></div>` : ''}${tableHTML(['Ref', 'From', 'Topic', 'Team', 'Message', 'Status'], [...S.enquiries].reverse().map(x => h`<tr>${td('Ref', x.ref)}${td('From', h`<strong>${x.name}</strong><br><span class="small muted">${x.email}</span>`)}${td('Topic', x.topic)}${td('Team', x.team)}${td('Message', x.message)}${td('Status', h`<select class="sel" data-on="enqStatus" data-id="${x.id}" aria-label="Status for ${x.ref}" style="min-width:130px">${['New', 'Open', 'Resolved'].map(s => h`<option ${x.status === s ? raw('selected') : ''}>${s}</option>`)}</select>`)}</tr>`), { plain: true, empty: 'No enquiries yet.' })}`;
  const page = adminPage('Support Queue', 'headset', 'Enquiries are labelled and routed to the right team', h`<div class="tabs"><a href="#/admin/support" ${tab === 'enquiries' ? raw('aria-current="page"') : ''}>Enquiries</a><a href="#/admin/support?tab=messages" ${tab === 'messages' ? raw('aria-current="page"') : ''}>MEA inbox</a><a href="#/admin/support?tab=all" ${tab === 'all' ? raw('aria-current="page"') : ''}>All conversations</a></div>${body}`);
  page.after = () => { if (LIVE_BACKEND && tab === 'messages') { liveRefresh(refreshThreads(u, p.id)); } if (LIVE_BACKEND && tab === 'all') liveRefresh(loadAllThreads()); };
  return page;
}
R('/admin/support', adminSupport, AR); R('/admin/support/:id', adminSupport, AR);
/* Read-only view of every conversation — including between teachers and families — for
   safeguarding. Reading here doesn't mark anything as read for the people in it. */
async function loadAllThreads() { const r = await api('messages?all=1'); UI.allThreads = r.ok ? r.data.threads : []; }
function allConversationsPane() {
  const list = UI.allThreads, open = UI.auditOpen;
  if (!list) return h`<p class="muted">Loading…</p>`;
  const who = id => id === 'admin' ? 'MEA Support Team' : (userById(id) || { name: 'Unknown' }).name;
  return h`<p class="muted">Every conversation on the site, read-only — for safeguarding checks. Opening one here doesn't mark it as read for the people in it.</p>
  <div class="msgs ${open ? 'has-conv' : ''}"><div class="lst">${list.length ? list.map(t => h`<a class="th" href="#" data-act="auditOpen" data-id="${t.id}" ${open && open.id === t.id ? raw('aria-current="true"') : ''} style="text-decoration:none;color:inherit"><b><span>${who(t.parentId)} ↔ ${who(t.staffId)}</span></b><div class="small strong">${t.subject}</div><span class="small muted">${t.lastAt || t.createdAt ? fmtDate(new Date(t.lastAt || t.createdAt).toISOString().slice(0, 10), 'dmy') : ''}</span></a>`) : raw('<p class="muted" style="padding:16px">No conversations yet.</p>')}</div>
  <div class="conv">${open ? h`<div class="hd">${open.subject} <span class="muted small" style="font-weight:400">· ${who(open.parentId)} ↔ ${who(open.staffId)} · read-only</span></div><div class="bd">${(open.messages || []).map(m => h`<div class="bub ${m.from === open.parentId ? '' : 'me'}">${m.body}<small>${who(m.from)} · ${new Date(m.at).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>`)}</div>` : h`<div class="bd" style="align-items:center;justify-content:center;color:var(--muted)">Select a conversation</div>`}</div></div>`;
}
Actions.auditOpen = async (t, e) => { if (e) e.preventDefault(); const th = (UI.allThreads || []).find(x => x.id === t.dataset.id); const r = await api('messages?audit=1&thread=' + encodeURIComponent(t.dataset.id)); UI.auditOpen = { ...th, messages: r.ok ? r.data.messages : [] }; render({ keepScroll: true }); };
Actions.enqRefresh = async () => { toast('Checking for new enquiries…'); await mirrorEnquiries(me()); render({ keepScroll: true }); toast('Up to date.'); };
Changes.enqStatus = async el => {
  const q = S.enquiries.find(x => x.id === el.dataset.id);
  if (LIVE_BACKEND && q.live) {
    const r = await api('contact', { method: 'PATCH', body: { id: q.id, status: el.value } });
    if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; }
  }
  q.status = el.value; save(); toast('Status updated.');
};

/* ---- reports ----
   Everything in one place: an overview with charts and key numbers, then enrolments,
   families, money, classes & teachers, and the activity log. One row of filters (time
   range, education system, subject) applies to every tab. Children and parents are
   clickable everywhere and open a summary. Charts are plain SVG with hover tooltips,
   and every chart has the table it came from beside or below it. */
const REP_C = ['#0672AB', '#D1174D'];   // brand blue, brand pink — checked for colour-blind separation
const monthKey = iso => (iso || '').slice(0, 7);
function repMonths(n) { return Array.from({ length: n }, (_, i) => { const d = new Date(todayISO() + 'T12:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - (n - 1 - i)); return d.toISOString().slice(0, 7); }); }
const mLabel = m => new Date(m + '-01T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
const startedOn = e => e.activeFrom || (['Active', 'Completed', 'Withdrawn', 'Awaiting Payment'].includes(e.status) ? e.created : '');
const everStarted = e => ['Active', 'Completed', 'Withdrawn'].includes(e.status) || !!e.activeFrom;
function repFilter(q) {
  const F = { range: [3, 6, 12].includes(+q.range) ? +q.range : 6, sys: q.system || '', subject: q.subject || '', level: q.level || '' };
  F.months = repMonths(F.range); F.from = F.months[0] + '-01';
  F.matchClass = cl => { const co = clsCourse(cl); return (!F.sys || co.sys === F.sys) && (!F.subject || co.subject === F.subject) && (!F.level || co.level === F.level); };
  F.enrolments = S.enrolments.filter(e => childById(e.childId) && classById(e.classId) && F.matchClass(classById(e.classId)));
  return F;
}
/* ---- small SVG charts ---- */
function barChart({ labels, series, fmt = v => String(v), height = 220, title, empty = 'Nothing in this period yet.' }) {
  if (!series.some(s => s.values.some(v => v > 0))) return h`<figure class="chart-fig">${title ? h`<figcaption>${title}</figcaption>` : ''}<p class="muted small" style="padding:30px 0;text-align:center">${empty}</p></figure>`;
  const W = 520, H = height, pl = 44, pr = 8, pt = 10, pb = 26, max = Math.max(1, ...series.flatMap(s => s.values));
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); return [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= max) || max; })();
  const ih = H - pt - pb, iw = W - pl - pr, gw = iw / labels.length, n = series.length, bw = Math.min(28, (gw - 10) / n - 2);
  const y = v => pt + ih - (v / nice) * ih, ticks = [0, 0.25, 0.5, 0.75, 1].map(f => f * nice);
  const bar = (x, v, c, tip) => { const top = y(v), hgt = pt + ih - top; if (hgt <= 0) return ''; const r = Math.min(4, hgt, bw / 2); return `<path d="M${x},${pt + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${pt + ih} Z" fill="${c}" data-tip="${esc(tip)}"></path>`; };
  const marks = labels.map((l, i) => series.map((s, j) => bar(pl + i * gw + (gw - (n * bw + (n - 1) * 2)) / 2 + j * (bw + 2), s.values[i], s.color, `${l} · ${s.name}: ${fmt(s.values[i])}`)).join('')).join('');
  const svg = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(title || '')}">${ticks.map(t => `<line x1="${pl}" x2="${W - pr}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end" class="tick">${esc(fmt(t))}</text>`).join('')}${marks}<line x1="${pl}" x2="${W - pr}" y1="${pt + ih}" y2="${pt + ih}" class="axis"/>${labels.map((l, i) => `<text x="${pl + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle" class="tick">${esc(l)}</text>`).join('')}</svg>`;
  return h`<figure class="chart-fig">${title ? h`<figcaption>${title}</figcaption>` : ''}${series.length > 1 ? h`<div class="legend">${series.map(s => h`<span><i style="background:${s.color}"></i>${s.name}</span>`)}</div>` : ''}${raw(svg)}</figure>`;
}
function hBars({ rows, fmt = v => String(v), title, color = REP_C[0], empty = 'Nothing to show yet.' }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return h`<figure class="chart-fig">${title ? h`<figcaption>${title}</figcaption>` : ''}${rows.length ? h`<div class="hbars">${rows.map(r => h`<div class="hb" data-tip="${r.label}: ${fmt(r.value)}${r.sub ? ' · ' + r.sub : ''}"><span class="hb-l">${r.label}</span><span class="hb-t"><span class="hb-f" style="width:${Math.max(r.value ? 2 : 0, r.value / max * 100)}%;background:${r.color || color}"></span></span><span class="hb-v">${fmt(r.value)}</span></div>`)}</div>` : h`<p class="muted small">${empty}</p>`}</figure>`;
}
const kpi = (icon, c, label, val, sub) => h`<div class="sum"><span class="ico c-${c}">${ic(icon)}</span><div><div class="lab">${label}</div><div class="val">${val}</div>${sub ? h`<div class="sm">${sub}</div>` : ''}</div></div>`;
const repPct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
const childLink = k => h`<button class="link-btn" data-act="repChild" data-id="${k.id}">${k.first} ${k.last}</button>`;
const parentLink = id => userById(id) ? h`<button class="link-btn" data-act="repParent" data-id="${id}">${pname(id)}</button>` : pname(id);

function repOverview(F) {
  const E = F.enrolments, inMonths = iso => iso && iso >= F.from;
  const activeNow = E.filter(e => e.status === 'Active'), students = new Set(activeNow.map(e => e.childId)), families = new Set([...students].map(id => childById(id).parentId));
  const started = E.filter(e => inMonths(startedOn(e))), left = E.filter(e => ['Withdrawn', 'Completed'].includes(e.status) && inMonths(e.endedOn));
  const requests = E.filter(e => inMonths(e.created)), converted = requests.filter(everStarted);
  const freeOnly = E.filter(e => e.freeOnly && everStarted(e)), freeCont = freeOnly.filter(f => S.enrolments.some(x => x.childId === f.childId && x.id !== f.id && !x.freeOnly && (x.created || '') >= (f.created || '') && everStarted(x)));
  const inv = S.invoices.filter(i => i.status !== 'Cancelled'), paidIn = inv.filter(i => inMonths(i.paidOn)), revenue = paidIn.reduce((a, i) => a + invoiceTotals(i).total, 0) - inv.reduce((a, i) => a + (i.refunds || []).filter(r => inMonths(r.date)).reduce((x, r) => x + r.amount, 0), 0);
  const running = S.classes.filter(c => c.status === 'Running' && F.matchClass(c) && !isO2OClass(c)), fill = running.length ? Math.round(running.reduce((a, c) => a + Math.min(1, activeCount(c) / (c.capacity || 1)), 0) / running.length * 100) : 0;
  const perMonth = F.months.map(m => ({ m, s: E.filter(e => monthKey(startedOn(e)) === m).length, l: E.filter(e => ['Withdrawn', 'Completed'].includes(e.status) && monthKey(e.endedOn) === m).length, paid: inv.filter(i => monthKey(i.paidOn) === m).reduce((a, i) => a + invoiceTotals(i).total, 0) }));
  const bySubject = Object.entries(activeNow.reduce((a, e) => { const s = subj(clsCourse(classById(e.classId)).subject).name; a[s] = (a[s] || 0) + 1; return a; }, {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 10);
  const byLevel = Object.entries(activeNow.reduce((a, e) => { const s = levelName(clsCourse(classById(e.classId)).level); a[s] = (a[s] || 0) + 1; return a; }, {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const reasons = Object.entries(E.filter(e => e.endReason && inMonths(e.endedOn)).reduce((a, e) => { a[e.endReason] = (a[e.endReason] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const billing = ['month', 'term', 'custom'].map(p => ({ label: { month: 'Monthly', term: 'Termly', custom: 'Custom / set lessons' }[p], value: activeNow.filter(e => (e.billingPeriod || 'month') === p && !e.freeOnly).length }));
  return h`<div class="sumcards">${kpi('users', 'blue', 'Active students', students.size, `${plural(families.size, 'family', 'families')} · ${plural(activeNow.length, 'place')}`)}${kpi('user-plus', 'green', 'Started', started.length, `last ${F.range} months`)}${kpi('log-out', 'pink', 'Left / finished', left.length, `last ${F.range} months`)}${kpi('check-square', 'yellow', 'Requests that started', repPct(converted.length, requests.length), `${converted.length} of ${requests.length} requests`)}</div>
  <div class="sumcards">${canAdmin('invoices') ? kpi('credit-card', 'green', 'Received', money(revenue), `last ${F.range} months, after refunds`) : ''}${canAdmin('invoices') ? kpi('alert-triangle', 'pink', 'Outstanding', money(inv.filter(i => i.status === 'Due').reduce((a, i) => a + invoiceTotals(i).total, 0)), plural(inv.filter(isOverdue).length, 'overdue invoice')) : ''}${kpi('bar-chart', 'blue', 'Average class fill', fill + '%', plural(running.length, 'group class', 'group classes'))}${kpi('sparkles', 'purple', 'Free lesson → stayed', repPct(freeCont.length, freeOnly.length), `${freeCont.length} of ${plural(freeOnly.length, 'free-lesson booking')} booked more`)}</div>
  <div class="rep-grid">
    <section class="panel">${barChart({ title: 'Students starting and leaving, per month', labels: F.months.map(mLabel), series: [{ name: 'Started', color: REP_C[0], values: perMonth.map(x => x.s) }, { name: 'Left or finished', color: REP_C[1], values: perMonth.map(x => x.l) }] })}</section>
    ${canAdmin('invoices') ? h`<section class="panel">${barChart({ title: 'Money received per month', labels: F.months.map(mLabel), series: [{ name: 'Paid', color: REP_C[0], values: perMonth.map(x => Math.round(x.paid)) }], fmt: v => money(v) })}</section>` : ''}
    <section class="panel">${hBars({ title: 'Active places by subject', rows: bySubject })}</section>
    <section class="panel">${hBars({ title: 'Active places by level', rows: byLevel })}</section>
    <section class="panel">${hBars({ title: 'How families pay (active places)', rows: billing })}</section>
    <section class="panel"><figure class="chart-fig"><figcaption>Why places ended (last ${F.range} months)</figcaption>${reasons.length ? h`<div class="list">${reasons.map(([r, n]) => h`<div class="li"><div class="grow small">${r}</div><strong>${n}</strong></div>`)}</div>` : h`<p class="muted small">No reasons recorded yet. Reasons are kept from now on whenever a place ends.</p>`}</figure></section>
  </div>`;
}
function repEnrolments(F, q) {
  const st = q.status || '', term = (UI.repq || '').toLowerCase();
  const rows = F.enrolments.filter(e => (!st || e.status === st)).map(e => ({ e, k: childById(e.childId), cl: classById(e.classId) })).filter(x => !term || (x.k.first + ' ' + x.k.last + ' ' + pname(x.k.parentId) + ' ' + clsCourse(x.cl).title).toLowerCase().includes(term)).sort((a, b) => (b.e.created || '').localeCompare(a.e.created || ''));
  UI.reportCsv = [['Child', 'Stage', 'Parent', 'Parent email', 'Course', 'Subject', 'Level', 'Class time', 'Teacher', 'Status', 'Billing', 'Fee per lesson', 'Requested', 'Started', 'Ended', 'Reason', 'Free first lesson'], ...rows.map(({ e, k, cl }) => { const co = clsCourse(cl), p = userById(k.parentId) || {}; return [k.first + ' ' + k.last, k.stage, pname(k.parentId), p.email || '', co.title, subj(co.subject).name, levelName(co.level), schedText(cl).short, teacherName(cl), e.status, billingChoice(e, cl).label, classFee(cl), e.created || '', startedOn(e) || '', e.endedOn || '', e.endReason || '', e.freeLessonApplied ? 'Yes' : 'No']; })];
  const counts = ['Pending Confirmation', 'Waitlisted', 'Awaiting Payment', 'Active', 'Completed', 'Withdrawn', 'Declined'].map(s => [s, F.enrolments.filter(e => e.status === s).length]);
  return h`<div class="toolbar"><div class="pills" role="group" aria-label="Filter by status"><button class="pill" data-act="repStatus" data-s="" aria-pressed="${!st}">All (${F.enrolments.length})</button>${counts.map(([s, n]) => h`<button class="pill" data-act="repStatus" data-s="${s}" aria-pressed="${st === s}">${s} (${n})</button>`)}</div><div class="grow"></div>${searchBox('repq', UI.repq, 'repSearch', 'Search child, parent or course')}<button class="btn btn-outline btn-sm" data-act="copyCsv">${ic('copy')}Copy as CSV</button></div>
  <p class="muted small">${plural(rows.length, 'place')}. Click a child or parent for their summary, or a row's Details for its history. Copy as CSV includes every column (paste into Excel or Google Sheets).</p>
  ${tableHTML(['Child', 'Parent', 'Course', 'Teacher', 'Billing', 'Status', 'Started', 'Ended', ''], rows.slice(0, 200).map(({ e, k, cl }) => h`<tr>${td('Child', h`${childLink(k)}<br><span class="small muted">${k.stage}</span>`)}${td('Parent', parentLink(k.parentId))}${td('Course', h`${clsCourse(cl).title}<br><span class="small muted">${schedText(cl).short}</span>`)}${td('Teacher', teacherName(cl))}${td('Billing', billingChoice(e, cl).label)}${td('Status', h`${statusChip(e.status)}${e.endReason ? h`<div class="small muted">${e.endReason}</div>` : ''}`)}${td('Started', startedOn(e) ? fmtDate(startedOn(e), 'dmy') : '—')}${td('Ended', e.endedOn ? fmtDate(e.endedOn, 'dmy') : '—')}${td('', h`<button class="btn btn-ghost btn-sm" data-act="aeDetails" data-id="${e.id}">Details</button>`, 'act')}</tr>`), { plain: true, empty: 'No places match.' })}${rows.length > 200 ? h`<p class="form-note">Showing the newest 200 — Copy as CSV has all ${rows.length}.</p>` : ''}`;
}
function parentMoney(id) { const inv = S.invoices.filter(i => i.parentId === id && i.status !== 'Cancelled'); return { invoiced: inv.reduce((a, i) => a + invoiceTotals(i).total, 0), paid: inv.filter(i => ['Paid', 'Part refunded', 'Refunded'].includes(i.status)).reduce((a, i) => a + invoiceTotals(i).total - (i.refunds || []).reduce((x, r) => x + r.amount, 0), 0), due: inv.filter(i => i.status === 'Due').reduce((a, i) => a + invoiceTotals(i).total, 0), over: inv.filter(isOverdue).length }; }
function repFamilies(F, q) {
  const who = q.who === 'children' ? 'children' : 'parents', term = (UI.repq || '').toLowerCase();
  const head = h`<div class="toolbar"><div class="seg" role="group"><button data-act="repWho" data-w="parents" aria-pressed="${who === 'parents'}">Parents</button><button data-act="repWho" data-w="children" aria-pressed="${who === 'children'}">Children</button></div><div class="grow"></div>${searchBox('repq', UI.repq, 'repSearch', 'Search by name or email')}<button class="btn btn-outline btn-sm" data-act="copyCsv">${ic('copy')}Copy as CSV</button></div>`;
  if (who === 'children') {
    const kids = S.children.filter(k => !term || (k.first + ' ' + k.last).toLowerCase().includes(term)).map(k => { const en = S.enrolments.filter(e => e.childId === k.id && classById(e.classId)); return { k, cur: en.filter(e => ['Active', 'Awaiting Payment'].includes(e.status)), past: en.filter(e => ['Completed', 'Withdrawn'].includes(e.status)), first: en.map(startedOn).filter(Boolean).sort()[0] || '' }; }).sort((a, b) => b.cur.length - a.cur.length || a.k.first.localeCompare(b.k.first));
    UI.reportCsv = [['Child', 'Stage', 'System', 'Parent', 'Current courses', 'Past courses', 'First started'], ...kids.map(x => [x.k.first + ' ' + x.k.last, x.k.stage, SYS[x.k.sys].short, pname(x.k.parentId), x.cur.map(e => clsCourse(classById(e.classId)).title).join('; '), x.past.map(e => clsCourse(classById(e.classId)).title).join('; '), x.first])];
    return h`${head}${tableHTML(['Child', 'Stage', 'Parent', 'Current courses', 'Past courses', 'First started'], kids.slice(0, 200).map(x => h`<tr>${td('Child', childLink(x.k))}${td('Stage', `${x.k.stage} · ${SYS[x.k.sys].short}`)}${td('Parent', parentLink(x.k.parentId))}${td('Current courses', x.cur.length ? x.cur.map(e => clsCourse(classById(e.classId)).title).join(', ') : '—')}${td('Past courses', x.past.length)}${td('First started', x.first ? fmtDate(x.first, 'dmy') : '—')}</tr>`), { plain: true, empty: 'No children match.' })}`;
  }
  const ps = S.users.filter(x => x.role === 'parent' && (!term || (x.name + ' ' + x.email).toLowerCase().includes(term))).map(p => ({ p, kids: childrenOf(p.id), places: S.enrolments.filter(e => e.status === 'Active' && childrenOf(p.id).some(k => k.id === e.childId)).length, m: parentMoney(p.id) })).sort((a, b) => b.places - a.places || a.p.name.localeCompare(b.p.name));
  UI.reportCsv = [['Parent', 'Email', 'Phone', 'Children', 'Active places', 'Invoiced', 'Paid', 'Outstanding', 'Overdue invoices', 'Joined', 'Discounts waiting'], ...ps.map(x => [x.p.name, x.p.email, x.p.phone || '', x.kids.map(k => k.first).join('; '), x.places, x.m.invoiced.toFixed(2), x.m.paid.toFixed(2), x.m.due.toFixed(2), x.m.over, x.p.created || '', (x.p.discounts || []).filter(d => !d.usedOn).map(d => discountLabel(d.type)).join('; ')])];
  return h`${head}${tableHTML(['Parent', 'Children', 'Active places', ...(canAdmin('invoices') ? ['Paid', 'Outstanding'] : []), 'Joined'], ps.slice(0, 200).map(x => h`<tr>${td('Parent', h`${parentLink(x.p.id)}<br><span class="small muted">${x.p.email}</span>`)}${td('Children', x.kids.length ? raw(x.kids.map(k => String(childLink(k))).join(', ')) : '—')}${td('Active places', x.places)}${canAdmin('invoices') ? h`${td('Paid', money(x.m.paid))}${td('Outstanding', x.m.due ? h`<strong>${money(x.m.due)}</strong>${x.m.over ? h` ${chip('overdue', 'chip-pink')}` : ''}` : money(0))}` : ''}${td('Joined', x.p.created ? fmtDate(x.p.created, 'dmy') : '—')}</tr>`), { plain: true, empty: 'No parents match.' })}`;
}
function repMoney(F) {
  const inv = S.invoices.filter(i => i.status !== 'Cancelled');
  const rows = F.months.map(m => ({ m, invoiced: inv.filter(i => monthKey(i.issued) === m).reduce((a, i) => a + invoiceTotals(i).total, 0), paid: inv.filter(i => monthKey(i.paidOn) === m).reduce((a, i) => a + invoiceTotals(i).total, 0), refunded: inv.reduce((a, i) => a + (i.refunds || []).filter(r => monthKey(r.date) === m).reduce((x, r) => x + r.amount, 0), 0) }));
  const due = inv.filter(i => i.status === 'Due'), over = due.filter(isOverdue);
  const wp = periodMonth(todayISO(), SITE.wageMonthStart), wages = realTeachers().reduce((a, t) => a + teacherHours(t.id, wp, SITE.wagesFrom === 'attendance' && UI.attTaken && UI.attTaken.key === wp.start ? UI.attTaken.set : null).hours * (+t.hourlyRate || 0), 0);
  const byCourse = Object.entries(inv.filter(i => i.paidOn && i.paidOn >= F.from).flatMap(i => i.lines || []).filter(l => l.amount > 0).reduce((a, l) => { const k = (l.desc || '').split(' (')[0] || 'Other'; a[k] = (a[k] || 0) + Number(l.amount); return a; }, {})).map(([label, value]) => ({ label, value: Math.round(value) })).sort((a, b) => b.value - a.value).slice(0, 10);
  const discounts = inv.filter(i => i.issued >= F.from).flatMap(i => i.lines || []).filter(l => l.amount < 0).reduce((a, l) => a - l.amount, 0);
  UI.reportCsv = [['Month', 'Invoiced', 'Paid', 'Refunded', 'Net received'], ...rows.map(r => [r.m, r.invoiced.toFixed(2), r.paid.toFixed(2), r.refunded.toFixed(2), (r.paid - r.refunded).toFixed(2)])];
  return h`<div class="sumcards">${kpi('credit-card', 'yellow', 'Outstanding now', money(due.reduce((a, i) => a + invoiceTotals(i).total, 0)), plural(due.length, 'invoice'))}${kpi('alert-triangle', 'pink', 'Overdue', money(over.reduce((a, i) => a + invoiceTotals(i).total, 0)), plural(over.length, 'invoice'))}${kpi('graduation-cap', 'blue', 'Teacher pay this month', money(wages), periodLabel(wp, SITE.wageMonthStart))}${kpi('sparkles', 'green', 'Discounts given', money(discounts), `last ${F.range} months`)}</div>
  <div class="rep-grid"><section class="panel">${barChart({ title: 'Invoiced and paid per month', labels: rows.map(r => mLabel(r.m)), series: [{ name: 'Invoiced', color: REP_C[0], values: rows.map(r => Math.round(r.invoiced)) }, { name: 'Paid', color: REP_C[1], values: rows.map(r => Math.round(r.paid)) }], fmt: v => money(v) })}</section>
  <section class="panel">${hBars({ title: `Paid by course (last ${F.range} months)`, rows: byCourse, fmt: v => money(v) })}</section></div>
  <div class="row" style="justify-content:flex-end;margin:10px 0"><button class="btn btn-outline btn-sm" data-act="copyCsv">${ic('copy')}Copy table as CSV</button></div>
  ${tableHTML(['Month', 'Invoiced', 'Paid', 'Refunded', 'Net received'], rows.slice().reverse().map(r => h`<tr>${td('Month', fmtDate(r.m + '-01', 'my'))}${td('Invoiced', money(r.invoiced))}${td('Paid', money(r.paid))}${td('Refunded', money(r.refunded))}${td('Net received', h`<strong>${money(r.paid - r.refunded)}</strong>`)}</tr>`), { plain: true })}
  <p class="form-note">"Paid" counts invoices by the date they were paid. Cancelled invoices aren't included.</p>`;
}
function repClasses(F) {
  const classes = S.classes.filter(c => c.status === 'Running' && F.matchClass(c)).map(c => ({ c, act: activeCount(c), pend: S.enrolments.filter(e => e.classId === c.id && ['Pending Confirmation', 'Awaiting Payment'].includes(e.status)).length, wl: S.enrolments.filter(e => e.classId === c.id && e.status === 'Waitlisted').length, past: pastStudentsOf([c.id]).length })).sort((a, b) => b.act / (b.c.capacity || 1) - a.act / (a.c.capacity || 1));
  const wp = periodMonth(todayISO(), SITE.wageMonthStart);
  const teachers = realTeachers().map(t => { const mine = S.classes.filter(c => c.teacherId === t.id), ids = mine.map(c => c.id); return { t, classes: mine.filter(c => c.status === 'Running').length, students: new Set(S.enrolments.filter(e => ids.includes(e.classId) && e.status === 'Active').map(e => e.childId)).size, past: new Set(pastStudentsOf(ids).map(e => e.childId)).size, hours: teacherHours(t.id, wp, null).hours }; }).sort((a, b) => b.students - a.students);
  UI.reportCsv = [['Class', 'Time', 'Teacher', 'Active', 'Pending', 'Waitlist', 'Capacity', 'Past students'], ...classes.map(x => [clsCourse(x.c).title, schedText(x.c).short, teacherName(x.c), x.act, x.pend, x.wl, x.c.capacity, x.past])];
  return h`<section class="panel" style="margin-bottom:18px">${hBars({ title: 'How full each running class is', rows: classes.filter(x => !isO2OClass(x.c)).slice(0, 15).map(x => ({ label: `${clsCourse(x.c).title} · ${schedText(x.c).short}`, value: Math.round(x.act / (x.c.capacity || 1) * 100), sub: `${x.act} of ${x.c.capacity}` })), fmt: v => v + '%' })}</section>
  <div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-outline btn-sm" data-act="copyCsv">${ic('copy')}Copy classes as CSV</button></div>
  ${tableHTML(['Class', 'Teacher', 'Active', 'Pending', 'Waitlist', 'Capacity', 'Past students', ''], classes.map(x => h`<tr>${td('Class', h`<strong>${clsCourse(x.c).title}</strong>${isO2OClass(x.c) ? h` ${chip('1:1', 'chip-purple')}` : ''}<br><span class="small muted">${schedText(x.c).short}</span>`)}${td('Teacher', teacherName(x.c))}${td('Active', x.act)}${td('Pending', x.pend)}${td('Waitlist', x.wl)}${td('Capacity', x.c.capacity)}${td('Past students', x.past)}${td('', h`<button class="btn btn-ghost btn-sm" data-act="acEdit" data-id="${x.c.id}">Students &amp; history</button>`, 'act')}</tr>`), { plain: true, empty: 'No running classes match.' })}
  <h2 style="margin:22px 0 10px;font-size:1.1rem">Teachers</h2>
  ${tableHTML(['Teacher', 'Running classes', 'Current students', 'Past students', `Hours (${periodLabel(wp, SITE.wageMonthStart)})`, ''], teachers.map(x => h`<tr>${td('Teacher', h`<strong>${x.t.name}</strong>`)}${td('Running classes', x.classes)}${td('Current students', x.students)}${td('Past students', x.past)}${td('Hours', x.hours)}${td('', h`<button class="btn btn-ghost btn-sm" data-act="repTeacher" data-id="${x.t.id}">Students</button>`, 'act')}</tr>`), { plain: true, empty: 'No teachers yet.' })}`;
}
/* Summaries that open from any child or parent name in Reports. */
Actions.repChild = t => {
  const k = childById(t.dataset.id); if (!k) return;
  const en = S.enrolments.filter(e => e.childId === k.id && classById(e.classId)).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  openModal({ title: `${k.first} ${k.last}`, wide: true, body: h`<dl class="kv"><dt>Stage</dt><dd>${k.stage} · ${SYS[k.sys].short}</dd><dt>Parent</dt><dd>${parentLink(k.parentId)}</dd><dt>Courses</dt><dd>${en.filter(e => e.status === 'Active').length} current, ${en.filter(e => ['Completed', 'Withdrawn'].includes(e.status)).length} past</dd></dl>
    ${tableHTML(['Course', 'Teacher', 'Status', 'Started', 'Ended', ''], en.map(e => { const cl = classById(e.classId); return h`<tr>${td('Course', h`${clsCourse(cl).title}<br><span class="small muted">${schedText(cl).short}</span>`)}${td('Teacher', teacherName(cl))}${td('Status', h`${statusChip(e.status)}${e.endReason ? h`<div class="small muted">${e.endReason}</div>` : ''}`)}${td('Started', startedOn(e) ? fmtDate(startedOn(e), 'dmy') : '—')}${td('Ended', e.endedOn ? fmtDate(e.endedOn, 'dmy') : '—')}${td('', h`<button class="btn btn-ghost btn-sm" data-act="aeDetails" data-id="${e.id}">History</button>`, 'act')}</tr>`; }), { plain: true, empty: 'No courses yet.' })}`,
    foot: h`<a class="btn btn-outline" href="#/admin/families/child/${k.id}" data-act="closeModal">Open full profile</a><button class="btn btn-primary" data-act="closeModal">Close</button>` });
};
Actions.repParent = t => {
  const p = userById(t.dataset.id); if (!p) return; const ks = childrenOf(p.id), m = parentMoney(p.id), inv = S.invoices.filter(i => i.parentId === p.id).sort((a, b) => (b.issued || '').localeCompare(a.issued || '')).slice(0, 8);
  openModal({ title: p.name, wide: true, body: h`<dl class="kv"><dt>Email</dt><dd>${p.email}</dd><dt>Phone</dt><dd>${p.phone || '—'}</dd><dt>Joined</dt><dd>${p.created ? fmtDate(p.created, 'dmy') : '—'}</dd><dt>Children</dt><dd>${ks.length ? raw(ks.map(k => String(childLink(k)) + ` (${esc(k.stage)})`).join(', ')) : 'None yet'}</dd>${canAdmin('invoices') ? h`<dt>Paid so far</dt><dd>${money(m.paid)}</dd><dt>Outstanding</dt><dd>${money(m.due)}${m.over ? ` (${plural(m.over, 'overdue invoice')})` : ''}</dd>` : ''}${(p.discounts || []).some(d => !d.usedOn) ? h`<dt>Discounts waiting</dt><dd>${p.discounts.filter(d => !d.usedOn).map(d => discountLabel(d.type)).join(', ')}</dd>` : ''}</dl>
    ${canAdmin('invoices') && inv.length ? h`<h3 class="h3s" style="margin-top:12px">Recent invoices</h3>${tableHTML(['Invoice', 'Period', 'Total', 'Status'], inv.map(i => h`<tr>${td('Invoice', i.id)}${td('Period', i.period)}${td('Total', money(invoiceTotals(i).total))}${td('Status', i.status === 'Due' && isOverdue(i) ? statusChip('Overdue') : statusChip(i.status))}</tr>`), { plain: true })}` : ''}`,
    foot: h`<a class="btn btn-outline" href="#/admin/families/parent/${p.id}" data-act="closeModal">Open full profile</a><button class="btn btn-primary" data-act="closeModal">Close</button>` });
};
Actions.repTeacher = t => {
  const te = userById(t.dataset.id), ids = S.classes.filter(c => c.teacherId === te.id).map(c => c.id), now = S.enrolments.filter(e => ids.includes(e.classId) && e.status === 'Active' && childById(e.childId)), past = pastStudentsOf(ids);
  openModal({ title: `${te.name}: students`, wide: true, body: h`<h3 class="h3s">Current students (${now.length})</h3>${now.length ? h`<div class="list">${now.map(e => { const k = childById(e.childId); return h`<div class="li"><div class="grow"><div class="t">${childLink(k)} <span class="small muted">${k.stage}</span></div><div class="s">${clsCourse(classById(e.classId)).title} · since ${fmtDate(startedOn(e) || e.created, 'dmy')}</div></div></div>`; })}</div>` : h`<p class="muted small">None.</p>`}
    <h3 class="h3s" style="margin-top:12px">Past students (${past.length})</h3>${past.length ? h`<div class="list">${past.map(e => pastLine(e, ids))}</div>` : h`<p class="muted small">None yet.</p>`}`, foot: h`<button class="btn btn-primary" data-act="closeModal">Close</button>` });
};
async function loadAuditLog() { const r = await api('admin-tools?log=1'); UI.auditLog = r.ok ? r.data.log : []; }
function reportsLog() {
  if (!UI.auditLog) return h`<p class="muted">Loading…</p>`;
  const term = (UI.repq || '').toLowerCase(), list = UI.auditLog.filter(l => !term || (l.who + ' ' + l.action + ' ' + (l.detail || '')).toLowerCase().includes(term));
  UI.reportCsv = [['When', 'Who', 'What', 'Details'], ...list.map(l => [new Date(l.at).toISOString(), l.who, l.action, l.detail || ''])];
  return h`<div class="toolbar"><p class="muted" style="margin:0">Who did what in the admin portal, newest first (kept for 12 months).</p><div class="grow"></div>${searchBox('repq', UI.repq, 'repSearch', 'Search the log')}<button class="btn btn-outline btn-sm" data-act="copyCsv">${ic('copy')}Copy as CSV</button></div>${tableHTML(['When', 'Who', 'What', 'Details'], list.map(l => h`<tr>${td('When', new Date(l.at).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}${td('Who', l.who)}${td('What', l.action)}${td('Details', l.detail || '')}</tr>`), { plain: true, empty: 'Nothing logged yet.' })}`;
}
const REP_TABS = [['overview', 'Overview'], ['enrolments', 'Enrolments'], ['families', 'Families'], ['money', 'Money', 'invoices'], ['classes', 'Classes & teachers'], ['log', 'Activity log']];
R('/admin/reports', (p, q, u) => {
  const tabs = REP_TABS.filter(t => !t[2] || canAdmin(t[2])), tab = tabs.some(t => t[0] === q.tab) ? q.tab : 'overview', F = repFilter(q);
  const sel = (id, label, k, cur, opts) => h`<div class="field"><label for="${id}">${label}</label><select class="sel" id="${id}" data-on="rep" data-k="${k}">${opts.map(([v, l]) => h`<option value="${v}" ${String(cur) === String(v) ? raw('selected') : ''}>${l}</option>`)}</select></div>`;
  const filters = ['log'].includes(tab) ? '' : h`<div class="toolbar rep-filters">${sel('rr', 'Time range', 'range', F.range, [[3, 'Last 3 months'], [6, 'Last 6 months'], [12, 'Last 12 months']])}${sel('rs', 'Education system', 'system', F.sys, [['', 'All'], ...Object.values(SYS).map(s => [s.id, s.short])])}${sel('rsub', 'Subject', 'subject', F.subject, [['', 'All subjects'], ...[...new Set(S.courses.map(c => c.subject))].map(s => [s, subj(s).name]).sort((a, b) => a[1].localeCompare(b[1]))])}${sel('rl', 'Level', 'level', F.level, [['', 'All levels'], ...[...new Set(S.courses.map(c => c.level))].map(l => [l, levelName(l)])])}</div>`;
  const body = tab === 'enrolments' ? repEnrolments(F, q) : tab === 'families' ? repFamilies(F, q) : tab === 'money' ? repMoney(F) : tab === 'classes' ? repClasses(F) : tab === 'log' ? reportsLog() : repOverview(F);
  const page = adminPage('Reports', 'bar-chart', 'Numbers, charts and full lists for everything on the site', h`<div class="tabs">${tabs.map(([id, l]) => h`<a href="#/admin/reports${id === 'overview' ? '' : qs({ ...q, tab: id, status: undefined, who: undefined })}" ${tab === id ? raw('aria-current="page"') : ''}>${l}</a>`)}</div>${filters}${body}`);
  page.after = () => {
    if (!LIVE_BACKEND) return;
    if (tab === 'log') liveRefresh(loadAuditLog());
    else liveRefresh(Promise.all([mirrorEnrolments(u), mirrorDirectory(u), canAdmin('invoices') ? mirrorAllInvoices(u) : null]));
  };
  return page;
}, AR);
Changes.rep = el => setQuery({ [el.dataset.k]: el.value });
Actions.repStatus = t => setQuery({ status: t.dataset.s });
Actions.repWho = t => setQuery({ who: t.dataset.w });
Changes.repSearch = el => { UI.repq = el.value; render({ keepScroll: true }); };
Actions.copyCsv = () => {
  const csv = (UI.reportCsv || []).map(r => r.map(c => '"' + String(c ?? '').replace(/"/g, '""') + '"').join(',')).join('\n');
  const ok = () => toast('Copied. Paste it into Excel or Google Sheets.'); const fail = () => { const t = document.createElement('textarea'); t.value = csv; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); ok(); } catch (e) { toast('Copy is not available in this browser.'); } t.remove(); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(csv).then(ok, fail); else fail();
};
/* Hover tooltips for chart marks (anything with data-tip inside a chart). */
(function chartTips() {
  let tip;
  document.addEventListener('pointermove', ev => {
    const el = ev.target.closest && ev.target.closest('.chart-fig [data-tip]');
    if (!el) { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; document.body.appendChild(tip); }
    tip.textContent = el.getAttribute('data-tip'); tip.hidden = false;
    const x = Math.min(ev.clientX + 14, window.innerWidth - tip.offsetWidth - 8), y = ev.clientY - tip.offsetHeight - 12;
    tip.style.left = x + 'px'; tip.style.top = (y < 8 ? ev.clientY + 16 : y) + 'px';
  });
})();

/* ---- setup & integrations ---- */
function copyBlock(id, label) { return h`<div class="doc" style="padding:14px 16px;background:var(--bg-soft);position:relative"><pre id="${id}" style="white-space:pre-wrap;word-break:break-word;margin:0;font-size:.85rem;font-family:ui-monospace,Consolas,monospace">${label}</pre><button class="btn btn-outline btn-sm" style="position:absolute;top:10px;right:10px" data-act="copyBlock" data-target="${id}">${ic('copy')}Copy</button></div>`; }
Actions.copyBlock = t => {
  const text = document.getElementById(t.dataset.target).textContent;
  const done = () => toast('Copied.');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => toast('Could not copy — select the text manually.'));
  else { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Could not copy — select the text manually.'); } ta.remove(); }
};
Actions.recheckBackend = async () => { toast('Checking…'); await detectBackend(); render({ keepScroll: true }); };

/* Settings (was "Setup & Integrations"): website details, discounts, which emails parents
   get, notifications and daily tasks, the moderator's own password, and system status
   (connections that are already done stay out of the way). */
const SETTINGS_TABS = [['site', 'Website'], ['discounts', 'Discounts'], ['emails', 'Emails'], ['tasks', 'Notifications & daily tasks'], ['system', 'System']];
R('/admin/setup', (p, q, u) => {
  const tabs = SETTINGS_TABS.concat(u.mod ? [] : [['import', 'Import timetable']]);
  const tab = tabs.some(t => t[0] === q.tab) ? q.tab : 'site';
  const ok = LIVE_BACKEND;
  const statusCard = ok
    ? h`<div class="alert alert-ok">${ic('check-circle')}<span><strong>Connected.</strong> Accounts, the catalogue, enrolments, homework, messages, resources, attendance, assessments and the contact form are all real and shared — this is running on Netlify's own Functions and Blobs storage.</span></div>`
    : h`<div class="alert alert-warn">${ic('alert-triangle')}<span><strong>Demo mode.</strong> The backend isn't running here, so accounts and data are only saved in this browser. This is normal for a quick preview. Follow the steps below to make it real on your live Netlify site.</span></div>`;
  const emailCard = EMAIL_CONFIGURED
    ? h`<div class="alert alert-ok">${ic('check-circle')}<span><strong>Real email is connected.</strong> New accounts get a genuine verification email, and password reset sends a real link.</span></div>`
    : h`<div class="alert alert-warn">${ic('alert-triangle')}<span><strong>Email isn't connected yet.</strong> New accounts are auto-verified with no email sent — sign-up still works, just without that step. See "3. Real email" below to turn it on.</span></div>`;
  const paymentsCard = PAYMENTS_CONFIGURED
    ? h`<div class="alert alert-ok">${ic('check-circle')}<span><strong>Stripe is connected.</strong> Families can pay real invoices online, by card.</span></div>`
    : h`<div class="alert alert-warn">${ic('alert-triangle')}<span><strong>Online payment isn't connected yet.</strong> Invoices still work — families just see payment instructions instead of a "Pay Now" button. See "4. Online payment" below to turn it on.</span></div>`;
  const allGood = LIVE_BACKEND && EMAIL_CONFIGURED && PAYMENTS_CONFIGURED;
  let body;
  if (tab === 'site') body = h`  <section class="panel" id="site-details"><h2><span class="l">${ic('settings')}Site details</span></h2><p class="muted">Shown across the whole public site and footer. Saves instantly — no redeploy needed.</p>
    <form data-form="siteDetails" novalidate><div class="form-grid">
      ${fld({ name: 'name', label: 'Organisation name', req: 1, value: SITE.name })}${fld({ name: 'tagline', label: 'Tagline', value: SITE.tagline })}
      ${fld({ name: 'phone', label: 'Phone (displayed)', req: 1, value: SITE.phone })}${fld({ name: 'phoneHref', label: 'Phone (link, e.g. +442012345678)', req: 1, value: SITE.phoneHref })}
      ${fld({ name: 'email', label: 'Email address', type: 'email', req: 1, value: SITE.email })}${fld({ name: 'whatsapp', label: 'WhatsApp number (digits only, no +)', value: SITE.whatsapp, hint: 'Leave blank to hide WhatsApp buttons.' })}
      ${fld({ name: 'hours', label: 'Support hours', value: SITE.hours })}
      ${fld({ name: 'facebook', label: 'Facebook URL', value: SITE.social.facebook || '' })}${fld({ name: 'instagram', label: 'Instagram URL', value: SITE.social.instagram || '' })}
      ${fld({ name: 'youtube', label: 'YouTube URL', value: SITE.social.youtube || '' })}${fld({ name: 'linkedin', label: 'LinkedIn URL', value: SITE.social.linkedin || '' })}
      ${fld({ name: 'tiktok', label: 'TikTok URL', value: SITE.social.tiktok || '' })}
    </div><button class="btn btn-primary" type="submit" style="margin-top:16px">Save site details</button></form></section>`;
  else if (tab === 'discounts') body = discountsSettings();
  else if (tab === 'emails') body = parentEmailsSettings();
  else if (tab === 'import') body = importTimetablePanel();
  else if (tab === 'tasks') body = h`${pushPanel('admin')}
  <section class="panel" style="margin-bottom:20px"><h2><span class="l">${ic('clock')}Daily tasks</span></h2><p class="muted">Every morning the site sends lesson reminders for the next day, chases unpaid invoices, takes families off classes once their leaving date has passed, and (if switched on) creates the monthly invoices and releases unpaid held places. ${UI.lastDaily ? h`Last run: <strong>${UI.lastDaily.date}</strong> — ${plural(UI.lastDaily.reminders || 0, 'reminder')}, ${plural(UI.lastDaily.invoiceReminders || 0, 'invoice reminder')}, ${plural(UI.lastDaily.left || 0, 'family', 'families')} left a class.` : ''}</p>${LIVE_BACKEND ? h`<button class="btn btn-outline" data-act="runDaily">${ic('refresh')}Run them now</button>` : ''}</section>`;
  else body = h`${allGood ? h`<div class="alert alert-ok">${ic('check-circle')}<span><strong>Everything is connected:</strong> the backend, email sending and Stripe payments are all working.</span></div>` : h`${statusCard}${emailCard}${paymentsCard}`}
  <div class="row" style="margin:12px 0 20px">${btn2('Check connection again', 'recheckBackend', 'refresh')}</div>
  ${fileStorageSection()}
  <details class="panel" style="margin-top:18px"><summary><strong>Setup guide</strong> <span class="small muted">— how the site was connected (Netlify, admin login, email, Stripe). Only needed if something changes.</span></summary><div style="margin-top:14px">
  <div class="stack">
    <section class="panel"><h2><span class="l">${ic('key')}How this works</span></h2><p class="muted mb0">This site's accounts, catalogue, enrolments, homework and messages all run on <strong>Netlify Functions</strong> (small bits of server code) and <strong>Netlify Blobs</strong> (Netlify's own built-in storage) — both included automatically with any Netlify site, at no extra cost for this scale of use. No account to create, no API key to paste, for any of that. Only real email (step 3) needs a small, optional third-party service.</p></section>

    <section class="panel"><h2><span class="l">${ic('layers')}1. Deploy using GitHub, not drag-and-drop</span></h2><p class="muted">This is the one real change from a simple static deploy. The backend needs one small package installed, and only a GitHub-connected deploy runs that step automatically.</p>
      <ol class="steps s4" style="list-style:decimal;padding-left:22px;display:block"><li>Put this project's files in a GitHub repository (create a free GitHub account first if you don't have one).</li><li>In Netlify: <strong>Add new site → Import an existing project</strong> → choose that repository.</li><li>Leave the build settings as they are — <code>netlify.toml</code> already tells Netlify what to do.</li></ol></section>

    <section class="panel"><h2><span class="l">${ic('settings')}2. Set your admin login</span></h2><p class="muted">This is your own sign-in for this Admin portal — no separate account, just three values you choose yourself.</p>
      <p class="small muted">In Netlify: <strong>Site settings → Environment variables → Add a variable</strong>. Add all three:</p>
      ${copyBlock('envblock', 'ADMIN_USERNAME=choose-a-username\nADMIN_PASSWORD=choose-a-strong-password\nSESSION_SECRET=a-long-random-string-32-characters-or-more')}
      <p class="small muted" style="margin-top:10px">For <code>SESSION_SECRET</code>, generate a random string at <strong>randomkeygen.com</strong>, or anything long and unguessable. Then redeploy: <strong>Deploys → Trigger deploy</strong>.</p></section>

    <section class="panel"><h2><span class="l">${ic('mail')}3. Real email (optional, ~5 minutes)</span></h2><p class="muted">Without this, new accounts are auto-verified with no email sent, and password reset isn't available — everything else still works. Turning this on uses <strong>Resend</strong>, a simple email-sending service with a free plan (no credit card needed to start).</p>
      <ol class="steps s4" style="list-style:decimal;padding-left:22px;display:block"><li>Create a free account at <strong>resend.com</strong>.</li><li><strong>API Keys → Create API Key</strong> → copy it (starts with <code>re_</code>).</li><li>In Netlify: <strong>Site settings → Environment variables → Add a variable</strong>:</li></ol>
      ${copyBlock('emailblock', 'RESEND_API_KEY=re_your_key_here')}
      <p class="small muted" style="margin-top:10px">This alone works immediately, sending from Resend's own shared test address. To send from your own domain instead (recommended before real families use this), verify a domain in Resend under <strong>Domains</strong>, then also add:</p>
      ${copyBlock('emailfromblock', 'EMAIL_FROM=Ma3an Education Academies <hello@youdomain.com>')}
      <p class="small muted" style="margin-top:10px">Then redeploy: <strong>Deploys → Trigger deploy</strong>.</p></section>

    <section class="panel"><h2><span class="l">${ic('credit-card')}4. Online payment (optional, ~10 minutes)</span></h2><p class="muted">Without this, invoices still work (Admin → Invoices &amp; Payments) but families see payment instructions instead of a "Pay Now" button. You said you already have a Stripe account, so this is just connecting it.</p>
      <ol class="steps s4" style="list-style:decimal;padding-left:22px;display:block"><li>In Stripe: <strong>Developers → API keys</strong> → copy your <strong>Secret key</strong> (starts with <code>sk_</code>). Use a test key first if you want to try it safely — Stripe test cards never charge real money.</li><li>In Netlify: <strong>Site settings → Environment variables → Add a variable</strong>:</li></ol>
      ${copyBlock('stripeblock', 'STRIPE_SECRET_KEY=sk_your_key_here')}
      <p class="small muted" style="margin-top:14px">Then set up the webhook that tells this site when a payment succeeds:</p>
      <ol class="steps s4" style="list-style:decimal;padding-left:22px;display:block"><li>In Stripe: <strong>Developers → Webhooks → Add endpoint</strong>.</li><li>Endpoint URL — copy this exactly:</li></ol>
      ${copyBlock('webhookurlblock', window.location.origin + '/api/stripe-webhook')}
      <ol class="steps s4" style="list-style:decimal;padding-left:22px;display:block;margin-top:10px" start="3"><li>Listen for event: <code>checkout.session.completed</code>.</li><li>After creating it, Stripe shows a <strong>Signing secret</strong> (starts with <code>whsec_</code>) — add it too:</li></ol>
      ${copyBlock('whsecblock', 'STRIPE_WEBHOOK_SECRET=whsec_your_secret_here')}
      <p class="small muted" style="margin-top:10px">Then redeploy: <strong>Deploys → Trigger deploy</strong>. When you're confident it works (make a real test payment with Stripe's test card <code>4242 4242 4242 4242</code>, any future date, any CVC), switch <code>STRIPE_SECRET_KEY</code> to your live secret key and repeat the webhook step for live mode.</p></section>

    <section class="panel"><h2><span class="l">${ic('folder')}Lesson resources (Google Drive)</span></h2><p class="muted mb0">No connection needed for this — it already works. A teacher opens Teaching Resources, pastes a Google Drive share link for each file, and publishes. Set the Drive file to "Anyone with the link can view" before pasting it in.</p></section>

  </div>
  </div></details>`;
  const page = adminPage('Settings', 'settings', 'Website details, discounts, emails, notifications and system status', h`<div class="tabs" role="navigation" aria-label="Settings sections">${tabs.map(([id, l]) => h`<a href="#/admin/setup${id === 'site' ? '' : qs({ tab: id })}" ${tab === id ? raw('aria-current="page"') : ''}>${l}</a>`)}</div>${body}`);
  page.after = () => {
    if (!LIVE_BACKEND) return;
    if (tab === 'system' && !UI.storageSettings) liveRefresh(loadStorageSettings());
    if (tab === 'tasks') { liveRefresh(refreshPushState()); liveRefresh(api('admin-tools').then(r => { UI.lastDaily = r.ok ? r.data.lastRun : null; })); }
    if (tab === 'emails') liveRefresh(api('admin-tools?emails=1').then(r => { if (r.ok) UI.parentEmails = r.data; }));
  };
  return page;
}, AR);
R('/admin/settings', () => ({ redirect: '/admin/setup' }), AR);
/* Every admin/moderator: their own password and phone notifications (no permission needed). */
R('/admin/account', (p, q, u) => { const page = adminPage('My account', 'user', u.mod ? 'Your moderator login' : 'The main admin login', h`${myAdminAccount(u)}<div style="margin-top:18px">${pushPanel('admin')}</div>`); page.after = () => { if (LIVE_BACKEND) liveRefresh(refreshPushState()); }; return page; }, AR);
/* ---- Import timetable (main admin only): replaces every teacher, course and class with
   those in an import file. No teacher is emailed: the server switches emails to teachers
   off first and writes the records without any notifications. ---- */
function importTimetablePanel() {
  if (!LIVE_BACKEND) return h`<p class="muted">Available on the live site.</p>`;
  const I = UI.imp || {}, pv = I.preview;
  const n = (x, w, w2) => plural(x, w, w2);
  return h`<section class="panel" style="max-width:820px"><h2><span class="l">${ic('upload')}Import teachers and timetable</span></h2>
    <p class="muted">Choose the import file (<code>.json</code>). You'll see what will change before anything happens.</p>
    <div class="alert alert-warn" style="margin:12px 0">${ic('alert-triangle')}<span><strong>This replaces everything.</strong> Every current teacher account, course, class and enrolment is removed, then the ones in the file are created.</span></div>
    <div class="alert alert-ok" style="margin:12px 0">${ic('mail')}<span><strong>No teacher gets an email.</strong> Emails to teachers are switched off before anything is created (Settings → Emails), and stay off until you switch them on.</span></div>
    <label class="field"><span class="lbl">Import file</span><input class="inp" type="file" accept=".json,application/json" data-on="impFile"></label>
    ${I.problems ? h`<div class="alert alert-err" style="margin-top:12px">${ic('alert-triangle')}<span><strong>The file can't be used:</strong><br>${I.problems.map(p => h`${p}<br>`)}</span></div>` : ''}
    ${pv ? h`<div class="panel" style="margin-top:14px;background:var(--bg-soft)"><h3 class="h3s">What will happen</h3>
      <p><strong>Removed:</strong> ${n(pv.remove.teachers, 'teacher account')}, ${n(pv.remove.courses, 'course')}, ${n(pv.remove.classes, 'class', 'classes')}, ${n(pv.remove.enrolments, 'enrolment')}.</p>
      <p><strong>Created:</strong> ${n(pv.create.teachers, 'teacher account')}, ${n(pv.create.courses, 'course')}, ${n(pv.create.classes, 'class', 'classes')} — running ${fmtDate(pv.startDate)} to ${fmtDate(pv.endDate)}.</p>
      <p class="small muted mb0">Teachers: ${I.data.teachers.map(t => t.name).join(', ')}.</p></div>
      ${I.done ? h`<div class="alert alert-ok" style="margin-top:14px">${ic('check-circle')}<span><strong>Done.</strong> ${I.done}</span></div>` : h`<form data-form="impRun" novalidate style="margin-top:14px"><div class="form-grid">
        ${fld({ name: 'password', label: 'Starting password for every teacher', type: 'text', req: 1, auto: 'off', hint: 'At least 8 characters, including a number. Teachers are asked to change it when they first sign in.' })}
        ${fld({ name: 'confirm', label: 'Type REPLACE to confirm', req: 1, auto: 'off' })}</div>
        ${I.progress ? h`<p class="small" style="margin-top:10px"><strong>${I.progress}</strong></p>` : ''}
        <button class="btn btn-danger" type="submit" style="margin-top:14px" ${I.busy ? raw('disabled') : ''}>${ic('upload')}Replace teachers and timetable</button></form>`}` : ''}</section>`;
}
Changes.impFile = async el => {
  const f = el.files && el.files[0]; if (!f) return;
  let data; try { data = JSON.parse(await f.text()); } catch { UI.imp = { problems: ['That file isn\'t a valid import file.'] }; render({ keepScroll: true }); return; }
  // Courses get the same standard description, audience, topics and "what students need"
  // as the built-in catalogue, unless the file gives its own.
  if (data && Array.isArray(data.courses)) data.courses = data.courses.map(c => { try { const g = courseFromRow({ k: c.key, title: c.title, sys: c.sys, lv: c.level, sub: c.subject, board: c.board || '', tier: '', fee: 0 }); return { desc: g.desc, audience: g.audience, topics: g.topics, needs: g.needs, ...c }; } catch { return c; } });
  const r = await api('admin-import', { method: 'POST', body: { step: 'preview', data } });
  UI.imp = r.ok ? { data, preview: r.data } : { problems: (r.data && r.data.problems) || [(r.data && r.data.error) || 'Could not read the file.'] };
  render({ keepScroll: true });
};
Forms.impRun = async (f, v) => {
  const I = UI.imp; if (!I || !I.data || I.busy) return;
  const e = {}; if (v.password.length < 8 || !/\d/.test(v.password)) e.password = 'Use at least 8 characters, including a number.'; if (v.confirm.trim() !== 'REPLACE') e.confirm = 'Type REPLACE (in capitals) to confirm.';
  if (!showErrors(f, e)) return;
  I.busy = true;
  I.res = I.res || {};
  const step = async (name, label, extra) => { if (I.res[name]) return I.res[name]; I.progress = label; render({ keepScroll: true }); const r = await api('admin-import', { method: 'POST', body: { step: name, data: I.data, ...extra } }); if (!r.ok) throw new Error(((r.data && r.data.problems) || []).concat((r.data && r.data.error) || 'Something went wrong.').join(' ')); I.res[name] = r.data; return r.data; };
  try {
    const w = await step('wipe', 'Step 1 of 3: removing the old teachers, courses and classes…', { confirm: 'REPLACE' });
    const t = await step('teachers', 'Step 2 of 3: creating teacher accounts (no emails)…', { password: v.password });
    const c = await step('catalogue', 'Step 3 of 3: creating courses and classes…');
    I.done = `Removed ${plural(w.removed.teachers, 'teacher')}, ${plural(w.removed.courses, 'course')} and ${plural(w.removed.classes, 'class', 'classes')}. Created ${plural(t.created, 'teacher account')}, ${plural(c.courses, 'course')} and ${plural(c.classes, 'class', 'classes')}.${t.failed && t.failed.length ? ' Not created: ' + t.failed.join('; ') : ''} No emails were sent to teachers.`;
    I.progress = '';
    await refreshAdminData(me());
  } catch (err) { I.progress = 'Stopped: ' + err.message + ' You can press the button again — finished steps are skipped.'; }
  I.busy = false; render({ keepScroll: true });
};
function discountsSettings() {
  return h`<section class="panel" style="max-width:760px"><h2><span class="l">${ic('sparkles')}Discounts</span></h2>
    <form data-form="discountSettings" novalidate>
      <h3 class="h3s">Automatic</h3><div class="form-grid">${fld({ name: 'siblingDiscount', label: 'Sibling discount %', type: 'number', value: SITE.siblingDiscount ?? 0, attrs: 'min="0" max="100"', hint: 'Off the monthly invoice when a family has more than one child enrolled.' })}<div></div>
      ${fld({ name: 'multiCourseLessons', label: 'Lessons needed for multi-course discount', type: 'number', value: SITE.multiCourseLessons ?? 0, attrs: 'min="0"', hint: 'Total lessons a parent selects across courses at once.' })}${fld({ name: 'multiCourseDiscount', label: 'Multi-course discount %', type: 'number', value: SITE.multiCourseDiscount ?? 0, attrs: 'min="0" max="100"' })}</div>
      <h3 class="h3s" style="margin-top:16px">Added by you to a family (Parents &amp; Children → parent → Discounts)</h3><p class="small muted">Each one comes off that family's next invoice once.</p><div class="form-grid">
      ${fld({ name: 'referralDiscountLabel', label: 'Referral discount name', value: SITE.referralDiscountLabel || 'Refer a friend' })}${fld({ name: 'referralDiscount', label: 'Referral discount %', type: 'number', value: SITE.referralDiscount ?? 5, attrs: 'min="0" max="100"' })}
      ${fld({ name: 'groupDiscountLabel', label: 'Group discount name', value: SITE.groupDiscountLabel || 'Group of 6' })}${fld({ name: 'groupDiscount', label: 'Group discount %', type: 'number', value: SITE.groupDiscount ?? 50, attrs: 'min="0" max="100"' })}
      ${fld({ name: 'groupDiscountInfo', label: 'Group discount details (shown to you when adding it)', type: 'textarea', rows: 2, value: SITE.groupDiscountInfo || '', full: 1 })}</div>
      <button class="btn btn-primary" type="submit" style="margin-top:16px">Save discounts</button></form></section>`;
}
Forms.discountSettings = async (f, v) => {
  const body = { siblingDiscount: +v.siblingDiscount || 0, multiCourseLessons: +v.multiCourseLessons || 0, multiCourseDiscount: +v.multiCourseDiscount || 0, referralDiscount: +v.referralDiscount || 0, referralDiscountLabel: v.referralDiscountLabel, groupDiscount: +v.groupDiscount || 0, groupDiscountLabel: v.groupDiscountLabel, groupDiscountInfo: v.groupDiscountInfo };
  if (Object.entries(body).some(([k, x]) => typeof x === 'number' && /Discount$/.test(k) && (x < 0 || x > 100))) { toast('Percentages must be between 0 and 100.'); return; }
  if (LIVE_BACKEND) { const r = await api('pricing', { method: 'POST', body }); if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; } }
  S.settings = { ...S.settings, ...body }; applySiteSettings(); save(); toast('Discounts saved.'); render({ keepScroll: true });
};
function parentEmailsSettings() {
  const d = UI.parentEmails;
  if (!LIVE_BACKEND) return h`<p class="muted">Available on the live site.</p>`;
  if (!d) return h`<p class="muted">Loading…</p>`;
  const groups = [...new Set(d.kinds.map(k => k.group))];
  return h`<section class="panel" style="max-width:760px"><h2><span class="l">${ic('mail')}Emails to teachers</span></h2><p class="muted">While this is off, <strong>no email of any kind</strong> is sent to a teacher's address — new classes, new students, cancellations, messages or password resets. Teachers still see everything in their Teacher Portal.</p>
    <label class="toggle"><span><strong>Send emails to teachers</strong><br><span class="small muted">${d.teacherEmails ? 'On — teachers get emails.' : 'Off — teachers get no emails.'}</span></span><span class="sw"><input type="checkbox" data-on="teacherEmails" ${d.teacherEmails ? raw('checked') : ''}><span></span></span></label></section>
  <section class="panel" style="max-width:760px"><h2><span class="l">${ic('mail')}Which emails parents get</span></h2><p class="muted">Switch off any you don't want sent. Parents still see each update in My MEA (and as a phone notification if they have the app); only the email is skipped. Account emails — confirming an email address, password resets and set-up links — are always sent.</p>
    ${groups.map(g => h`<h3 class="h3s" style="margin-top:14px">${g}</h3>${d.kinds.filter(k => k.group === g).map(k => h`<label class="toggle"><span><strong>${k.label}</strong></span><span class="sw"><input type="checkbox" data-on="parentEmail" data-k="${k.key}" ${d.settings[k.key] ? raw('checked') : ''}><span></span></span></label>`)}`)}
    <p class="small muted" style="margin-top:12px">Parents can also turn optional emails off for themselves in their own Settings.</p></section>`;
}
Changes.parentEmail = async el => {
  const k = el.dataset.k, r = await api('admin-tools', { method: 'PATCH', body: { parentEmails: { [k]: el.checked } } });
  if (!r.ok) { el.checked = !el.checked; toast((r.data && r.data.error) || 'Could not save — please try again.'); return; }
  UI.parentEmails.settings = r.data.settings; toast(el.checked ? 'Parents will get this email.' : 'This email is now off for all parents.');
};
Changes.teacherEmails = async el => {
  const r = await api('admin-tools', { method: 'PATCH', body: { teacherEmails: el.checked } });
  if (!r.ok) { el.checked = !el.checked; toast((r.data && r.data.error) || 'Could not save — please try again.'); return; }
  UI.parentEmails.teacherEmails = r.data.teacherEmails; toast(el.checked ? 'Teachers will now get emails.' : 'Emails to teachers are off.'); render({ keepScroll: true });
};
function myAdminAccount(u) {
  if (!u.mod) return h`<section class="panel" style="max-width:640px"><h2><span class="l">${ic('key')}Main admin login</span></h2><p class="muted mb0">The main admin username and password are set in Netlify (Site configuration → Environment variables → <code>ADMIN_USERNAME</code> and <code>ADMIN_PASSWORD</code>). Change them there, then redeploy. Moderators change their own password on this tab.</p></section>`;
  return h`<section class="panel" style="max-width:640px"><h2><span class="l">${ic('key')}Change my password</span></h2><p class="small muted">Signed in as <strong>${u.name}</strong> (${u.email}). Changing your password signs you out on other devices.</p><form data-form="modPwSelf" novalidate class="stack">${fld({ name: 'current', label: 'Current password', type: 'password', req: 1, auto: 'current-password' })}${fld({ name: 'password', label: 'New password', type: 'password', req: 1, auto: 'new-password', hint: 'At least 8 characters, including a number.' })}${fld({ name: 'confirm', label: 'Confirm new password', type: 'password', req: 1, auto: 'new-password' })}<button class="btn btn-primary" type="submit">Update password</button></form></section>`;
}
Forms.modPwSelf = async (f, v) => {
  const e = {}; if (!v.current) e.current = 'Enter your current password.'; if (v.password.length < 8 || !/\d/.test(v.password)) e.password = 'Use at least 8 characters, including a number.'; if (v.confirm !== v.password) e.confirm = 'The passwords do not match.';
  if (!showErrors(f, e)) return;
  const r = await api('moderators', { method: 'POST', body: { action: 'password', current: v.current, password: v.password } });
  if (!r.ok) { showErrors(f, { [(r.data && r.data.field) || 'current']: (r.data && r.data.error) || 'Could not change it — please try again.' }); return; }
  f.reset(); toast('Password updated.');
};
Actions.runDaily = async t => {
  t.disabled = true; toast('Running the daily tasks…');
  const r = await api('admin-tools', { method: 'POST', body: {} }); t.disabled = false;
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not run them — please try again.'); return; }
  UI.lastDaily = r.data.result; toast(`Done: ${plural(r.data.result.reminders || 0, 'lesson reminder')}, ${plural(r.data.result.invoiceReminders || 0, 'invoice reminder')} sent.`); render({ keepScroll: true });
};
function btn2(label, act, icon) { return h`<button class="btn btn-outline" data-act="${act}">${ic(icon)}${label}</button>`; }
Forms.siteDetails = async (f, v) => {
  const e = {}; if (!v.name) e.name = 'Enter an organisation name.'; if (!isEmail(v.email)) e.email = 'Enter a valid email address.'; if (!showErrors(f, e)) return;
  const social = Object.fromEntries(['facebook', 'instagram', 'youtube', 'linkedin', 'tiktok'].map(k => [k, v[k]]).filter(([, val]) => val));
  if (Object.values(social).some(x => !/^https:\/\//i.test(x))) { toast('Social links must be full addresses starting with https://'); return; }
  const details = { name: v.name, tagline: v.tagline, phone: v.phone, phoneHref: v.phoneHref, email: v.email, whatsapp: v.whatsapp, hours: v.hours, social };
  await saveSitePart({ details }, 'Site details saved — every visitor now sees them.');
};

/* ---- invoices & payments ---- */
const isOverdue = i => i.status === 'Due' && i.due && i.due < todayISO();
const invChip = i => isOverdue(i) ? chip('Overdue', 'chip-red', 'alert-triangle') : i.status === 'Cancelled' ? chip('Cancelled', 'chip-grey', 'x') : /Refund/.test(i.status) ? chip(i.status, 'chip-purple', 'refresh') : statusChip(i.status);
R('/admin/invoices', (p, q, u) => {
  const term = (UI.invq || '').toLowerCase(), F = q.f || '';
  const all = S.invoices.filter(i => !term || (i.id + ' ' + pname(i.parentId) + ' ' + i.period).toLowerCase().includes(term)).sort((a, b) => (b.issued || '').localeCompare(a.issued || ''));
  const list = all.filter(i => !F || (F === 'overdue' ? isOverdue(i) : F === 'due' ? i.status === 'Due' : F === 'paid' ? ['Paid', 'Part refunded', 'Refunded'].includes(i.status) : i.status === 'Cancelled'));
  const dueL = all.filter(i => i.status === 'Due'), over = all.filter(isOverdue), sumOf = l => l.reduce((a, i) => a + invoiceTotals(i).total, 0);
  const bm = periodMonth(todayISO(), SITE.billingMonthStart);
  return adminPage('Invoices & Payments', 'credit-card', 'Invoices, payments, refunds and the monthly billing run', h`
  <div class="sumcards">
    <div class="sum"><span class="ico c-yellow">${ic('credit-card')}</span><div><div class="lab">Outstanding</div><div class="val">${money(sumOf(dueL))}</div><div class="sm">${plural(dueL.length, 'invoice')} unpaid</div></div></div>
    <a class="sum" href="#/admin/invoices?f=overdue" style="text-decoration:none;color:inherit"><span class="ico c-pink">${ic('alert-triangle')}</span><div><div class="lab">Overdue</div><div class="val">${money(sumOf(over))}</div><div class="sm">${plural(over.length, 'invoice')}</div></div></a>
  </div>
  <section class="panel" style="margin-bottom:20px"><h2><span class="l">${ic('zap')}Billing run</span></h2><p class="muted">Creates one invoice per family for their active places this billing month (${periodLabel(bm, SITE.billingMonthStart)}), using each family's chosen billing (monthly, termly or a custom block). Anyone already billed for this month, term or block is skipped, so it's safe to run again — nobody is charged twice. Cancelled lessons, holidays and paused weeks aren't charged, and each student's first lesson with a new teacher is free.</p>
    <form data-form="genInvoices" class="form-grid" novalidate>${fld({ name: 'period', label: 'Invoice label', value: periodLabel(bm, SITE.billingMonthStart) })}${fld({ name: 'dueDate', label: 'Due date', type: 'date', req: 1, value: isoAdd(todayISO(), 7) })}${fld({ name: 'siblingDiscountPct', label: 'Sibling discount % (2+ children)', type: 'number', value: SITE.siblingDiscount || 0 })}<div><button class="btn btn-primary" type="submit" style="margin-top:22px">Create invoices now</button></div></form></section>
  <section class="panel" style="margin-bottom:20px"><h2><span class="l">${ic('settings')}Billing settings</span></h2>
    <form data-form="billSettings" novalidate><div class="form-grid">${fld({ name: 'day', label: 'Billing month starts on day', type: 'number', value: +SITE.billingMonthStart || 1, attrs: 'min="1" max="28"', hint: '"Pay monthly" covers lessons from today to the end of the billing month.' })}${fld({ name: 'release', label: 'Release a held place if its first invoice is overdue by (days)', type: 'number', value: +SITE.releaseUnpaidDays || 0, attrs: 'min="0" max="60"', hint: '0 = never. The family is emailed and the place offered to the waitlist.' })}</div>
    <div style="margin-top:8px">${chk('auto', 'Create every family\u2019s invoice automatically on the first day of each billing month (due 7 days later)', !!SITE.autoInvoices)}</div>
    <p class="form-note">Families are emailed each new invoice, a reminder 2 days before it's due, and reminders 1 and 7 days after if it's unpaid.</p><button class="btn btn-outline" type="submit">Save billing settings</button></form></section>
  ${!PAYMENTS_CONFIGURED ? h`<div class="alert alert-warn" style="margin-bottom:16px">${ic('alert-triangle')}<span>Online card payment isn't connected yet — families can still see these invoices, but "Pay Now" won't appear until Stripe is set up in Admin → Settings → System.</span></div>` : ''}
  <div class="toolbar"><div class="pills" role="group" aria-label="Filter invoices">${[['', 'All'], ['due', 'Unpaid'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['cancelled', 'Cancelled']].map(([k, l]) => h`<button class="pill" data-act="invF" data-f="${k}" aria-pressed="${F === k}">${l}</button>`)}</div><div class="grow"></div>${searchBox('invq', UI.invq, 'invSearch', 'Search invoice, parent or period')}${LIVE_BACKEND ? h`<button class="btn btn-outline btn-sm" data-act="invRefresh">${ic('refresh')}Refresh</button>` : ''}</div>
  ${tableHTML(['Invoice', 'Parent', 'Period', 'Amount', 'Due', 'Status', ''], list.slice(0, 80).map(i => h`<tr>${td('Invoice', i.id)}${td('Parent', pname(i.parentId))}${td('Period', i.period)}${td('Amount', h`${money(invoiceTotals(i).total)}${(i.refunds || []).length ? h`<br><span class="small muted">refunded ${money(i.refunds.reduce((a, r) => a + r.amount, 0))}</span>` : ''}`)}${td('Due', fmtDate(i.due, 'dmy'))}${td('Status', invChip(i))}${td('', h`<div class="row" style="gap:6px;justify-content:flex-end">${i.status === 'Due' ? h`<button class="btn btn-primary btn-sm" data-act="markPaidManual" data-parent="${i.parentId}" data-id="${i.id}">Mark paid</button><button class="btn btn-outline btn-sm" data-act="invEdit" data-id="${i.id}">Edit</button><button class="btn btn-outline btn-sm" data-act="invCancel" data-id="${i.id}">Cancel</button>` : ''}${['Paid', 'Part refunded'].includes(i.status) ? h`<button class="btn btn-outline btn-sm" data-act="invRefund" data-id="${i.id}">Refund</button>` : ''}</div>`, 'act')}</tr>`), { plain: true, empty: F ? 'No invoices match.' : 'No invoices yet — create this month\u2019s above.' })}`);
}, AR);
Actions.invF = t => setQuery({ f: t.dataset.f });
Changes.invSearch = el => { UI.invq = el.value; render({ keepScroll: true }); };
Actions.invRefresh = async () => { toast('Checking for new invoices…'); await mirrorAllInvoices(me()); render({ keepScroll: true }); toast('Up to date.'); };
Forms.genInvoices = async (f, v) => {
  const r = await api('invoices', { method: 'POST', body: { generateForPeriod: true, period: v.period, dueDate: v.dueDate, siblingDiscountPct: +v.siblingDiscountPct || 0 } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not create invoices — please try again.'); return; }
  await mirrorAllInvoices(me());
  toast(`${plural(r.data.created, 'invoice')} created and emailed${r.data.skipped ? ` · ${plural(r.data.skipped, 'place')} already billed, skipped` : ''}.`); render({ keepScroll: true });
};
Forms.billSettings = async (f, v) => {
  const day = Math.round(+v.day), rel = Math.round(+v.release || 0);
  if (!showErrors(f, { ...(day >= 1 && day <= 28 ? {} : { day: 'Choose a day from 1 to 28.' }), ...(rel >= 0 && rel <= 60 ? {} : { release: 'Between 0 and 60.' }) })) return;
  await saveSettings({ billingMonthStart: day, releaseUnpaidDays: rel, autoInvoices: !!v.auto }, 'Billing settings saved.');
};
const findInv = id => S.invoices.find(i => i.id === id);
async function invAction(inv, body, okMsg) {
  const r = await api('invoices', { method: 'PATCH', body: { parentId: inv.parentId, id: inv.id, ...body } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return false; }
  Object.assign(inv, mapInvoice(r.data.invoice)); save(); closeModal(); toast(okMsg); render({ keepScroll: true }); return true;
}
Actions.invEdit = t => {
  const i = findInv(t.dataset.id);
  openModal({ title: 'Edit invoice ' + i.id, body: h`<form data-form="invEditGo" data-id="${i.id}" novalidate><div class="form-grid">${fld({ name: 'period', label: 'Period', value: i.period })}${fld({ name: 'due', label: 'Due date', type: 'date', value: i.due })}</div>
    <fieldset class="fs"><legend>Lines</legend>${i.lines.map((l, n) => h`<div class="form-grid" style="grid-template-columns:1fr 2fr 1fr;margin-bottom:6px">${fld({ name: 'c_' + n, label: 'Child', value: l.child })}${fld({ name: 'd_' + n, label: 'Description', value: l.desc })}${fld({ name: 'a_' + n, label: 'Amount (£)', type: 'number', value: l.amt, attrs: 'step="0.01"' })}</div>`)}<input type="hidden" name="n" value="${i.lines.length}"><p class="hint">Set an amount to 0 to remove a line's charge, or a negative amount for a credit.</p></fieldset>
    <div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save invoice</button></div></form>` });
};
Forms.invEditGo = async (f, v) => {
  const i = findInv(f.dataset.id), lines = Array.from({ length: +v.n }, (_, n) => ({ child: v['c_' + n], desc: v['d_' + n], amount: +v['a_' + n] }));
  if (lines.some(l => !l.desc || !Number.isFinite(l.amount))) { toast('Each line needs a description and an amount.'); return; }
  await invAction(i, { action: 'edit', lines, dueDate: v.due, period: v.period }, 'Invoice updated.');
};
Actions.invCancel = t => { const i = findInv(t.dataset.id); openModal({ title: 'Cancel invoice ' + i.id, body: h`<p>Cancel this ${money(invoiceTotals(i).total)} invoice? It stays on record as Cancelled and the family no longer needs to pay it.${(i.enrolmentIds || []).length ? ' It\u2019s holding a place — the place stays held until you withdraw or approve it in Enrolments.' : ''}</p><form data-form="invCancelGo" data-id="${i.id}" novalidate>${fld({ name: 'note', label: 'Note (optional)' })}<div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Keep it</button><button class="btn btn-danger" type="submit">Cancel invoice</button></div></form>` }); };
Forms.invCancelGo = async (f, v) => { await invAction(findInv(f.dataset.id), { action: 'cancel', note: v.note }, 'Invoice cancelled.'); };
Actions.invRefund = t => { const i = findInv(t.dataset.id), left = invoiceTotals(i).total - (i.refunds || []).reduce((a, r) => a + r.amount, 0); openModal({ title: 'Record a refund', body: h`<p>This records the refund on the invoice. <strong>Return the money itself</strong> in your Stripe dashboard (for card payments) or by bank transfer.</p><form data-form="invRefundGo" data-id="${i.id}" novalidate><div class="form-grid">${fld({ name: 'amount', label: 'Amount (£)', type: 'number', req: 1, value: left, attrs: `min="0.01" max="${left}" step="0.01"` })}${fld({ name: 'note', label: 'Reason', ph: 'e.g. Lesson missed on 3 Dec' })}</div><div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Record refund</button></div></form>` }); };
Forms.invRefundGo = async (f, v) => { await invAction(findInv(f.dataset.id), { action: 'refund', amount: +v.amount, note: v.note }, 'Refund recorded.'); };
Actions.markPaidManual = t => openModal({
  title: 'Mark this invoice as paid?', body: h`<p>Use this for a payment received outside Stripe — for example bank transfer or cash. If it's holding a place, the child is enrolled and the family emailed.</p>`,
  foot: h`<button class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" data-act="markPaidManualGo" data-parent="${t.dataset.parent}" data-id="${t.dataset.id}">Mark as paid</button>`
});
Actions.markPaidManualGo = async t => {
  const r = await api('invoices', { method: 'PATCH', body: { parentId: t.dataset.parent, id: t.dataset.id, action: 'paid' } });
  closeModal();
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not update — please try again.'); return; }
  await Promise.all([mirrorAllInvoices(me()), mirrorEnrolments(me())]);
  toast('Marked as paid.'); render({ keepScroll: true });
};

/* ---- file storage (Netlify / Google Drive / OneDrive / GitHub) ---- */
async function loadStorageSettings() {
  const r = await api('storage-settings');
  if (r.ok) UI.storageSettings = r.data;
}
Actions.recheckStorage = async () => { UI.storageSettings = null; toast('Checking…'); await loadStorageSettings(); render({ keepScroll: true }); };

const STORAGE_FIELDS = {
  gdrive: [['clientEmail', 'Service account email', 'text'], ['privateKey', 'Service account private key', 'textarea'], ['folderId', 'Shared Drive folder ID', 'text']],
  onedrive: [['tenantId', 'Azure tenant ID', 'text'], ['clientId', 'Application (client) ID', 'text'], ['clientSecret', 'Client secret', 'text'], ['driveId', 'Drive ID', 'text'], ['folderId', 'Folder ID (optional)', 'text']],
  github: [['owner', 'Repository owner', 'text'], ['repo', 'Repository name', 'text'], ['branch', 'Branch', 'text'], ['path', 'Folder path in the repo', 'text'], ['token', 'Personal access token', 'text']],
};
const STORAGE_LABELS = { netlify: 'Netlify (built in)', gdrive: 'Google Drive', onedrive: 'OneDrive', github: 'GitHub' };
const STORAGE_BLURB = {
  netlify: 'Already on, nothing to set up. Uses the same Netlify Blobs storage as the rest of this site.',
  gdrive: 'Uses a Google "service account" — its own robot identity, not your personal login. Create one in Google Cloud Console, share a Drive folder with its email address, and paste the details here.',
  onedrive: 'Uses an Azure "app registration" with its own client ID and secret — not your personal Microsoft login. Register one in the Azure Portal, grant it access to a drive, and paste the details here.',
  github: '⚠️ Worth knowing before you pick this: every upload becomes a permanent commit (the repo only grows), there is no per-file access control, and files are only reachable by their link if the repository is public. Netlify or Drive/OneDrive are a better fit for family-uploaded files — this is here so you can judge that for yourself.',
};
function fileStorageSection() {
  const s = UI.storageSettings;
  if (!s) return h`<section class="panel"><h2><span class="l">${ic('upload')}File storage</span></h2><p class="muted mb0">${ic('clock')} Loading current settings…</p></section>`;
  return h`<section class="panel"><h2><span class="l">${ic('upload')}File storage</span></h2><p class="muted">Where uploaded files (currently: homework submissions) are actually kept. Pick any one as the active provider — the others stay saved but unused. <button class="link-btn" data-act="recheckStorage">Refresh</button></p>
    <div class="stack">${['netlify', 'gdrive', 'onedrive', 'github'].map(p => storageProviderCard(p, s))}</div></section>`;
}
function storageProviderCard(p, s) {
  const active = s.provider === p, ready = s.configured[p];
  return h`<div class="panel" style="background:${active ? 'var(--blue-50)' : 'var(--bg)'};border:1px solid ${active ? 'var(--blue)' : 'var(--border)'}">
    <div class="row between"><div><strong>${STORAGE_LABELS[p]}</strong> ${active ? chip('Active', 'chip-blue') : ready ? chip('Ready', 'chip-green') : chip('Not set up', 'chip-grey')}</div>
      ${!active ? h`<button class="btn btn-outline btn-sm" data-act="setActiveStorage" data-provider="${p}" ${ready ? '' : raw('disabled')}>Make active</button>` : ''}</div>
    <p class="small muted" style="margin-top:6px">${STORAGE_BLURB[p]}</p>
    ${p === 'netlify' ? '' : h`<form data-form="saveStorageCreds" data-provider="${p}" class="form-grid" style="margin-top:10px" novalidate>
      ${STORAGE_FIELDS[p].map(([key, label, type]) => fld({ name: key, label, type, value: s.credentials[p][key] || '', ph: s.credentials[p][key + 'Saved'] ? '•••• saved — leave blank to keep it' : '' }))}
      <div class="row" style="gap:8px"><button class="btn btn-primary btn-sm" type="submit">Save details</button><button class="btn btn-outline btn-sm" type="button" data-act="testStorageProvider" data-provider="${p}">Test connection</button></div>
    </form>`}
  </div>`;
}
Forms.saveStorageCreds = async (f, v) => {
  const p = f.dataset.provider;
  const r = await api('storage-settings', { method: 'POST', body: { provider: p, fields: v } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; }
  toast('Saved.'); await loadStorageSettings(); render({ keepScroll: true });
};
Actions.setActiveStorage = async t => {
  const r = await api('storage-settings', { method: 'POST', body: { setActive: t.dataset.provider } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not switch provider — please try again.'); return; }
  toast(`${STORAGE_LABELS[t.dataset.provider]} is now the active file storage.`); await loadStorageSettings(); render({ keepScroll: true });
};
Actions.testStorageProvider = async t => {
  const p = t.dataset.provider; toast('Testing connection…');
  const r = await api('storage-settings', { method: 'POST', body: { testProvider: p } });
  toast(r.ok ? `Success — a real test file was uploaded to ${STORAGE_LABELS[p]}.` : ((r.data && r.data.error) || 'Connection test failed.'));
};

/* ---- moderators (main admin only) ---- */
/* Extra admin logins for staff, each limited to the areas ticked here. Moderators sign in
   on the normal sign-in page with their email and password. */
function permChecks(sel) { const on = new Set(sel || []); return h`<fieldset class="fs full"><legend>What can they use?</legend><div class="chk-grid">${Object.entries(ADMIN_PERM_LABELS).map(([k, l]) => h`<label class="check"><input type="checkbox" name="perm__${k}" ${on.has(k) ? raw('checked') : ''}><span>${l}</span></label>`)}</div><div class="hint">The dashboard is always available. Only you (the main admin) can manage moderators.</div></fieldset>`; }
const permsFrom = v => Object.keys(ADMIN_PERM_LABELS).filter(k => v['perm__' + k]);
function modForm(m) {
  return h`<form data-form="modForm" data-id="${m ? m.id : ''}" novalidate><div class="form-grid">${fld({ name: 'name', label: 'Name', req: 1, value: m ? m.name : '' })}${m ? '' : h`${fld({ name: 'email', label: 'Email (used to sign in)', type: 'email', req: 1, hint: 'Use a different email from any parent or teacher account.' })}${fld({ name: 'password', label: 'Password', type: 'password', req: 1, full: 1, hint: 'At least 8 characters, including a number. Share it with them yourself.' })}`}
    ${permChecks(m ? m.perms : ['enrolments', 'support'])}</div>
    ${m ? h`<p class="form-note">Saving signs ${m.name} out, so the new permissions apply from their next sign-in.</p>` : ''}
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">${m ? 'Save' : 'Create moderator'}</button></div></form>`;
}
async function loadMods() { const r = await api('moderators'); UI.mods = r.ok ? r.data.moderators : []; UI.modsErr = r.ok ? '' : ((r.data && r.data.error) || 'Could not load moderators.'); }
R('/admin/moderators', (p, q, u) => {
  if (u.mod) return { redirect: '/admin' };
  const mods = UI.mods;
  const page = adminPage('Moderators', 'shield-check', 'Give staff their own admin login, limited to the areas you choose', h`
  <div class="toolbar"><div class="grow"></div>${LIVE_BACKEND ? h`<button class="btn btn-pink" data-act="modNew">${ic('plus')}Add moderator</button>` : h`<span class="small muted">Connect the live backend to create moderator accounts.</span>`}</div>
  ${!mods ? h`<p class="muted">Loading…</p>` : UI.modsErr ? h`<div class="alert alert-warn">${ic('alert-triangle')}<span>${UI.modsErr}</span></div>` : tableHTML(['Moderator', 'Can use', ''], mods.map(m => h`<tr>${td('Moderator', h`<strong>${m.name}</strong><br><span class="small muted">${m.email}</span>`)}${td('Can use', m.perms.length ? h`<div class="chips">${m.perms.map(k => chip(ADMIN_PERM_LABELS[k] || k, 'chip-blue'))}</div>` : h`<span class="muted">Dashboard only</span>`)}${td('', h`<div class="row" style="gap:6px;justify-content:flex-end"><button class="btn btn-outline btn-sm" data-act="modEdit" data-id="${m.id}">Edit</button><button class="btn btn-outline btn-sm" data-act="modPw" data-id="${m.id}">Reset password</button><button class="btn btn-danger btn-sm" data-act="modDel" data-id="${m.id}">Remove</button></div>`, 'act')}</tr>`), { plain: true, empty: 'No moderators yet.' })}
  <p class="form-note">Moderators sign in on the normal sign-in page with their email and password. They share the MEA support inbox if you give them "Support queue & parent messages", and they'll also get the new-message emails for it.</p>`);
  page.after = () => { if (LIVE_BACKEND) liveRefresh(loadMods()); };
  return page;
}, AR);
Actions.modNew = () => openModal({ title: 'Add moderator', body: modForm(null) });
Actions.modEdit = t => openModal({ title: 'Edit moderator', body: modForm((UI.mods || []).find(m => m.id === t.dataset.id)) });
Forms.modForm = async (f, v) => {
  const e = {}; if (!v.name || v.name.length < 2) e.name = 'Enter their name.';
  if (!f.dataset.id) { if (!isEmail(v.email || '')) e.email = 'Enter a valid email address.'; if ((v.password || '').length < 8 || !/\d/.test(v.password)) e.password = 'Use at least 8 characters, including a number.'; }
  if (!showErrors(f, e)) return;
  const body = f.dataset.id ? { id: f.dataset.id, name: v.name, perms: permsFrom(v) } : { name: v.name, email: v.email, password: v.password, perms: permsFrom(v) };
  const r = await api('moderators', { method: f.dataset.id ? 'PATCH' : 'POST', body });
  if (!r.ok) { showErrors(f, { [(r.data && r.data.field) || 'name']: (r.data && r.data.error) || 'Could not save — please try again.' }); return; }
  await loadMods(); closeModal(); toast(f.dataset.id ? 'Moderator saved.' : `Moderator account created for ${v.name}.`); render({ keepScroll: true });
};
Actions.modPw = t => { const m = (UI.mods || []).find(x => x.id === t.dataset.id); openModal({ title: 'Reset password', body: h`<p>Set a new password for <strong>${m.name}</strong>. They'll be signed out everywhere.</p><form data-form="modPwGo" data-id="${m.id}" novalidate>${fld({ name: 'password', label: 'New password', type: 'password', req: 1, auto: 'new-password', hint: 'At least 8 characters, including a number.' })}<div class="row" style="margin-top:14px;justify-content:flex-end"><button type="button" class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Set new password</button></div></form>` }); };
Forms.modPwGo = async (f, v) => {
  if (!showErrors(f, (v.password || '').length >= 8 && /\d/.test(v.password) ? {} : { password: 'Use at least 8 characters, including a number.' })) return;
  const r = await api('moderators', { method: 'PATCH', body: { id: f.dataset.id, password: v.password } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not reset — please try again.'); return; }
  closeModal(); toast('Password reset.');
};
Actions.modDel = t => { const m = (UI.mods || []).find(x => x.id === t.dataset.id); openModal({ title: 'Remove moderator', body: h`<p>Remove <strong>${m.name}</strong>'s moderator account? They'll be signed out and can't sign in again.</p>`, foot: h`<button class="btn btn-outline" data-act="closeModal">Cancel</button><button class="btn btn-danger" data-act="modDelGo" data-id="${m.id}">Remove</button>` }); };
Actions.modDelGo = async t => {
  const r = await api('moderators', { method: 'DELETE', body: { id: t.dataset.id } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not remove — please try again.'); return; }
  await loadMods(); closeModal(); toast('Moderator removed.'); render({ keepScroll: true });
};

/* ---- Job applications ("Work with us" page): read, set a status, add notes, download CVs ---- */
async function loadJobApps() { if (!LIVE_BACKEND) return; const r = await api('applications'); if (r.ok) UI.jobApps = r.data; }
const JOB_CHIP = { New: 'chip-pink', Reviewing: 'chip-yellow', Interview: 'chip-blue', Offered: 'chip-green', 'Not progressed': 'chip-grey' };
R('/admin/applications', (p, q, u) => {
  const d = UI.jobApps, st = UI.jobFilter || '';
  const list = d ? d.applications.filter(a => !st || a.status === st) : [];
  const page = adminPage('Job applications', 'briefcase', 'Teachers who applied on the "Work with us" page', !LIVE_BACKEND ? h`<p class="muted">Available on the live site.</p>` : !d ? h`<p class="muted">Loading…</p>` : h`
    <div class="toolbar"><div class="pills" role="group" aria-label="Filter by status"><button class="pill" data-act="jobFilter" data-s="" aria-pressed="${!st}">All (${d.applications.length})</button>${d.statuses.map(x => h`<button class="pill" data-act="jobFilter" data-s="${x}" aria-pressed="${st === x}">${x} (${d.applications.filter(a => a.status === x).length})</button>`)}</div><div class="grow"></div><a class="btn btn-outline btn-sm" href="#/work-with-us" target="_blank">${ic('external-link')}View the page</a></div>
    ${list.length ? tableHTML(['Applicant', 'Subjects', 'Levels', 'Applied', 'Status', ''], list.map(a => h`<tr>${td('Applicant', h`<strong>${a.name}</strong><br><span class="small muted">${a.email}${a.phone ? ' · ' + a.phone : ''}</span>`)}${td('Subjects', [...a.subjects, a.otherSubjects].filter(Boolean).join(', '))}${td('Levels', a.levels.join(', '))}${td('Applied', fmtDate(new Date(a.createdAt).toISOString().slice(0, 10)))}${td('Status', chip(a.status, JOB_CHIP[a.status] || 'chip-grey'))}${td('', h`<button class="btn btn-outline btn-sm" data-act="jobOpen" data-id="${a.id}">Open</button>`, 'act')}</tr>`))
      : emptyState({ icon: 'briefcase', title: st ? 'No applications with this status' : 'No applications yet', text: 'Applications sent from the "Work with us" page appear here, and the team gets an alert for each one.' })}`);
  page.after = () => { if (LIVE_BACKEND) liveRefresh(loadJobApps()); };
  return page;
}, AR);
Actions.jobFilter = t => { UI.jobFilter = t.dataset.s; render({ keepScroll: true }); };
Actions.jobOpen = t => {
  const a = UI.jobApps.applications.find(x => x.id === t.dataset.id); if (!a) return;
  const row = (k, v) => v ? h`<dt>${k}</dt><dd style="white-space:pre-wrap">${v}</dd>` : '';
  openModal({ title: a.name, wide: true, body: h`<dl class="kv">${row('Reference', a.ref)}${row('Email', a.email)}${row('Phone', a.phone)}${row('Based in', a.location)}${row('Subjects', [...a.subjects, a.otherSubjects].filter(Boolean).join(', '))}${row('Levels', a.levels.join(', '))}${row('Experience', a.experience)}${row('Qualifications', a.qualifications)}${row('Availability', a.availability)}${row('Right to work in the UK', a.rightToWork)}${row('DBS / PVG', a.dbs)}${row('Heard about us', a.heard)}${row('Applied', fmtDate(new Date(a.createdAt).toISOString().slice(0, 10)))}</dl>
    ${a.cv ? h`<p style="margin-top:12px"><a class="btn btn-outline btn-sm" href="/api/applications?cv=${a.id}" download>${ic('download')}Download CV (${a.cv.name})</a></p>` : h`<p class="small muted" style="margin-top:12px">No CV attached.</p>`}
    <form data-form="jobSave" data-id="${a.id}" novalidate style="margin-top:14px"><div class="form-grid">${fld({ name: 'status', label: 'Status', type: 'select', value: a.status, options: UI.jobApps.statuses })}${fld({ name: 'notes', label: 'Notes (only the MEA team sees these)', type: 'textarea', rows: 3, full: 1, value: a.notes || '' })}</div>
    <div class="row" style="margin-top:14px;justify-content:space-between"><button type="button" class="btn btn-ghost" data-act="jobDel" data-id="${a.id}">${ic('trash')}Delete application</button><div class="row"><button type="button" class="btn btn-outline" data-act="closeModal">Close</button><button class="btn btn-primary" type="submit">Save</button></div></div></form>` });
};
Forms.jobSave = async (f, v) => {
  const r = await api('applications', { method: 'PATCH', body: { id: f.dataset.id, status: v.status, notes: v.notes } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not save — please try again.'); return; }
  const i = UI.jobApps.applications.findIndex(x => x.id === f.dataset.id); if (i >= 0) UI.jobApps.applications[i] = r.data.application;
  closeModal(); toast('Saved.'); render({ keepScroll: true });
};
Actions.jobDel = async t => {
  const reason = await askReason({ title: 'Delete this application?', intro: 'The application and its CV are deleted for good.', label: 'Reason (kept in the activity log)', confirm: 'Delete', danger: true, optional: true });
  if (reason === null) return;
  const r = await api('applications', { method: 'DELETE', body: { id: t.dataset.id, reason: typeof reason === 'string' ? reason : '' } });
  if (!r.ok) { toast((r.data && r.data.error) || 'Could not delete — please try again.'); return; }
  UI.jobApps.applications = UI.jobApps.applications.filter(x => x.id !== t.dataset.id); closeModal(); toast('Application deleted.'); render({ keepScroll: true });
};
