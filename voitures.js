// Voitures : lecture de l'export de la borne (Hager Witty) et coût de chaque recharge.
// L'export ne donne pas l'heure : elle est retrouvée dans la consommation Enphase au quart d'heure.
(function (root) {
const MO = ['janv', 'fevr', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
const plain = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const jourN = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const isoN = n => new Date(n * 864e5).toISOString().slice(0, 10);

/* lignes : tableau de tableaux (une feuille ou plusieurs à la suite). Rend { 'AAAA-MM': [{ d, e, h, v }] } */
function lire(lignes) {
  const mois = {}; let col = null, autres = new Set(), sans = 0;
  for (const l of lignes) {
    const t = l.map(plain), i = t.findIndex(x => /^energie/.test(x));
    if (i >= 0) { col = { e: i, b: t.findIndex(x => /nom du badge/.test(x)), d: t.findIndex(x => x === 'date'), h: t.findIndex(x => /^duree/.test(x)) }; continue; }
    if (!col || !t.some(Boolean)) continue;
    if (col.d < 0 || col.h < 0) throw new Error('colonnes Date ou Durée introuvables dans cet export');
    const m = t[col.d].match(/^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/), k = m ? MO.findIndex(x => m[2].startsWith(x)) : -1, e = parseFloat(String(l[col.e]).replace(',', '.'));
    if (k < 0 || !(e >= 0)) throw new Error(`ligne illisible dans l’export de la borne (${l[col.d]})`);
    const ym = `${m[3]}-${String(k + 1).padStart(2, '0')}`, L = mois[ym] ||= [];
    if (e < .05) continue; // branchement sans charge
    let h = 0; for (const [, n, u] of t[col.h].matchAll(/(\d+)\s*(h|min|s)/g)) h += n * { h: 1, min: 1 / 60, s: 1 / 3600 }[u];
    const b = col.b < 0 ? '' : t[col.b]; if (!b || b === 'n/a') sans++; else if (!/c3|vlb|308/.test(b)) autres.add(l[col.b].trim());
    L.push({ d: `${ym}-${m[1].padStart(2, '0')}`, e, h: Math.round(h * 1000) / 1000, v: /c3/.test(b) ? 'c3' : !b || b === 'n/a' || /vlb|308/.test(b) ? 'e308' : 'b-' + b.replace(/[^a-z0-9]+/g, '-').slice(0, 40), ...(b && b !== 'n/a' && !/c3|vlb|308/.test(b) ? { n: String(l[col.b]).trim().slice(0, 40) } : {}) });
  }
  if (!Object.keys(mois).length) throw new Error('ce n’est pas un export des sessions de la borne');
  return { mois, autres: [...autres], sans };
}

const rho = x => x < 0 ? Math.min(-x / .05, 12) : Math.min(x / .1, 5);
const quart = A => { const s = A.filter(v => v === v).sort((a, b) => a - b); if (!s.length) return NaN; const p = (s.length - 1) * .25, i = Math.floor(p); return s[i] + (p - i) * ((s[i + 1] ?? s[i]) - s[i]); };

/* sessions : liste ; mesures : { ym: { C, I } } en Wh ; factures ; M : Moteur */
function calcule({ sessions, mesures, factures, M }) {
  const yms = Object.keys(mesures).filter(k => mesures[k].C && mesures[k].I).sort(), T0 = yms.length ? jourN(yms[0] + '-01') : 0, N = yms.length ? (jourN(yms[yms.length - 1] + '-01') + M.daysIn(yms[yms.length - 1]) - T0) * 96 : 0;
  const C = new Float64Array(N).fill(NaN), I = new Float64Array(N);
  for (const k of yms) { const o = (jourN(k + '-01') - T0) * 96; mesures[k].C.forEach((v, i) => { if (v != null) C[o + i] = v / 1000; }); mesures[k].I.forEach((v, i) => { I[o + i] = (v || 0) / 1000; }); }
  const res = C.slice();
  // prix : la facture passe avant la grille ; une grille reprend les heures creuses de la dernière facture
  const reels = factures.filter(f => !f.grille).flatMap(f => f.segs).sort((a, b) => a.from < b.from ? 1 : -1);
  const segs = factures.flatMap(f => f.segs.map(s => { const w = M.segW(s.w ? s : reels.find(x => x.from <= s.from) || { w: '' }); if (!w || !w.length) return null;
    const mn = new Uint8Array(1440); for (const [a, b] of w) for (let t = a; t !== b; t = (t + 1) % 1440) mn[t] = 1;
    return { from: s.from, to: s.to, g: f.grille ? 1 : 0, HP: M.ttc(s, 'hp'), HC: M.ttc(s, 'hc'), part: Array.from({ length: 96 }, (_, i) => { let n = 0; for (let t = 0; t < 15; t++) n += mn[i * 15 + t]; return n / 15; }) }; }).filter(Boolean)).sort((a, b) => a.g - b.g);
  const memo = {}, prix = iso => memo[iso] ??= segs.find(s => s.from <= iso && iso <= s.to) || 0;
  const L = sessions.map(s => ({ ...s })).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
  for (const s of L.slice().sort((a, b) => b.e - a.e)) { // les grosses recharges d'abord, puis les petites dans ce qui reste
    const i0 = (jourN(s.d) - T0) * 96, lo = Math.max(0, i0 - 48), hi = Math.min(N, i0 + 144); let vu = 0;
    for (let i = lo; i < hi; i++) if (C[i] === C[i]) vu++;
    if (vu < 192 * .9) continue;
    const b = quart(Array.from(res.subarray(Math.max(0, i0 - 96), i0 + 192))), fin = Math.min(N, hi + 96), seg = [], r0 = [];
    for (let i = lo; i < fin; i++) { const v = res[i] - b; seg.push(v === v ? v : 0); r0.push(rho(seg[seg.length - 1])); }
    const hm = s.h < 1000 ? s.h : 24, a = Math.max(1, Math.ceil(s.e / 7.5 * 4)), z = Math.max(a, Math.min(Math.ceil(hm * 4) + 1, 80)); let best = null;
    for (let n = a; n <= z; n++) {
      const p = s.e / n; if (p * 4 < 1 && n < z - 1) continue;
      const g = [0]; for (let i = 0; i < seg.length; i++) g.push(g[i] + rho(seg[i] - p) - r0[i]);
      for (let st = 0; st <= Math.min(seg.length - n, hi - lo - 1); st++) { const v = g[st + n] - g[st]; if (!best || v < best.v) best = { v, i: lo + st, n, p }; }
    }
    if (!best) continue; s.f = best;
    for (let i = best.i; i < best.i + best.n; i++) res[i] = Math.max(res[i] - best.p, 0);
  }
  const mois = {};
  for (const s of L) {
    const m = (mois[s.d.slice(0, 7)] ||= {})[s.v] ||= { kwh: 0, hc: 0, hp: 0, sol: 0, bas: 0, haut: 0, n: 0, borne: 0, sp: 0 }; m.kwh += s.e; m.n++;
    if (!s.f) { const p = prix(s.d); if (!p) m.sp += s.e; else { m.bas += s.e * p.HC; m.haut += s.e * p.HP; } m.borne += s.e; continue; }
    const { i, n, p } = s.f, o = (jourN(s.d) - T0) * 96, b = quart(Array.from(C.subarray(Math.max(0, i - 96), i + 192))), a = Math.max(0, i - 3), z = Math.min(N, i + n + 4), w = []; let tot = 0;
    for (let k = a; k < z; k++) { let v = C[k] - b; v = Math.min(Math.max(v === v ? v : 0, 0), p * 1.2); if ((k < i || k >= i + n) && v < p / 2) v = 0; w.push(v); tot += v; }
    w.forEach((v, j) => { const k = a + j, x = tot ? v * s.e / tot : 0, P = prix(isoN(T0 + Math.floor(k / 96))), r = Math.min(x, I[k]);
      if (!P) { m.sp += x; return; }
      const h = P.part[k % 96], c = r * (h * P.HC + (1 - h) * P.HP); m.hc += r * h; m.hp += r * (1 - h); m.sol += x - r; m.bas += c; m.haut += c; });
  }
  return mois;
}
const api = { lire, calcule };
if (typeof module !== 'undefined') module.exports = api; else root.Voitures = api;
})(typeof window !== 'undefined' ? window : globalThis);
