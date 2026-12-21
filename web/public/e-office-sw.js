/* eOffice service worker (scope /e-office).
   Keeps the office screen and its code on the phone so it opens with no signal.
   Data is kept separately by the page in IndexedDB; API calls are never cached here. */
const CACHE = 'saplaya-eoffice-v3';
const SHELL = ['/e-office', '/e-office/manifest.webmanifest', '/saplaya-round.png', '/saplaya-brand.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('saplaya-eoffice-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The office page: newest when online, saved copy when offline.
  if (request.mode === 'navigate' && url.pathname.startsWith('/e-office')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Only the office itself is kept for offline use, never the install page or other screens.
          if (response.ok && (url.pathname === '/e-office' || url.pathname === '/e-office/')) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put('/e-office', copy));
          }
          return response;
        })
        .catch(() => caches.match(url.pathname.startsWith('/e-office/install') ? request : '/e-office').then((hit) => hit || caches.match('/e-office'))),
    );
    return;
  }

  // Built code and images never change under the same name: keep the first copy.
  if (url.pathname.startsWith('/_next/static/') || SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })),
    );
  }
});

// New-order alerts: tapping one opens the office on the right tab.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/e-office';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).pathname.startsWith('/e-office'));
      if (open) return open.focus().then((client) => client && client.navigate ? client.navigate(target) : undefined);
      return self.clients.openWindow(target);
    }),
  );
});
