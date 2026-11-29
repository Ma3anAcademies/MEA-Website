'use strict';
/* =====================================================================
   MEA – the installable app (home-screen icon) and phone notifications.
   - Registers the service worker (public/sw.js).
   - "Get the MEA app" banner on phones, with the right steps for iPhone and Android.
   - Phone notifications: each device is switched on in Settings → Notifications (or
     from the dashboard banner once the app is installed), and is linked to whoever
     is signed in on it. Signing out unlinks it.
   ===================================================================== */
const PWA = {
  deferred: null,
  standalone: () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  ios: () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
  phone: () => window.matchMedia('(max-width: 900px)').matches && ('ontouchstart' in window || navigator.maxTouchPoints > 0),
  pushSupported: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  reg: null
};
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').then(r => { PWA.reg = r; }).catch(() => { }); });
}
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); PWA.deferred = e; if (me()) render({ keepScroll: true }); });
window.addEventListener('appinstalled', () => { PWA.deferred = null; lsSet('mea_app_installed', '1'); toast('MEA app installed. Open it from your home screen.'); });

/* ---- Notifications on this device ---- */
async function pushReg() { if (!PWA.pushSupported()) return null; return PWA.reg || (PWA.reg = await navigator.serviceWorker.ready); }
/** { supported, permission, on } for this device and the signed-in account. */
async function refreshPushState() {
  if (!PWA.pushSupported() || !LIVE_BACKEND) { UI.push = { supported: false }; return UI.push; }
  const reg = await pushReg(), sub = reg && await reg.pushManager.getSubscription();
  let on = false;
  if (sub) { const r = await api('push?endpoint=' + encodeURIComponent(sub.endpoint)); on = !!(r.ok && r.data.thisDevice); }
  UI.push = { supported: true, permission: Notification.permission, on };
  return UI.push;
}
function keyBytes(b64) { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); }
const deviceName = () => (PWA.ios() ? 'iPhone/iPad' : /android/i.test(navigator.userAgent) ? 'Android' : 'Computer') + (PWA.standalone() ? ' app' : ' browser');
async function enablePush() {
  if (!PWA.pushSupported()) { toast('This browser can’t show notifications.'); return false; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast(perm === 'denied' ? 'Notifications are blocked. Allow them for MEA in your phone’s settings.' : 'Notifications weren’t turned on.'); await refreshPushState(); render({ keepScroll: true }); return false; }
  try {
    const reg = await pushReg(), { data } = await api('push');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(data.publicKey) });
    const r = await api('push', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } });
    if (!r.ok) throw new Error((r.data && r.data.error) || 'failed');
    await api('push', { method: 'POST', body: { test: true } });
    toast('Notifications are on for this device.');
  } catch (e) { toast('Couldn’t turn notifications on — please try again.'); }
  await refreshPushState(); render({ keepScroll: true }); return true;
}
async function disablePush() {
  const reg = await pushReg(), sub = reg && await reg.pushManager.getSubscription();
  if (sub) { await api('push', { method: 'DELETE', body: { endpoint: sub.endpoint } }); await sub.unsubscribe().catch(() => { }); }
  await refreshPushState(); toast('Notifications are off for this device.'); render({ keepScroll: true });
}
/** After signing in: if this device already has notifications allowed, link it to this account. */
async function syncPushForUser() {
  try {
    if (!PWA.pushSupported() || Notification.permission !== 'granted') return;
    const reg = await pushReg(), sub = reg && await reg.pushManager.getSubscription(); if (!sub) return;
    await api('push', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } });
  } catch (e) { }
}
/** Before signing out: stop this device getting the account's notifications. */
async function unlinkPushOnSignOut() {
  try {
    if (!PWA.pushSupported()) return;
    const reg = await pushReg(), sub = reg && await reg.pushManager.getSubscription(); if (!sub) return;
    await api('push', { method: 'DELETE', body: { endpoint: sub.endpoint } });
    await sub.unsubscribe();
  } catch (e) { }
}
Actions.pushOn = t => { t.disabled = true; enablePush(); };
Actions.pushOff = t => { t.disabled = true; disablePush(); };
Actions.pushTest = async () => { const r = await api('push', { method: 'POST', body: { test: true } }); toast(r.ok && r.data.sent ? 'Test sent — it should appear in a few seconds.' : 'Couldn’t send a test. Try turning notifications off and on again.'); };

