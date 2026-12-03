/* Saplaya web push worker.
 * Firebase Cloud Messaging delivers standard Web Push messages; this worker shows them and
 * opens the Market link when tapped. No third-party scripts are loaded here. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

function safeLink(value) {
  try {
    const url = new URL(value || '/notifications', self.location.origin);
    const allowed = url.origin === self.location.origin || /(^|\.)saplaya\.org$/.test(url.hostname);
    return allowed ? url.href : new URL('/notifications', self.location.origin).href;
  } catch {
    return new URL('/', self.location.origin).href;
  }
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { notification: { body: event.data ? event.data.text() : '' } };
  }
  const notification = payload.notification || {};
  const data = payload.data || {};
  const link = (payload.fcmOptions && payload.fcmOptions.link) || data.link;
  const title = notification.title || data.title || 'Saplaya';
  event.waitUntil(self.registration.showNotification(title, {
    body: notification.body || data.body || '',
    icon: notification.icon || '/saplaya-icon.png',
    badge: '/saplaya-icon.png',
    tag: data.notification_id || undefined,
    data: { link: safeLink(link) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.link) || safeLink('/notifications');
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url === target && 'focus' in client) return client.focus();
    }
    return self.clients.openWindow(target);
  })());
});
