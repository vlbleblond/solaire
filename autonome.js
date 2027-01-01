// Version autonome : les données restent dans ce téléphone (IndexedDB), sans compte ni serveur.
(() => {
  const V = '10', F = ['index.html', 'autonome.js?v=' + V, 'moteur.js?v=' + V, 'voitures.js?v=' + V], ec = {};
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

  /* ---------- Version light : seul le total gagné est envoyé, jamais les documents ---------- */
  const PRIVE = 'prive/partage', conf = () => tx('readonly', s => s.get(PRIVE)), garde = v => tx('readwrite', s => s.put(v, PRIVE));
  const [O, D] = [location.hostname.split('.')[0], location.pathname.split('/')[1]], API0 = `https://api.github.com/repos/${O}/${D}/contents/light/`;
  async function envoie(jeton, ligne, nom = 'total.txt') {
    const API = API0 + nom, H = { Authorization: 'Bearer ' + jeton, Accept: 'application/vnd.github+json' }, a = await fetch(API, { headers: H, cache: 'no-store' });
    if (a.status === 401 || a.status === 403) throw new Error('GitHub refuse le jeton (expiré ou droits insuffisants)');
    const f = a.ok ? await a.json() : {}; if (f.content && atob(f.content.replace(/\s/g, '')).trim() === ligne) return false;
    const p = await fetch(API, { method: 'PUT', headers: H, body: JSON.stringify({ message: nom === 'total.txt' ? 'Total de la version light' : 'Heures creuses', content: btoa(ligne + '\n'), ...(f.sha ? { sha: f.sha } : {}) }) });
    if (!p.ok) throw new Error([401, 403, 404].includes(p.status) ? 'GitHub refuse l’envoi : vérifiez les droits du jeton' : 'GitHub ne répond pas (' + p.status + ')'); return true;
  }
  addEventListener('DOMContentLoaded', () => {
    const d = document.createElement('details'); d.id = 'part'; d.innerHTML = `<summary>Version light à partager</summary><div><p>Une page simple : heures creuses ou pleines, rappels et total gagné. Aucun document, aucun prix, aucun montant d’achat.</p><p><a id="pl" style="color:var(--sol);overflow-wrap:anywhere"></a></p>
<p><b>Total affiché là-bas : <span id="pt">…</span></b></p><p id="pm" class="sm"></p>
<p><button class="q" id="pc" type="button">Copier la ligne</button> <a id="pg" target="_blank" rel="noopener" style="display:inline-block;padding:10px 4px;color:var(--sol)">Modifier sur GitHub</a></p>
<div id="ph" hidden><p><b>Les widgets et la version light ont encore les anciennes heures creuses.</b> Copiez les nouvelles, puis remplacez tout le contenu du fichier sur GitHub.</p><p><button class="q" id="pi" type="button">Copier les horaires</button> <a target="_blank" rel="noopener" style="display:inline-block;padding:10px 4px;color:var(--sol)" href="https://github.com/${O}/${D}/edit/main/light/horaires.json">Modifier sur GitHub</a></p></div>
<details id="pa"><summary style="font-size:16px">Envoi automatique (facultatif)</summary><div><p class="sm">Avec un jeton GitHub, le total part tout seul après chaque ajout. Le jeton reste dans ce téléphone.</p><label class="sm">Jeton<input id="pj" type="password" autocomplete="off" placeholder="github_pat_…"></label><p><button id="pe" type="button">Enregistrer et envoyer</button> <button class="q" id="pz" type="button" hidden>Oublier le jeton</button></p></div></details><p id="ps" class="sm" aria-live="polite"></p></div>`;
    document.querySelector('.plus details').before(d); const $ = i => document.getElementById(i), dis = t => { $('ps').textContent = t; }; let ligne = null, hor = null, C = {}, occupe = false, prêt = false;
    $('pl').href = new URL('light/', location.href.split(/[?#]/)[0]).href; $('pl').textContent = $('pl').href; $('pg').href = `https://github.com/${O}/${D}/edit/main/light/total.txt`;
    const vue = async () => { $('pz').hidden = !C.jeton; $('pj').placeholder = C.jeton ? 'Jeton enregistré' : 'github_pat_…'; let t = ''; try { const r = await fetch('light/total.txt?' + Date.now(), { cache: 'no-store' }); if (r.ok) t = (await r.text()).trim(); } catch {} const n = parseInt(t, 10); $('pt').textContent = n > 0 ? n + ' €' : 'inconnu';
      $('pm').textContent = !ligne || t === ligne ? (t && ligne ? 'À jour.' : '') : C.jeton ? '' : `Votre appli calcule ${ligne.split(';')[0]} €. Pour l’actualiser, remplacez la ligne sur GitHub par : ${ligne}`; };
    const envoi = async () => { if (occupe || !C.jeton || !ligne) return; occupe = true; try { const a = await envoie(C.jeton, ligne), b = hor && await envoie(C.jeton, hor, 'horaires.json'); if (a || b) dis('Total envoyé. Visible dans une à deux minutes.'); else dis('Total déjà à jour.'); } catch (e) { dis('Échec : ' + (/fetch|Load/.test(e?.message) ? 'pas d’Internet' : e?.message || 'erreur') + '.'); } occupe = false; };
    // heures creuses : lues par la version light et par les widgets
    const voirH = async () => { let x = ''; try { const r = await fetch('light/horaires.json?' + Date.now(), { cache: 'no-store' }); if (r.ok) x = JSON.stringify((await r.json()).versions); } catch { return; } const diff = hor && x !== JSON.stringify(JSON.parse(hor).versions); $('ph').hidden = !diff || !!C.jeton; if (diff && !C.jeton) $('part').open = true; };
    window.AUTONOME.horaires = o => { const s = JSON.stringify(o), neuf = s !== hor; hor = s; if (neuf && prêt) { voirH(); envoi(); } };
    $('pi').onclick = async () => { try { await navigator.clipboard.writeText(hor); dis('Horaires copiés.'); } catch { dis(hor); } };
    window.AUTONOME.total = l => { const neuf = l !== ligne; ligne = l; if (neuf && prêt) { vue(); envoi(); } };
    $('pc').onclick = async () => { if (!ligne) return dis('Ajoutez d’abord vos documents.'); try { await navigator.clipboard.writeText(ligne); dis('Ligne copiée.'); } catch { dis(ligne); } };
    $('pe').onclick = async () => { const j = $('pj').value.trim(); if (j) { C = { jeton: j }; await garde(C); $('pj').value = ''; } if (!C.jeton) return dis('Collez d’abord le jeton.'); dis('Envoi en cours…'); await envoi(); vue(); };
    $('pz').onclick = async () => { C = {}; await garde(C); dis('Jeton oublié.'); vue(); };
    conf().then(c => { C = c?.jeton ? { jeton: c.jeton } : {}; }).catch(() => {}).finally(() => { prêt = true; vue(); voirH(); envoi(); });
  });
})();
