// keeps the app working offline at the court
const CACHE = 'petanque-v42';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon25-192.png', './icon25-512.png', './icon25-180.png', './icon25-mask-512.png', './fonts/prompt-thai-400-normal.woff2', './fonts/prompt-latin-400-normal.woff2', './fonts/prompt-thai-500-normal.woff2', './fonts/prompt-latin-500-normal.woff2', './fonts/prompt-thai-600-normal.woff2', './fonts/prompt-latin-600-normal.woff2', './fonts/prompt-thai-700-normal.woff2', './fonts/prompt-latin-700-normal.woff2', './fonts/fonts.css'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // the website first, asking it whether the page changed (not the browser's short-term copy); the offline copy when there is no signal
  const same = new URL(e.request.url).origin === location.origin, req = same ? new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : e.request;
  e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
