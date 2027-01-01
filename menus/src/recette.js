// Lit une page de recette. Les sites de cuisine y glissent une fiche normalisée (schema.org/Recipe) :
// nom, ingrédients et nombre de personnes. C'est elle qu'on lit, pas la mise en page.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', icirc: 'î', ucirc: 'û', ugrave: 'ù', oelig: 'œ', OElig: 'Œ', Eacute: 'É', rsquo: '’', lsquo: '‘', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', hellip: '…', ndash: '–', mdash: '—' };
export const clair = s => { let t = String(s ?? ''); for (let i = 0; i < 2; i++) t = t.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => { if (e[0] !== '#') return ENT[e] ?? m; const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }); return t.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/[^\S\n]+/g, ' ').trim(); };
const liste = v => v == null ? [] : Array.isArray(v) ? v : [v];
const attr = (tag, n) => { const m = tag.match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? m[1] ?? m[2] ?? m[3] : ''; };
function json(t) { t = t.replace(/^\s*(?:<!--|\/\*\s*<!\[CDATA\[\s*\*\/)|(?:-->|\/\*\s*\]\]>\s*\*\/)\s*$/g, '').trim().replace(/;$/, ''); for (const f of [x => x, x => x.replace(/[\u0000-\u001f]+/g, ' '), x => x.replace(/[\u0000-\u001f]+/g, ' ').replace(/,\s*([}\]])/g, '$1')]) try { return JSON.parse(f(t)); } catch {} return null; }
function cherche(v, prof = 0) { if (!v || typeof v !== 'object' || prof > 6) return null; if (Array.isArray(v)) { for (const x of v) { const r = cherche(x, prof + 1); if (r) return r; } return null; }
  if (liste(v['@type']).some(t => /(^|\/)Recipe$/i.test(t)) && (v.recipeIngredient || v.ingredients)) return v; for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) { const r = cherche(v[k], prof + 1); if (r) return r; } return null; }
// « 4 personnes », ["4","portions"], « 4 à 6 parts » → 4. « 6 quiches », « 20 cookies » → inconnu, avec le texte d'origine.
export function portions(y) { const t = liste(y).map(x => clair(typeof x === 'object' ? x?.value ?? '' : x)).filter(Boolean), s = [...new Set(t)].join(' ').replace(/\s+/g, ' ').slice(0, 60), m = s.match(/\d+/), n = m ? +m[0] : 0, mot = s.replace(/[\d\s.,/à-]+/g, ' ').trim();
  const gens = !mot || /pers|portion|part|convive|assiette|serving|people|adulte/i.test(mot); return n > 0 && n <= 50 && gens ? { pers: n, rendement: s } : { pers: 0, rendement: s }; }
const image = v => { for (const x of liste(v)) { const u = typeof x === 'string' ? x : x?.url || x?.contentUrl; if (/^https:\/\//.test(liste(u)[0] || '')) return liste(u)[0].slice(0, 600); } return ''; };
export function extrait(html) {
  for (const m of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { const r = cherche(json(m[1])); if (!r) continue;
    let L = liste(r.recipeIngredient ?? r.ingredients).map(x => typeof x === 'object' ? [x?.amount ?? x?.value, x?.unitText, x?.name].filter(Boolean).join(' ') : x); if (L.length === 1) L = clair(L[0]).split(/\n|;/); L = L.map(clair).map(x => x.replace(/\s+/g, ' ')).filter(Boolean).slice(0, 80);
    if (L.length) return { nom: clair(liste(r.name)[0]).slice(0, 120), ing: L, img: image(r.image), ...portions(r.recipeYield ?? r.yield) }; }
  const L = [...html.matchAll(/<([a-z0-9]+)\b[^>]*itemprop\s*=\s*["']?(?:recipeIngredient|ingredients)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => clair(m[2]).replace(/\s+/g, ' ')).filter(Boolean).slice(0, 80); // ancien balisage
  if (L.length) { const y = html.match(/<([a-z0-9]+)\b[^>]*itemprop\s*=\s*["']?recipeYield\b[^>]*>([\s\S]*?)<\/\1>/i); return { nom: metas(html).titre, ing: L, img: metas(html).img, ...portions(y && (attr(y[0].split('>')[0], 'content') || y[2])) }; }
  return null;
}
export function metas(html) { const M = {}; for (const m of html.slice(0, 600000).matchAll(/<meta\b[^>]*>/gi)) { const k = (attr(m[0], 'property') || attr(m[0], 'name')).toLowerCase(); if (k && !(k in M)) M[k] = clair(attr(m[0], 'content')); }
  return { titre: (M['og:title'] || clair(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || '').slice(0, 120), texte: [M['og:description'], M.description, M['twitter:description']].filter(Boolean).sort((a, b) => b.length - a.length)[0]?.slice(0, 6000) || '', img: /^https:\/\//.test(M['og:image'] || '') ? M['og:image'].slice(0, 600) : '' }; }
