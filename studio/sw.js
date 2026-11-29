// HAI-FX Studio service worker (browser tier only): the page works offline and can be installed, which
// also makes Safari keep the site's data. Network first, so a new version arrives as soon as it is online;
// the cache is the fallback. Data never passes through here (it lives in IndexedDB).
const CACHE = 'hai-fx-v1';
const SHELL = ['./', 'index.html', 'runtime.js', 'fxcore.js', 'fxgpu.js', 'fxexport.js', 'templates.json', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/') || u.pathname.includes('/_blob/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
