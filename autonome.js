// Version autonome : les données restent dans ce téléphone (IndexedDB), sans compte ni serveur.
(() => {
  window.AUTONOME = true; const ec = {};
  const ouvre = new Promise((ok, ko) => { const r = indexedDB.open('rentabilite-solaire', 1); r.onupgradeneeded = () => r.result.createObjectStore('docs'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  const tx = async (mode, f) => { const d = await ouvre; return new Promise((ok, ko) => { const t = d.transaction('docs', mode), q = f(t.objectStore('docs')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => ko(t.error || new Error('enregistrement impossible')); }); };
  const lit = async c => { const p = IDBKeyRange.bound(c + '/', c + '0', false, true), [k, v] = await Promise.all([tx('readonly', s => s.getAllKeys(p)), tx('readonly', s => s.getAll(p))]); return { metadata: { fromCache: false }, docs: k.map((x, i) => ({ id: x.slice(c.length + 1), data: () => v[i] })) }; };
  const dit = async c => { for (const f of ec[c] || []) f(await lit(c)); };
  const db = { collection: c => ({ onSnapshot: (f, ko) => { (ec[c] ||= []).push(f); lit(c).then(f, ko); } }),
    doc: p => ({ set: async v => { await tx('readwrite', s => s.put(JSON.parse(JSON.stringify(v)), p)); await dit(p.split('/')[0]); }, delete: async () => { await tx('readwrite', s => s.delete(p)); await dit(p.split('/')[0]); } }) };
  window.claude = { use: async n => { if (n !== 'db') return null; try { await ouvre; return db; } catch { return null; } } };
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
