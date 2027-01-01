// Permet d'ouvrir l'appli sans réseau. L'appli elle-même : réseau d'abord, copie locale sinon.
const SHELL = 'reprise-shell-4', IMG = 'reprise-img-1', MAX = 500;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'demo.js', 'font.woff2', 'mono.woff2', 'art/o-stack.webp', 'art/o-check.webp', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('reprise-') && k !== SHELL && k !== IMG).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) return e.respondWith(shell(e.request));
  if (u.hostname === 'image.tmdb.org') return e.respondWith(image(e.request));
});

async function shell(req) {
  const c = await caches.open(SHELL);
  try {
    const r = await fetch(req);
    if (r.ok) c.put(req, r.clone());
    return r;
  } catch (err) {
    return (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && await c.match('index.html')) || Response.error();
  }
}

async function image(req) {
  const c = await caches.open(IMG), hit = await c.match(req.url);
  if (hit) return hit;
  try {
    const r = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (r.ok) {
      await c.put(req.url, r.clone()).catch(() => {});
      const ks = await c.keys();
      if (ks.length > MAX) await Promise.all(ks.slice(0, ks.length - MAX).map(k => c.delete(k)));
    }
    return r;
  } catch (err) { return fetch(req); }
}
