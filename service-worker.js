// שומר את מעטפת האפליקציה בלבד. אריחי מפה ושאילתות לשרת אינם נשמרים כאן.
const CACHE = 'km-shell-v2';
const LEAFLET = [
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js',
];
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.json',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', ...LEAFLET,
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('km-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Leaflet בגרסה קבועה: קודם מהמטמון
  if (LEAFLET.includes(request.url)) {
    e.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
    return;
  }
  if (url.origin !== location.origin) return;

  // קבצי האפליקציה: קודם מהרשת, כדי שעדכונים ייקלטו; בלי רשת, מהמטמון
  e.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)));
        }
        return res;
      })
      .catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error())
  );
});
