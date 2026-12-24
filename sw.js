// keeps the app working offline at the court
const CACHE = 'petanque-v29';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png', './fonts/fonts.css', './fonts/ibm-plex-sans-thai-latin-400-normal.woff2', './fonts/ibm-plex-sans-thai-latin-500-normal.woff2', './fonts/ibm-plex-sans-thai-latin-600-normal.woff2', './fonts/ibm-plex-sans-thai-thai-400-normal.woff2', './fonts/ibm-plex-sans-thai-thai-500-normal.woff2', './fonts/ibm-plex-sans-thai-thai-600-normal.woff2', './fonts/kanit-latin-400-normal.woff2', './fonts/kanit-latin-500-normal.woff2', './fonts/kanit-latin-600-normal.woff2', './fonts/kanit-thai-400-normal.woff2', './fonts/kanit-thai-500-normal.woff2', './fonts/kanit-thai-600-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
