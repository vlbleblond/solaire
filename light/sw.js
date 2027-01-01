// Version light : réseau d'abord, copie gardée si le réseau manque ou traîne.
const V = 'light-1';
addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(['./', 'rappels.ics'])).then(() => skipWaiting())); });
addEventListener('activate', e => { e.waitUntil(clients.claim()); });
addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || e.request.mode !== 'navigate' || u.pathname.endsWith('.ics') || u.origin !== location.origin) return;
  const r = fetch(u.href, { cache: 'no-cache' }).then(x => { if (x.ok) { const k = x.clone(); caches.open(V).then(c => c.put('./', k)); } return x; });
  e.respondWith(new Promise((ok, ko) => { const copie = () => caches.match('./'), m = setTimeout(async () => { const c = await copie(); if (c) ok(c); }, 4000); r.then(x => { clearTimeout(m); ok(x); }, async x => { clearTimeout(m); const c = await copie(); c ? ok(c) : ko(x); }); })); });
