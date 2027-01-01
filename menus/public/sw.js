// L'appli s'ouvre aussi sans réseau : la version en ligne passe d'abord, la copie prend le relais après 3 s.
const V = 'menus-10', F = ['/', '/app.js', '/ingredients.js', '/pdf.js', '/lib/jspdf.js', '/manifest.webmanifest', '/icone-180.png', '/icone-512.png'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return; const cle = e.request.mode === 'navigate' ? '/' : u.pathname, copie = () => caches.match(cle);
  const r = fetch(e.request.mode === 'navigate' ? '/' : e.request, { cache: 'no-cache' }).then(x => { if (x.ok && F.includes(cle)) { const k = x.clone(); caches.open(V).then(c => c.put(cle, k)); } return x; });
  e.respondWith(new Promise((ok, ko) => { const m = setTimeout(async () => { const c = await copie(); if (c) ok(c); }, 3000); r.then(x => { clearTimeout(m); ok(x); }, async x => { clearTimeout(m); const c = await copie(); c ? ok(c) : ko(x); }); })); });
