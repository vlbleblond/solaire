// Garde la page utilisable sans réseau. Le réseau passe d'abord, pour prendre les mises à jour.
const V = 'solaire-2', F = ['./', 'index.html', 'autonome.js', 'moteur.js', 'voitures.js', 'lib/pdf.min.js', 'lib/pdf.worker.min.js', 'lib/xlsx.mini.min.js', 'manifest.webmanifest', 'icone-180.png', 'icone-512.png'];
addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(F)).then(() => skipWaiting())); });
addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => clients.claim())); });
addEventListener('fetch', e => { if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(V).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))); });
