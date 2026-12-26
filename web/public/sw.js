// Keeps the app, the Quran data and the fonts already used on the device: opens without internet. App files are asked for
// fresh first; fonts and data never change under the same name in one version.
const CACHE = 'ayah-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE && !/^ayah-(nano|footage)/.test(x)).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/footage/') || /* kept by media/footage.ts */ e.request.headers.has('range')) return;
  const keep = r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; };
  e.respondWith(/\/(fonts|data|finder)\//.test(u.pathname) ? caches.match(e.request).then(r => r ?? fetch(e.request).then(keep)) : fetch(e.request).then(keep).catch(() => caches.match(e.request).then(r => r ?? Response.error())));
});
