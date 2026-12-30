const VERSION = '20261230-14';
const CACHE = 'agibam-' + VERSION;

const CORE = [
  './',
  './index.html',
  './styles.css?v=' + VERSION,
  './app.js?v=' + VERSION,
  './catalog.json?v=' + VERSION,
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-64.png',
  './og-image.png',
  './privacy.html',
  './images/story-01-cloud.webp',
  './images/story-02-bunny.webp',
  './images/story-03-whale.webp',
  './images/story-04-squirrel.webp',
  './images/story-05-train.webp',
  './images/story-06-otter.webp',
  './images/story-07-fox.webp',
  './images/story-08-bear.webp',
  './images/story-09-car.webp',
  './images/story-10-moral.webp',
  './audio/outro-default.mp3',
  './audio/outro-yudam.mp3',
  './audio/outro-dami.mp3',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 음원은 Range 요청/브라우저 캐시가 필요하므로 서비스워커가 가로채지 않는다
  if (req.headers.has('range') || req.destination === 'audio' || /\.mp3$/i.test(url.pathname)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }).then((hit) => hit || caches.match('./')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});
