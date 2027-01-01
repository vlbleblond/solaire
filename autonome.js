// Version autonome : les données restent dans ce téléphone (IndexedDB), sans compte ni serveur.
(() => {
  const V = '5', F = ['index.html', 'autonome.js?v=' + V, 'moteur.js?v=' + V, 'voitures.js?v=' + V], ec = {};
  const neuve = async () => { try { const r = await fetch('version.txt?' + Date.now(), { cache: 'no-store' }); const v = r.ok ? (await r.text()).trim() : V; return /^\d+$/.test(v) && +v > +V; } catch { return false; } };
  // vérifie d'abord que le site répond, puis vide l'ancienne copie ; les données (IndexedDB) ne sont pas touchées
  const maj = async () => { const r = await fetch('index.html?' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('hors ligne'); for (const k of await caches.keys()) await caches.delete(k); const s = await navigator.serviceWorker?.getRegistration(); await s?.update().catch(() => {}); location.replace('./?maj=' + Date.now() + location.hash); };
  window.AUTONOME = { version: V, neuve, maj };
  const souci = t => { const e = document.getElementById('sous'); if (e) e.textContent = 'Problème au démarrage : ' + t + '. Essayez Détail > Mettre à jour.'; };
  addEventListener('error', e => e.message && souci(e.message)); addEventListener('unhandledrejection', e => souci(e.reason?.message || 'erreur'));
  // iOS laisse parfois la première ouverture sans réponse : on réessaie
  const essai = () => new Promise((ok, ko) => { const r = indexedDB.open('rentabilite-solaire', 1), m = setTimeout(() => ko(new Error('les données ne répondent pas')), 2500); r.onupgradeneeded = () => r.result.createObjectStore('docs'); r.onsuccess = () => { clearTimeout(m); ok(r.result); }; r.onerror = () => { clearTimeout(m); ko(r.error); }; });
  const ouvre = essai().catch(essai).catch(essai).catch(essai);
  const tx = async (mode, f) => { const d = await ouvre; return new Promise((ok, ko) => { const t = d.transaction('docs', mode), q = f(t.objectStore('docs')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ko(t.error || new Error('enregistrement impossible')); }); };
  const lit = async c => { const p = IDBKeyRange.bound(c + '/', c + '0', false, true), [k, v] = await Promise.all([tx('readonly', s => s.getAllKeys(p)), tx('readonly', s => s.getAll(p))]); return { metadata: { fromCache: false }, docs: k.map((x, i) => ({ id: x.slice(c.length + 1), data: () => v[i] })) }; };
  const dit = async c => { for (const f of ec[c] || []) f(await lit(c)); };
  const db = { collection: c => ({ onSnapshot: (f, ko) => { (ec[c] ||= []).push(f); lit(c).then(f, ko); } }),
    doc: p => ({ set: async v => { await tx('readwrite', s => s.put(JSON.parse(JSON.stringify(v)), p)); await dit(p.split('/')[0]); }, delete: async () => { await tx('readwrite', s => s.delete(p)); await dit(p.split('/')[0]); } }) };
  window.claude = { use: async n => { if (n !== 'db') return null; try { await ouvre; return db; } catch { return null; } } };
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
