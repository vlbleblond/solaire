// Garde la page utilisable sans réseau. Le réseau passe d'abord ; s'il traîne plus de 4 s, la copie gardée prend le relais.
const V = 'solaire-10', F = ['./', 'index.html', 'autonome.js?v=10', 'moteur.js?v=10', 'voitures.js?v=10', 'lib/pdf.min.js', 'lib/pdf.worker.min.js', 'lib/xlsx.mini.min.js', 'manifest.webmanifest', 'icone-180.png', 'icone-512.png'];
addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(F.map(u => new Request(u, { cache: 'reload' })))).then(() => skipWaiting())); });
addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => clients.claim())); });
addEventListener('fetch', e => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || /version\.txt$|\/light\//.test(u.pathname)) return;
  const page = e.request.mode === 'navigate', cle = page ? 'index.html' : e.request;
  const copie = () => caches.match(cle, { ignoreSearch: page });
  const reseau = fetch(u.href, { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put(cle, k)); } return r; });
  e.respondWith(new Promise((ok, ko) => { const m = setTimeout(async () => { const c = await copie(); if (c) ok(c); }, 4000);
    reseau.then(r => { clearTimeout(m); ok(r); }, async x => { clearTimeout(m); const c = await copie(); c ? ok(c) : ko(x); }); })); });
