// Service Worker – Reiseübersetzer
// Cached resources: App-Shell + externe Bibliotheken

const CACHE = 'uebersetzer-v1';

// Resources to cache on install
const PRECACHE = [
  '/',
  '/index.html',
  '/manifest.json',
  'https://cdn.jsdelivr.net/npm/pinyin-pro@3/dist/index.min.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
];

// Install: cache app shell
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => {
      // Cache local files strictly, CDN files best-effort
      return Promise.allSettled(
        PRECACHE.map(url =>
          cache.add(url).catch(e => console.log('Cache miss:', url, e))
        )
      );
    }).then(() => self.skipWaiting())
  );
});

// Activate: clean old caches
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Fetch strategy:
// - App shell (HTML/manifest): Cache First
// - CDN libraries: Cache First
// - API calls (translation, etc.): Network First, no cache
// - Everything else: Network with cache fallback
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Skip non-GET requests
  if (event.request.method !== 'GET') return;

  // API calls → network only (no cache)
  if (url.hostname === 'api.mymemory.translated.net' ||
      url.hostname === 'api.anthropic.com' ||
      url.hostname === 'jsonblob.com') {
    event.respondWith(fetch(event.request).catch(() =>
      new Response(JSON.stringify({error: 'offline'}),
        {headers: {'Content-Type': 'application/json'}})
    ));
    return;
  }

  // Tesseract language data (large, cache after first download)
  if (url.hostname.includes('jsdelivr.net') &&
      (url.pathname.includes('tessdata') || url.pathname.includes('tesseract'))) {
    event.respondWith(
      caches.open(CACHE).then(cache =>
        cache.match(event.request).then(cached => {
          if (cached) return cached;
          return fetch(event.request).then(response => {
            if (response.ok) cache.put(event.request, response.clone());
            return response;
          });
        })
      )
    );
    return;
  }

  // App shell + CDN libraries → Cache First
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(response => {
        if (response.ok && (
          event.request.url.includes(self.location.origin) ||
          event.request.url.includes('jsdelivr.net')
        )) {
          caches.open(CACHE).then(cache => cache.put(event.request, response.clone()));
        }
        return response;
      }).catch(() => {
        // Offline fallback for navigation
        if (event.request.mode === 'navigate') {
          return caches.match('/index.html');
        }
      });
    })
  );
});
