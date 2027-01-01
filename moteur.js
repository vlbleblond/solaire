// Moteur de calcul : lecture des rapports Enphase, des factures TotalEnergies, et calcul du gain.
// Aucune dépendance au navigateur : testable seul.
(function (root) {
const K = ['P', 'C', 'E', 'I', 'S', 'D']; // produit, consommé, exporté, importé, stocké batterie, déchargé batterie (Wh)
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const num = s => { s = String(s ?? '').replace(/[\s\u00a0\u202f"]/g, '').replace(',', '.'); return s === '' || isNaN(+s) ? null : +s; };
const pad = n => String(n).padStart(2, '0');
const daysIn = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

/* ---------- Rapport Enphase ---------- */
function column(h) {
  h = plain(h);
  if (/decharg|discharg/.test(h)) return 'D';
  if (/stock|stored|charg/.test(h)) return 'S';
  if (/export|inject/.test(h)) return 'E';
  if (/import|soutir/.test(h)) return 'I';
  if (/consom|consum/.test(h)) return 'C';
  if (/produ/.test(h)) return 'P';
  return null;
}
function splitLine(l, sep) {
  const out = []; let cur = '', q = false;
  for (const c of l) { if (c === '"') q = !q; else if (c === sep && !q) { out.push(cur); cur = ''; } else cur += c; }
  out.push(cur); return out.map(s => s.trim());
}
function parseEnphase(text) {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim());
  const hi = lines.findIndex(l => /date/i.test(l) && /wh/i.test(l));
  if (hi < 0) throw new Error("ce n'est pas un rapport d'énergie Enphase (colonnes de date et de Wh introuvables)");
  const sep = [';', '\t', ','].sort((a, b) => lines[hi].split(b).length - lines[hi].split(a).length)[0];
  const head = splitLine(lines[hi], sep);
  const cols = [];
  head.forEach((h, i) => { const k = i && column(h); if (k && !cols.some(c => c.k === k)) cols.push({ i, k, f: /kwh/i.test(h) ? 1000 : 1 }); });
  if (!cols.length) throw new Error('aucune colonne d\u2019énergie reconnue');
  const raw = []; let total = null;
  for (const l of lines.slice(hi + 1)) {
    const c = splitLine(l, sep);
    if (/^total/i.test(c[0])) { total = c; continue; }
    let m, a, b, y;
    if (m = c[0].match(/^(\d{4})-(\d\d)-(\d\d)(?:[T ]+(\d{1,2}):(\d\d))?/)) { y = +m[1]; raw.push({ iso: 1, y, a: +m[2], b: +m[3], h: m[4], mi: m[5], c }); }
    else if (m = c[0].match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:[ ,T]+(\d{1,2})[:h](\d\d)(?::\d\d)?\s*([AP]M)?)?/i)) {
      let h = m[4]; if (h != null && m[6]) h = (+h % 12) + (/p/i.test(m[6]) ? 12 : 0);
      raw.push({ y: +m[3], a: +m[1], b: +m[2], h, mi: m[5], c });
    }
  }
  if (!raw.length) throw new Error('aucune ligne datée lisible');
  // jour/mois ou mois/jour : tranché par les données, jamais deviné si elles disent le contraire
  const us = !raw[0].iso && raw.some(r => r.b > 12);
  if (us && raw.some(r => r.a > 12)) throw new Error('format de date incohérent');
  const rows = raw.map(r => ({ ym: `${r.y}-${pad(r.iso || us ? r.a : r.b)}`, d: r.iso || us ? r.b : r.a, t: r.h == null ? null : +r.h * 60 + +r.mi, c: r.c }));
  const perDay = {}; rows.forEach(r => { const k = r.ym + r.d; perDay[k] = (perDay[k] || 0) + 1; });
  const most = Math.max(...Object.values(perDay));
  const fine = most > 1;
  if (fine && most < 90) throw new Error(`pas de temps trop grossier (${most} relevés par jour) : il faut le rapport mensuel au quart d'heure`);
  const months = {}, sums = {}, recal = new Set();
  for (const r of rows) {
    const n = daysIn(r.ym); if (r.d < 1 || r.d > n) throw new Error('date impossible dans le fichier');
    const M = months[r.ym] ||= {};
    for (const { i, k, f } of cols) {
      const v = num(r.c[i]); if (v == null) continue;
      if (v < 0) { // recalage ponctuel du compteur batterie par Enphase : gardé tel quel, mais seulement s'il reste rare
        if (k !== 'C' && k !== 'S' && k !== 'D') throw new Error('valeur négative dans une colonne de compteur (production, import ou export)');
        recal.add(r);
      }
      const A = M[k] ||= Array(fine ? n * 96 : n).fill(null);
      const ix = fine ? (r.d - 1) * 96 + Math.floor(r.t / 15) : r.d - 1;
      A[ix] = (A[ix] || 0) + v * f; sums[k] = (sums[k] || 0) + v * f;
    }
  }
  if (recal.size > rows.length * .005) throw new Error(`trop de valeurs négatives (${recal.size} lignes) : relevés non fiables`);
  // contrôle : la ligne Total du fichier doit tomber juste
  let totalOk = null;
  if (total) totalOk = cols.every(({ i, k, f }) => { const t = num(total[i]); return t == null || Math.abs(t * f - sums[k]) <= Math.max(2, t * f * 1e-4); });
  if (totalOk === false) throw new Error('la somme des lignes ne correspond pas au total inscrit dans le fichier : il est incomplet ou modifié');
  return { fine, months, cols: cols.map(c => c.k), sums, totalOk, recal: recal.size };
}
const pack = M => Object.fromEntries(Object.entries(M).map(([k, A]) => [k, A.map(v => v == null ? '' : Math.round(v * 10) / 10).join(',')]));
const unpack = o => Object.fromEntries(K.filter(k => typeof o[k] === 'string').map(k => [k, o[k].split(',').map(v => v === '' ? null : +v)]));
function merge(old, neu) {
  const out = { ...old };
  for (const k in neu) out[k] = old[k] && old[k].length === neu[k].length ? neu[k].map((v, i) => v ?? old[k][i]) : neu[k];
  return out;
}

/* ---------- Facture TotalEnergies ---------- */
const frDate = s => { const [d, m, y] = s.split('/'); return `${y.length === 2 ? '20' + y : y}-${m}-${d}`; };
const RX = /(\d\d\/\d\d\/\d{2,4})\s+au\s+(\d\d\/\d\d\/\d{2,4})/;
function windows(s) { // « 23H24-7H24 » -> [[1404,444]]
  return [...String(s).matchAll(/(\d{1,2})\s*[hH:]\s*(\d{0,2})\s*(?:-|–|à|a)\s*(\d{1,2})\s*[hH:]\s*(\d{0,2})/g)]
    .map(m => [(+m[1] * 60 + +(m[2] || 0)) % 1440, (+m[3] * 60 + +(m[4] || 0)) % 1440]).filter(w => w[0] !== w[1]);
}
const winText = w => w.map(([a, b]) => `${Math.floor(a / 60)}h${pad(a % 60)}-${Math.floor(b / 60)}h${pad(b % 60)}`).join(', ');
function priceLine(l) { // « ... 3396 0,1836 623,51 € » : kWh × prix doit redonner le montant
  const m = l.match(/([\d\s\u00a0\u202f]+?)\s+(\d,\d{3,6})\s+(-?[\d\s\u00a0\u202f]+,\d\d)\s*€/);
  if (!m) return null;
  const price = num(m[2]), amount = num(m[3]), t = m[1].trim().split(/\s+/);
  for (let n = 1; n <= Math.min(2, t.length); n++) {
    const kwh = +t.slice(-n).join('');
    if (Math.abs(kwh * price - amount) <= Math.max(0.02, kwh * 0.00006)) return { kwh, price, amount };
  }
  return null;
}
function parseInvoice(lines) {
  const all = lines.join('\n'), bad = [];
  if (!/total\s*(energies|direct)/i.test(all) || !/facture/i.test(all)) throw new Error("ce n'est pas une facture TotalEnergies lisible");
  const no = (all.match(/N°\s*(\d{9,})/) || [])[1];
  const pdl = ((all.match(/Point De Livraison\s*:?\s*([\d ]{14,20})/i) || [])[1] || '').replace(/\D/g, '').slice(-5);
  const blocks = [], tax = []; let inE = false, per = null, head = null, sum = 0;
  for (const l of lines) {
    if (/Consommation d.électricité/i.test(l) && /€/.test(l)) { inE = true; head = num((l.match(/(-?[\d\s]+,\d\d)\s*€/) || [])[1]); continue; }
    if (/^\s*(Offres promo|Services, prestations|Taxes locales|Taxes et contrib|Contributions et taxes)/i.test(l)) inE = false;
    const r = l.match(RX);
    if (inE) {
      if (r) { per = [frDate(r[1]), frDate(r[2])]; }
      const hp = /Heures Pleines/i.test(l), hc = /Heures Creuses/i.test(l);
      if (hp || hc) {
        const w = hc ? windows(l) : [], clean = l.replace(RX, ' ').replace(/\d{1,2}\s*[hH]\s*\d{0,2}/g, ' ');
        const p = priceLine(clean);
        if (!p || !per) { bad.push('une ligne de consommation n\u2019a pas pu être vérifiée'); continue; }
        sum += p.amount;
        let b = blocks.find(b => b.from === per[0] && b.to === per[1] && b[hp ? 'hp' : 'hc'] == null);
        if (!b) blocks.push(b = { from: per[0], to: per[1] });
        if (hp) { b.hp = p.price; b.kp = p.kwh; } else { b.hc = p.price; b.kc = p.kwh; b.w = w; }
      }
    }
    if (/CSPE|Accise/i.test(l) && r) { const x = l.match(/(\d,\d{3,6})\s+-?[\d\s]+,\d\d\s*€/); if (x) tax.push({ from: frDate(r[1]), to: frDate(r[2]), v: num(x[1]) }); }
  }
  if (!no) bad.push('numéro de facture introuvable');
  if (!blocks.length) bad.push('pas de consommation heures pleines / heures creuses');
  if (blocks.some(b => b.hp == null || b.hc == null)) bad.push('prix HP ou HC manquant');
  if (blocks.some(b => !b.w || !b.w.length)) bad.push('plages d\u2019heures creuses introuvables');
  if (head != null && blocks.length && Math.abs(head - sum) > 0.05) bad.push('le détail ne redonne pas le total de consommation de la facture');
  const segs = [];
  for (const b of blocks) {
    const cut = tax.filter(t => t.from <= b.to && t.to >= b.from).sort((a, c) => a.from < c.from ? -1 : 1);
    let at = b.from;
    for (const t of cut) { const f = t.from > b.from ? t.from : b.from, e = t.to < b.to ? t.to : b.to; if (f !== at) bad.push('taxe (accise) absente sur une partie de la période'); segs.push({ from: f, to: e, hp: b.hp, hc: b.hc, tax: t.v, w: (b.w || []).map(x => x.join('-')).join(',') }); at = addDays(e, 1); }
    if (at !== addDays(b.to, 1)) bad.push('taxe (accise) absente sur une partie de la période');
  }
  const ttc = num((all.match(/Total TTC\s+(-?[\d\s]+,\d\d)\s*€/i) || [])[1]);
  if (!/TVA à 20\s*%/i.test(all)) bad.push('taux de TVA de 20 % non trouvé');
  const s = blocks.map(b => b.from).sort()[0] || null, e = blocks.map(b => b.to).sort().pop() || null;
  const kva = +((all.match(/Puissance souscrite\s*:\s*(\d+)\s*kVA/i) || [])[1] || 0) || null;
  return { no: no || null, pdl, kva, from: s, to: e, ttc, kp: blocks.reduce((a, b) => a + (b.kp || 0), 0), kc: blocks.reduce((a, b) => a + (b.kc || 0), 0), segs, bad: [...new Set(bad)] };
}

/* ---------- Grille tarifaire mensuelle « Offre Préférence » ---------- */
const MO = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
const isGrid = lines => /Offre Préférence\s*-\s*1(er)?\s+\S+\s+\d{4}/i.test(lines.slice(0, 12).join('\n'));
function parseGrid(lines, kva) {
  if (!kva) throw new Error('déposez d\u2019abord une facture : elle donne votre puissance souscrite');
  const all = lines.join('\n'), t = all.match(/Offre Préférence\s*-\s*1(?:er)?\s+(\S+)\s+(\d{4})/i), mi = MO.findIndex(m => plain(t[1]).startsWith(m));
  if (mi < 0) throw new Error('mois de la grille illisible');
  const r = all.match(new RegExp('(?:^|\\s)' + kva + ' kVA((?:\\s+(?:\\d+,\\d+|-)){10})', 'm'));
  if (!r) throw new Error(`ligne ${kva} kVA heures pleines / heures creuses introuvable dans la grille`);
  const v = r[1].trim().split(/\s+/).map(num), [hp, hpt, hc, hct] = [v[4], v[5], v[8], v[9]];
  if ([hp, hpt, hc, hct].some(x => !(x > 0))) throw new Error('prix illisible dans la grille');
  // contrôles : -10 % sur le tarif réglementé, et même taxe retrouvée en HP et en HC
  if (v[2] && Math.abs(hp - v[2] * .9) > 2e-4 || v[6] && Math.abs(hc - v[6] * .9) > 2e-4 || Math.abs((hpt / 1.2 - hp) - (hct / 1.2 - hc)) > 2e-4) throw new Error('prix incohérents dans la grille');
  const ym = `${t[2]}-${pad(mi + 1)}`, from = ym + '-01', to = `${ym}-${daysIn(ym)}`;
  return { ym, grille: true, kva, from, to, kp: 0, kc: 0, segs: [{ from, to, hp, hc, hpt, hct, tax: hpt / 1.2 - hp, w: '' }] };
}

/* ---------- Heures creuses saisonnières ---------- */
// hc = { debut, saisons: [{ du: 'MM-JJ', au: 'MM-JJ', w: '94-424,844-994' }] } ; w en minutes depuis minuit
// hc.suite = changements d'horaires suivants, chacun avec sa date : l'historique garde ses anciennes heures
const versions = hc => !hc ? [] : [hc, ...(hc.suite || [])].sort((a, b) => a.debut < b.debut ? -1 : 1);
const regime = (hc, iso) => { const V = versions(hc); return V.filter(v => v.debut <= iso).pop() || V[0]; };
const saison = (hc, iso) => { const d = iso.slice(5); return regime(hc, iso).saisons.find(s => s.du <= s.au ? s.du <= d && d <= s.au : d >= s.du || d <= s.au) || null; };
// à partir de la date du changement, chaque période de prix est découpée par saison ; une saisie à la main garde ses plages
// un mois sans grille publiée, entre deux grilles aux prix identiques, garde ce prix ; si les prix diffèrent, le mois reste sans prix
function combler(factures) {
  const G = factures.filter(f => f.grille && f.segs && f.segs.length).sort((a, b) => a.from < b.from ? -1 : 1), plus = [];
  for (let i = 1; i < G.length; i++) { const a = G[i - 1], b = G[i], x = a.segs[a.segs.length - 1], y = b.segs[0], de = addDays(a.to, 1), au = addDays(b.from, -1);
    if (de > au || au > addDays(de, 61) || a.kva !== b.kva || ['hp', 'hc'].some(k => Math.abs(ttc(x, k) - ttc(y, k)) > 5e-5)) continue;
    plus.push({ id: 'prolonge-' + de, grille: true, prolonge: true, kva: a.kva, from: de, to: au, kp: 0, kc: 0, segs: [{ ...x, from: de, to: au, pl: 1 }] }); }
  return plus.length ? [...factures, ...plus] : factures;
}
function horaires(factures, hc) {
  factures = combler(factures);
  if (!hc || !hc.debut || !hc.saisons) return factures;
  return factures.map(f => f.manuel ? f : { ...f, segs: f.segs.flatMap(s => {
    if (s.to < hc.debut) return [s];
    const out = []; if (s.from < hc.debut) out.push({ ...s, to: addDays(hc.debut, -1) });
    for (let a = s.from > hc.debut ? s.from : hc.debut, n = 0; a <= s.to && n < 400; n++) {
      const x = saison(hc, a), y = +a.slice(0, 4), b = x ? `${x.au < a.slice(5) ? y + 1 : y}-${x.au}` : s.to, pr = versions(hc).find(v => v.debut > a), c = pr && addDays(pr.debut, -1) < b ? addDays(pr.debut, -1) : b, e = c < s.to ? c : s.to;
      out.push({ ...s, from: a, to: e, w: x ? x.w : s.w }); a = addDays(e, 1);
    }
    return out; }) });
}

/* ---------- Calcul ---------- */
const TVA = 1.2;
const ttc = (s, k) => s[k + 't'] ?? (s[k] + s.tax) * TVA;
const segW = s => typeof s.w === 'string' ? s.w.split(',').filter(Boolean).map(x => x.split('-').map(Number)) : s.w;
function hcShare(w) { // part d'heures creuses de chacun des 96 quarts d'heure
  const min = new Uint8Array(1440);
  for (const [a, b] of w) for (let t = a; t !== b; t = (t + 1) % 1440) min[t] = 1;
  return Array.from({ length: 96 }, (_, i) => { let n = 0; for (let t = 0; t < 15; t++) n += min[i * 15 + t]; return n / 15; });
}
const lastSunday = (y, m) => { const d = new Date(Date.UTC(y, m, 0)); return d.getUTCDate() - d.getUTCDay(); };
function compute({ mesures, jours, factures, prov, hc }) {
  // une grille ne dit pas les plages d'heures creuses : on prend celles de la dernière facture qui la précède
  const real = factures.filter(f => !f.grille).flatMap(f => f.segs).sort((a, b) => a.from < b.from ? 1 : -1);
  const fill = s => s.w ? s : { ...s, w: (real.find(x => x.from <= s.from) || {}).w || '' };
  // la facture passe toujours avant la grille
  const segs = factures.flatMap(f => f.segs.map(fill).filter(s => s.w).map(s => ({ ...s, f: f.id, g: f.grille ? 1 : 0, share: hcShare(segW(s)), HP: ttc(s, 'hp'), HC: ttc(s, 'hc') }))).sort((a, b) => a.g - b.g || (a.from < b.from ? 1 : -1));
  const lastSeg = segs.slice().sort((a, b) => a.to < b.to ? 1 : -1)[0];
  const priceAt = iso => segs.find(s => s.from <= iso && iso <= s.to) || (prov && lastSeg && iso > lastSeg.to ? { ...lastSeg, prov: 1, ...(hc && iso >= hc.debut && saison(hc, iso) ? { share: hcShare(segW(saison(hc, iso))) } : {}) } : null);
  const keys = [...new Set([...Object.keys(mesures), ...Object.keys(jours)])].sort(), out = [], daily = {};
  if (keys.length) for (let k = keys[0]; k <= keys[keys.length - 1];) { out.push(k); const [y, m] = k.split('-').map(Number); k = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`; }
  const first = (() => { for (const k of keys) for (const src of [jours[k], mesures[k]]) if (src && src.P) { const i = src.P.findIndex(v => v > 0); if (i >= 0) return `${k}-${pad((src === mesures[k] ? Math.floor(i / 96) : i) + 1)}`; } return null; })();
  // premier jour où la batterie travaille vraiment
  const batDebut = (() => { for (const k of Object.keys(mesures).sort()) { const A = mesures[k].D; if (!A) continue; for (let d = 0; d < daysIn(k); d++) { let t = 0; for (let q = 0; q < 96; q++) t += A[d * 96 + q] || 0; if (t > 100) return `${k}-${pad(d + 1)}`; } } return null; })();
  const months = out.map(key => {
    const Q = mesures[key], J = jours[key], n = daysIn(key), [y, mo] = key.split('-').map(Number), r = { key, days: n, fine: !!Q, gain: null, sol: 0, bat: 0, prov: false };
    const tot = k => { const A = Q && Q[k] || J && J[k]; return A && A.some(v => v != null) ? A.reduce((a, v) => a + (v || 0), 0) / 1000 : null; };
    K.forEach(k => r[k] = tot(k));
    if (J && J.P && Q && Q.P) { const a = J.P.reduce((s, v) => s + (v || 0), 0), full = J.P.every((v, i) => v != null || `${key}-${pad(i + 1)}` < first); if (full && a) r.ecartP = tot('P') * 1000 / a - 1; }
    if (!Q) return r;
    const direct = Q.C && Q.I, flux = Q.P && Q.E && Q.S && Q.D;
    if (!direct && !flux) { r.manque = 'colonnes'; return r; }
    const full = Q.P && Q.C && Q.S && Q.D;
    let ok = 0, want = 0, priced = 0, gain = 0, sg = 0, st = 0, cost = 0, val = 0, dir = 0, avant = 0;
    const springDay = mo === 3 ? lastSunday(y, 3) : 0;
    for (let d = 1; d <= n; d++) {
      const iso = `${key}-${pad(d)}`, p = priceAt(iso), day = daily[iso] = { hp: 0, hc: 0, n: 0 };
      if (first && iso < first) continue;
      for (let q = 0; q < 96; q++) {
        const i = (d - 1) * 96 + q;
        if (d === springDay && q >= 8 && q < 12) continue; // heure qui n'existe pas
        want++;
        const g = k => Q[k] ? Q[k][i] : null;
        let net;
        if (direct && g('C') != null && g('I') != null) net = g('C') - g('I');
        else if (flux && ['P', 'E', 'S', 'D'].every(k => g(k) != null)) net = g('P') + g('D') - g('E') - g('S');
        else continue;
        ok++;
        if (g('I') != null) { const s = (p || lastSeg)?.share[q]; if (s != null && p) { day.hc += g('I') * s; day.hp += g('I') * (1 - s); day.n++; } }
        if (!p) continue;
        priced++; if (p.prov) r.prov = true; if (p.g) r.grille = true; if (p.pl) r.prolonge = true;
        const e = p.share[q] * p.HC + (1 - p.share[q]) * p.HP;
        gain += net * e;
        if (full) {
          const P = g('P') || 0, C = g('C') || 0, S = g('S') || 0, D = g('D') || 0;
          if (!batDebut || iso < batDebut) avant += net * e; else dir += Math.min(Math.max(0, P), Math.max(0, C)) * e;
          const fromGrid = p.share[q] >= .5 ? Math.max(0, S - Math.max(0, P - C)) : 0;
          sg += fromGrid; st += S; cost += fromGrid * e; val += Math.min(D, Math.max(0, C - P)) * e;
        }
      }
    }
    r.cover = want ? ok / want : 0; r.priced = ok ? priced / ok : 0; r.complet = r.cover >= 0.995;
    if (r.P != null && r.C != null && r.E != null && r.I != null) { const a = r.I + r.P + (r.D || 0), b = r.C + r.E + (r.S || 0); r.bilan = a ? (a - b) / a : 0; }
    if (priced) { r.gain = gain / 1000; r.sol = full ? (dir + avant) / 1000 : r.gain; r.bat = r.gain - r.sol; r.hc = st > 0 ? (val * sg / st - cost) / 1000 : 0; r.nuit = sg / 1000; r.batVue = !!full; }
    return r;
  });
  const invoices = factures.map(f => { // contrôle croisé compteur Linky / Enphase
    let hp = 0, hc = 0, ok = 0, nd = 0;
    for (let d = f.from; d && d <= f.to && nd < 800; d = addDays(d, 1)) { nd++; const x = daily[d]; if (x) { hp += x.hp; hc += x.hc; ok += Math.min(1, x.n / 92); } }
    return { ...f, segs: f.segs.map(fill), cover: nd ? ok / nd : 0, hpE: hp / 1000, hcE: hc / 1000 };
  });
  return { months, invoices, first, batDebut, tarif: lastSeg || null, lastTo: lastSeg ? lastSeg.to : null, total: months.reduce((a, m) => a + (m.gain || 0), 0) };
}
/* ---------- Projection ---------- */
const CAP = 5000, PAS = 960, VIE = 15, FIN = .6, USURE = .005; // IQ Battery 5P : 5 kWh, 3,84 kW ; garantie 60 % de capacité à 15 ans ; panneaux -0,5 %/an
// cout = { pan, bat } ; fiables = mois retenus dans le total ; hausse = évolution annuelle du prix
function annee({ mesures, res, fiables, hc }) {
  const t = res.tarif; if (!t || !res.batDebut) return null; hc = versions(hc).pop() || hc;
  // la projection parle de l'avenir : elle prend les heures creuses à venir, saison par saison
  const tarif = sh => sh.map(s => s * t.HC + (1 - s) * t.HP), prixDe = k => { const s = hc && saison(hc, `${k}-15`); return tarif(s ? hcShare(segW(s)) : t.share); }, ok = fiables.filter(k => mesures[k]), avec = ok.filter(k => `${k}-01` >= res.batDebut), sans = ok.filter(k => `${k}-01` < res.batDebut);
  if (avec.length < 3) return null;
  const sum = (A, c) => A.reduce((a, v) => a + (v || 0), 0) / 1000;
  let st = 0, di = 0; avec.forEach(k => { st += sum(mesures[k].S); di += sum(mesures[k].D); });
  const rdt = di / st;
  const lire = k => { const prix = prixDe(k), q = mesures[k]; let g = 0, dir = 0; q.C.forEach((c, i) => { if (c == null) return; const p = prix[i % 96]; g += (c - q.I[i]) * p; dir += Math.min(q.P[i], Math.max(0, c)) * p; }); return { g: g / 1000, dir: dir / 1000 }; };
  const simule = (k, refait) => { const prix = prixDe(k), q = mesures[k]; let soc = 0, g = 0; q.C.forEach((c, i) => { if (c == null) return; const E = refait ? Math.max(0, q.P[i] - c) : q.E[i], I = refait ? Math.max(0, c - q.P[i]) : q.I[i], e = Math.min(E, PAS, (CAP - soc) / rdt); soc += e * rdt; const x = Math.min(I, PAS, soc); soc -= x; g += x * prix[i % 96]; }); return g / 1000; };
  let vrai = 0, modele = 0; avec.forEach(k => { const r = lire(k); vrai += r.g - r.dir; modele += simule(k, true); });
  const cal = vrai / modele, mois = [];
  for (let m = 1; m <= 12; m++) {
    const a = avec.filter(k => +k.slice(5) === m).pop(), s = sans.filter(k => +k.slice(5) === m).pop();
    if (a) { const r = lire(a); mois.push({ k: a, pan: r.dir, bat: r.g - r.dir, reel: true }); }
    else if (s) mois.push({ k: s, pan: lire(s).g, bat: simule(s, false) * cal, reel: false });
    else return null;
  }
  return { mois, cal, rdt, pan: mois.reduce((a, m) => a + m.pan, 0), bat: mois.reduce((a, m) => a + m.bat, 0), simules: mois.filter(m => !m.reel).length };
}
function seuil({ an, dernier, acquis, cout, hausse, debutPan, debutBat, usure = 1 }) {
  let [y, m] = dernier.split('-').map(Number), p = acquis.pan, b = acquis.bat; const out = { tout: null, pan: null, bat: null }, t0 = y * 12 + m;
  const age = s => { const [a, c] = s.split('-').map(Number); return (y * 12 + m - a * 12 - c) / 12; };
  for (let i = 0; i < 720; i++) {
    const k = `${y}-${pad(m)}`;
    if (!out.pan && p >= cout.pan) out.pan = k; if (!out.bat && b >= cout.bat) out.bat = k; if (!out.tout && p + b >= cout.pan + cout.bat) out.tout = k;
    if (out.pan && out.bat && out.tout) break;
    m++; if (m > 12) { m = 1; y++; }
    const f = (1 + hausse) ** ((y * 12 + m - t0) / 12), r = an.mois[m - 1];
    p += r.pan * f * Math.max(0, 1 - usure * USURE * age(debutPan)); b += r.bat * f * Math.max(0, 1 - usure * (1 - FIN) / VIE * age(debutBat));
  }
  return out;
}
const api = { annee, seuil, saison, versions, regime, horaires,  K, parseEnphase, parseInvoice, isGrid, parseGrid, ttc, pack, unpack, merge, compute, windows, winText, segW, addDays, daysIn, num, TVA };
if (typeof module !== 'undefined') module.exports = api; else root.Moteur = api;
})(typeof window !== 'undefined' ? window : globalThis);
