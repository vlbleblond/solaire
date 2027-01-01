// Version autonome : les données restent dans ce téléphone (IndexedDB), sans compte ni serveur.
(() => {
  const V = '6', F = ['index.html', 'autonome.js?v=' + V, 'moteur.js?v=' + V, 'voitures.js?v=' + V], ec = {};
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

  /* ---------- Partage chiffré entre téléphones ---------- */
  // Les données sont chiffrées ici (AES-256) avant de partir. Le fichier partage.txt du site est illisible sans le code.
  const COLS = ['mesures', 'jours', 'factures', 'invest', 'recharges', 'voitures', 'reglages', 'rappels'], PRIVE = 'prive/partage';
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }, de64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const flux = async (u, T) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(T)).arrayBuffer());
  const cleDe = code => { const m = String(code).trim().match(/^SOL1-([\w-]{43})$/); if (!m) throw new Error('code incomplet ou incorrect'); return crypto.subtle.importKey('raw', de64(m[1].replace(/-/g, '+').replace(/_/g, '/') + '='), 'AES-GCM', false, ['encrypt', 'decrypt']); };
  const nouveau = () => 'SOL1-' + b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const conf = () => tx('readonly', s => s.get(PRIVE)), garde = v => tx('readwrite', s => v ? s.put(v, PRIVE) : s.delete(PRIVE));
  const tout = async () => { const [k, v] = await Promise.all([tx('readonly', s => s.getAllKeys()), tx('readonly', s => s.getAll())]), d = {}; k.forEach((x, i) => { if (COLS.includes(x.split('/')[0])) d[x] = v[i]; }); return d; };
  async function chiffre(code) {
    const docs = await tout(); if (!Object.keys(docs).length) throw new Error('aucune donnée à partager');
    const le = new Date().toISOString(), iv = crypto.getRandomValues(new Uint8Array(12)), z = await flux(new TextEncoder().encode(JSON.stringify({ app: 'rentabilite-solaire', le, docs })), new CompressionStream('gzip'));
    return { le, texte: b64(iv) + '.' + b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cleDe(code), z))) };
  }
  async function dechiffre(code, t) { const [a, b] = t.trim().split('.'), k = await cleDe(code); let z; try { z = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: de64(a) }, k, de64(b)); } catch { throw new Error('ce code ne correspond pas aux données partagées'); } return JSON.parse(new TextDecoder().decode(await flux(new Uint8Array(z), new DecompressionStream('gzip')))); }
  async function envoie(c) {
    if (!c.jeton) throw new Error('jeton GitHub manquant');
    const o = location.hostname.split('.')[0], r = location.pathname.split('/')[1], u = `https://api.github.com/repos/${o}/${r}/contents/partage.txt`, H = { Authorization: 'Bearer ' + c.jeton, Accept: 'application/vnd.github+json' };
    const e = await chiffre(c.code), a = await fetch(u, { headers: H, cache: 'no-store' }); if (a.status === 401 || a.status === 403) throw new Error('GitHub refuse le jeton (expiré ou droits insuffisants)');
    const sha = a.ok ? (await a.json()).sha : undefined, p = await fetch(u, { method: 'PUT', headers: H, body: JSON.stringify({ message: 'Données partagées (chiffrées)', content: btoa(e.texte), ...(sha ? { sha } : {}) }) });
    if (!p.ok) throw new Error(p.status === 401 || p.status === 403 || p.status === 404 ? 'GitHub refuse l’envoi : vérifiez les droits du jeton' : 'GitHub ne répond pas (' + p.status + ')');
    await garde({ ...c, le: e.le }); return e.le;
  }
  async function recoit(c) {
    const r = await fetch('partage.txt?' + Date.now(), { cache: 'no-store' }); if (r.status === 404) throw new Error('rien n’a encore été partagé'); if (!r.ok) throw new Error('site injoignable');
    const d = await dechiffre(c.code, await r.text()); if (d.app !== 'rentabilite-solaire') throw new Error('données inconnues'); if (c.le && d.le <= c.le) return c.le;
    const base = await ouvre; await new Promise((ok, ko) => { const t = base.transaction('docs', 'readwrite'), s = t.objectStore('docs'); for (const k of COLS) s.delete(IDBKeyRange.bound(k + '/', k + '0', false, true)); for (const [k, v] of Object.entries(d.docs)) if (COLS.includes(k.split('/')[0])) s.put(v, k); s.put({ ...c, le: d.le }, PRIVE); t.oncomplete = ok; t.onerror = t.onabort = () => ko(t.error); });
    for (const k of COLS) await dit(k); return d.le;
  }
  const quand = s => s ? new Date(s).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  addEventListener('DOMContentLoaded', () => {
    const D = document.createElement('details'); D.id = 'part'; D.innerHTML = `<summary>Partager avec un autre téléphone</summary><div>
<div id="p0"><p>Un téléphone envoie ses données, l’autre les reçoit tout seul à chaque ouverture. Elles sont chiffrées avant de partir.</p><p><button id="pa" type="button">J’envoie mes données</button> <button class="q" id="pb" type="button">Je reçois les données</button></p></div>
<div id="p1" hidden><p><b>1. Le jeton GitHub</b>, pour autoriser l’envoi. Il reste dans ce téléphone.</p><div class="f" style="grid-template-columns:minmax(0,1fr)"><label>Jeton<input id="pj" type="password" autocomplete="off" placeholder="github_pat_…"></label></div><p><b>2. Le code à donner à l’autre téléphone.</b> Il permet de lire vos données : envoyez-le seulement à la bonne personne.</p><p><code id="pk" style="overflow-wrap:anywhere"></code></p><p><button id="pc" class="q" type="button">Copier le code</button> <button id="pe" type="button">Envoyer maintenant</button></p></div>
<div id="p2" hidden><div class="f" style="grid-template-columns:minmax(0,1fr)"><label>Code reçu<input id="pr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="SOL1-…"></label></div><p><button id="pg" type="button">Recevoir les données</button></p></div>
<p id="ps" class="sm" aria-live="polite"></p><p id="px" hidden><button class="q" id="pz" type="button">Arrêter le partage sur ce téléphone</button></p></div>`;
    document.querySelector('.plus details').before(D); const $ = i => document.getElementById(i), dis = t => { $('ps').textContent = t; }; let C = null, occupe = false;
    const note = document.createElement('p'); note.id = 'pn'; note.hidden = true; note.style.fontWeight = '600'; $('fichiers').before(note);
    const vue = () => { const r = C?.role; $('p0').hidden = !!r; $('p1').hidden = r !== 'envoi'; $('p2').hidden = r !== 'reception'; $('px').hidden = !r; if (r === 'envoi') { $('pk').textContent = C.code; $('pj').placeholder = C.jeton ? 'Jeton enregistré' : 'github_pat_…'; } if (r === 'reception') $('pr').placeholder = C.code ? 'Code enregistré' : 'SOL1-…'; note.hidden = !(r === 'reception' && C.code); note.textContent = 'Ce téléphone reçoit les données partagées : rien à ajouter ici, tout fichier ajouté serait remplacé au prochain envoi.'; };
    const fais = async (f, t) => { if (occupe) return; occupe = true; dis(t); try { await f(); } catch (e) { dis('Échec : ' + (e?.message === 'Failed to fetch' || e?.message === 'Load failed' ? 'pas d’Internet' : e?.message || 'erreur') + '.'); } occupe = false; C = await conf() || C; vue(); };
    const envoi = () => fais(async () => { dis('Envoyé le ' + quand(await envoie(C)) + '. Visible sur l’autre téléphone dans une à deux minutes.'); }, 'Envoi en cours…'), recu = () => fais(async () => { dis('À jour : données du ' + quand(await recoit(C)) + '.'); }, 'Réception en cours…');
    $('pa').onclick = async () => { C = { role: 'envoi', code: nouveau() }; await garde(C); vue(); }; $('pb').onclick = () => { C = { role: 'reception' }; vue(); };
    $('pc').onclick = async () => { try { await navigator.clipboard.writeText(C.code); dis('Code copié.'); } catch { dis('Touchez longuement le code pour le copier.'); } };
    $('pe').onclick = async () => { const j = $('pj').value.trim(); if (j) { C = { ...C, jeton: j }; await garde(C); $('pj').value = ''; } envoi(); };
    $('pg').onclick = () => fais(async () => { const code = $('pr').value.trim() || C.code || ''; await cleDe(code); const n = { role: 'reception', code }; C = n; const le = await recoit(n); $('pr').value = ''; dis('C’est prêt : données du ' + quand(le) + '. Elles se mettront à jour toutes seules.'); }, 'Réception en cours…');
    $('pz').onclick = async () => { const b = $('pz'); if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = 'Confirmer l’arrêt ?'; return; } delete b.dataset.ok; b.textContent = 'Arrêter le partage sur ce téléphone'; await garde(null); C = null; vue(); dis('Partage arrêté ici. Les données déjà reçues restent.'); };
    window.AUTONOME.apres = () => { if (C?.role === 'envoi' && C.jeton) envoi(); };
    const auto = () => { if (C?.role === 'reception' && C.code && !document.hidden) recu(); };
    conf().then(c => { C = c || null; vue(); if (C?.le) dis((C.role === 'envoi' ? 'Dernier envoi : ' : 'Données du ') + quand(C.le) + '.'); auto(); }).catch(() => {}); addEventListener('visibilitychange', auto);
  });
})();
