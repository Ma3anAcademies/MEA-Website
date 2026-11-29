/* MEA app service worker: makes the site installable, shows a friendly page when the
   phone is offline, and shows phone notifications sent by the server (Web Push).
   It deliberately doesn't cache the app itself, so families always get the latest version. */
const OFFLINE = '/offline.html', CACHE = 'mea-offline-v1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([OFFLINE, '/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Only page loads are handled: if the network fails, show the offline page.
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});

self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'MEA', {
    body: d.body || '', icon: '/icon-192.png', badge: '/badge-96.png',
    data: { url: d.url || '/' }, tag: d.tag || undefined, renotify: !!d.tag
  }));
});
// Tapping a notification opens the app at the right page (reusing an open window if there is one).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).origin === self.location.origin);
    if (open) return open.focus().then(c => (c || open).navigate ? (c || open).navigate(url) : null).catch(() => self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }));
});
// The browser renewed this device's subscription: tell the server the new one.
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    const r = await fetch('/api/push'); const { publicKey } = await r.json();
    const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    await fetch('/api/push', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON() }) });
  })());
});