/** Settings panel: switch phone notifications on or off for this device. */
function pushPanel(kind) {
  const p = UI.push;
  const what = kind === 'parent' ? 'new messages, lesson reminders, homework, cancelled lessons, payments and enrolment updates' : kind === 'teacher' ? 'new messages, new students, class changes and tomorrow’s lessons' : 'new messages and requests that need handling';
  let inner;
  if (!LIVE_BACKEND) inner = h`<p class="muted mb0">Available on the live site.</p>`;
  else if (!p) inner = h`<p class="muted mb0">Checking this device…</p>`;
  else if (!p.supported) inner = PWA.ios() && !PWA.standalone() ? h`<p class="mb0">On iPhone and iPad, notifications work in the MEA app. First add it to your Home Screen: tap <strong>Share</strong> ${ic('upload')} then <strong>Add to Home Screen</strong>. Open MEA from your Home Screen and come back here.</p>` : h`<p class="muted mb0">This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari, or install the MEA app.</p>`;
  else if (p.permission === 'denied') inner = h`<p class="mb0">Notifications are blocked for MEA on this device. Allow them in your ${PWA.ios() ? 'iPhone Settings → Notifications → MEA' : 'browser or phone settings (site settings → Notifications)'}, then come back here.</p>`;
  else if (p.on) inner = h`<p>${chip('On for this device', 'chip-green', 'check-circle')}</p><div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn btn-outline btn-sm" data-act="pushTest">Send a test</button><button class="btn btn-ghost btn-sm" data-act="pushOff">Turn off on this device</button></div>`;
  else inner = h`<button class="btn btn-primary" data-act="pushOn">${ic('bell')}Turn on notifications on this device</button>`;
  return h`<div class="panel" style="max-width:640px;margin-bottom:18px"><h2><span class="l">${ic('bell')}Phone notifications</span></h2><p class="small muted">Get an alert on this phone or computer for ${what}. Switch it on for each device you use.</p>${inner}</div>`;
}

/** Dashboard banner on phones: install the app, then switch notifications on. */
function appBanner() {
  if (!LIVE_BACKEND) return '';
  if (PWA.standalone()) {
    const p = UI.push;
    if (!p || !p.supported || p.on || p.permission === 'denied' || lsGet('mea_push_dismiss')) return '';
    return h`<div class="alert alert-info" style="margin-bottom:18px;align-items:center">${ic('bell')}<span><strong>Get alerts on your phone</strong> for messages, lessons and payments.</span><span class="row" style="margin-left:auto;gap:6px"><button class="btn btn-primary btn-sm" data-act="pushOn">Turn on</button><button class="btn btn-ghost btn-sm" data-act="appBannerHide" data-k="mea_push_dismiss">Not now</button></span></div>`;
  }
  if (!PWA.phone() || lsGet('mea_app_dismiss') || lsGet('mea_app_installed')) return '';
  return h`<div class="alert alert-info" style="margin-bottom:18px;align-items:center">${ic('download')}<span><strong>Get the MEA app</strong> — one tap to your timetable, messages and payments, with notifications.</span><span class="row" style="margin-left:auto;gap:6px">${PWA.deferred ? h`<button class="btn btn-primary btn-sm" data-act="appInstall">Install</button>` : h`<button class="btn btn-primary btn-sm" data-act="appHow">How</button>`}<button class="btn btn-ghost btn-sm" data-act="appBannerHide" data-k="mea_app_dismiss">Not now</button></span></div>`;
}
Actions.appBannerHide = t => { lsSet(t.dataset.k, '1'); render({ keepScroll: true }); };
Actions.appInstall = async () => { if (!PWA.deferred) { Actions.appHow(); return; } PWA.deferred.prompt(); const c = await PWA.deferred.userChoice.catch(() => null); PWA.deferred = null; if (c && c.outcome === 'accepted') lsSet('mea_app_installed', '1'); render({ keepScroll: true }); };
Actions.appHow = () => openModal({ title: 'Install the MEA app', body: PWA.ios()
  ? h`<ol class="stack" style="padding-left:20px"><li>Open this site in <strong>Safari</strong>.</li><li>Tap the <strong>Share</strong> button ${ic('upload')} at the bottom of the screen.</li><li>Scroll down and tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li><li>Open <strong>MEA</strong> from your Home Screen and sign in.</li><li>Tap <strong>Turn on</strong> when asked about notifications.</li></ol><p class="small muted">Notifications on iPhone need iOS 16.4 or later.</p>`
  : h`<ol class="stack" style="padding-left:20px"><li>Tap the browser menu (<strong>⋮</strong> at the top right in Chrome).</li><li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li><li>Open <strong>MEA</strong> from your home screen and sign in.</li><li>Tap <strong>Turn on</strong> when asked about notifications.</li></ol>`,
  foot: h`<button class="btn btn-primary" data-act="closeModal">OK</button>` });
