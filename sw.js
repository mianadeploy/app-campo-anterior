// Service worker – cache do código do app (os dados ficam no IndexedDB)
const CACHE = 'anterior-appcampo-0ab5b0ca44';
const CORE = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/db.js', 'js/zip.js', 'js/qr.js', 'js/kanban.js', 'js/equaliza.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // só os caches desta versão do site ("appcampo-…"): a "versão anterior", publicada em outro endereço da mesma origem, usa outro prefixo
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith('anterior-appcampo-')).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => {
    const net = fetch(e.request).then(r => {
      if (r && r.ok && !url.pathname.endsWith('seed.json')) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
      return r;
    }).catch(() => hit);
    return hit || net;
  }));
});
