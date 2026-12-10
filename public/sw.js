const CACHE = 'pa-v4';
const ASSETS = [
  '/manifest.webmanifest',
  '/icon.svg',
  '/offline.html',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(ASSETS.map((a) => c.add(a))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Las APIs siempre van a la red: los datos offline los maneja la app (IndexedDB).
  if (url.pathname.startsWith('/api/')) return;

  // Navegación: red primero; si falla, se sirve la última copia o la pantalla offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(async () => {
          const hit = await caches.match(req);
          return hit || caches.match('/offline.html');
        })
    );
    return;
  }

  // Estáticos (JS, CSS, imágenes): red primero y se guarda copia para uso offline.
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// Sincronización en segundo plano (si el navegador la soporta): avisa a la app.
self.addEventListener('sync', (e) => {
  if (e.tag !== 'pa-sync') return;
  e.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true }).then((cs) => {
      cs.forEach((c) => c.postMessage({ type: 'pa-sync' }));
    })
  );
});
