// Scout service worker: makes the app installable and shows push notifications
// for new finds. It does not cache pages or API responses.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() }; }
  const url = typeof data.url === 'string' ? data.url : '/app/notifications';
  const external = /^https:\/\//.test(url) && new URL(url).origin !== self.location.origin;
  event.waitUntil(self.registration.showNotification(data.title || 'New find on Scout', {
    body: data.body || 'A new listing matches one of your searches.',
    tag: data.tag || 'scout',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    ...(data.image && { image: data.image }),
    data: { url },
    ...(external && { actions: [{ action: 'open', title: 'Open listing' }, { action: 'scout', title: 'View in Scout' }] }),
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = event.action === 'scout' ? '/app/notifications' : event.notification.data?.url || '/app/notifications';
  event.waitUntil((async () => {
    const destination = new URL(target, self.location.origin);
    if (destination.origin !== self.location.origin) return self.clients.openWindow(destination.href);
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const current = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (current) {
      try { const navigated = await current.navigate(destination.href); if (navigated) return navigated.focus(); }
      catch { /* The original tab may have closed while the notification was clicked. */ }
    }
    return self.clients.openWindow(destination.href);
  })());
});
