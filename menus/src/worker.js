// Petit serveur de l'appli : lit les recettes et garde les menus de la famille.
import { extrait, metas } from './recette.js';
import { lirePhoto } from './photo.js';
const rep = (v, s = 200) => new Response(JSON.stringify(v), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const SOCIAL = /(^|\.)(facebook\.com|fb\.watch|fb\.me|instagram\.com|tiktok\.com|pinterest\.[a-z.]+|pin\.it)$/i;
const empreinte = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('menus:' + s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const code = () => { const A = 'abcdefghjkmnpqrstuvwxyz23456789'; return [...crypto.getRandomValues(new Uint8Array(16))].map(b => A[b % A.length]).join(''); };
let pret; const base = env => pret ||= env.DB.batch([env.DB.prepare('CREATE TABLE IF NOT EXISTS cfg (k TEXT PRIMARY KEY, v TEXT)'), env.DB.prepare('CREATE TABLE IF NOT EXISTS docs (p TEXT PRIMARY KEY, v TEXT, n INTEGER NOT NULL)'), env.DB.prepare('CREATE INDEX IF NOT EXISTS docs_n ON docs (n)')]).catch(e => { pret = null; throw e; });
const famille = async env => (await env.DB.prepare("SELECT v FROM cfg WHERE k = 'code'").first())?.v;

function adresse(s) { try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.port && !u.username && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname) ? u : null; } catch { return null; } }
async function page(u) { const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; PlanificateurMenus/1.0; usage familial)', accept: 'text/html,application/xhtml+xml', 'accept-language': 'fr-FR,fr;q=0.9' } });
  if (!r.ok) { await r.body?.cancel(); return { erreur: r.status === 404 || r.status === 410 ? 'introuvable' : 'refus' }; } if (!/html|xml/i.test(r.headers.get('content-type') || 'html')) { await r.body?.cancel(); return { erreur: 'aucune' }; }
  const P = []; let n = 0; for await (const c of r.body) { P.push(c); if ((n += c.length) > 4e6) break; } const o = new Uint8Array(n); n = 0; for (const c of P) { o.set(c, n); n += c.length; }
  const cs = (r.headers.get('content-type') || '').match(/charset=["']?([\w-]+)/i)?.[1] || new TextDecoder('latin1').decode(o.slice(0, 2048)).match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] || 'utf-8'; let html; try { html = new TextDecoder(cs).decode(o); } catch { html = new TextDecoder().decode(o); } return { html, url: r.url || String(u) }; }
export async function recette(s, saut = 0) { const u = adresse(s); if (!u) return { erreur: 'adresse' }; let p; try { p = await page(u); } catch (e) { return { erreur: e?.name === 'TimeoutError' ? 'delai' : 'refus' }; } if (p.erreur) return { erreur: SOCIAL.test(u.hostname) ? 'social' : p.erreur };
  const r = extrait(p.html), site = (adresse(p.url) || u).hostname.replace(/^www\./, ''); if (r) return { ...r, url: p.url, site };
  if (SOCIAL.test(u.hostname) || SOCIAL.test(site)) { const m = metas(p.html), l = (m.texte.match(/https?:\/\/[^\s<>"]+/g) || []).map(adresse).find(x => x && !SOCIAL.test(x.hostname)); // la publication renvoie souvent vers la vraie recette
    if (l && !saut) { const x = await recette(l.href, 1); if (x.ing) return x; } return { erreur: 'social', texte: m.texte, nom: /^(facebook|instagram|tiktok|log in|connexion|se connecter)/i.test(m.titre) ? '' : m.titre, img: m.img, url: u.href, site }; }
  return { erreur: 'aucune', nom: metas(p.html).titre }; }

async function photo(s) { const u = adresse(s); if (!u) return rep({ erreur: 'adresse' }, 400); try { const r = await fetch(u, { signal: AbortSignal.timeout(8000), headers: { accept: 'image/jpeg,image/png,image/webp' } }), t = (r.headers.get('content-type') || '').split(';')[0].trim(); // pour le PDF seulement
    if (!r.ok || !/^image\/(jpeg|png|webp|gif|avif)$/.test(t) || +(r.headers.get('content-length') || 0) > 8e6) { await r.body?.cancel(); return rep({ erreur: 'photo' }, 404); } return new Response(r.body, { headers: { 'content-type': t, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400' } }); } catch { return rep({ erreur: 'photo' }, 504); } }

async function synchro(env, q) { // chaque document porte un numéro ; on n'écrase jamais une version que le téléphone n'a pas vue
  const D = (Array.isArray(q.docs) ? q.docs : []).slice(0, 100).filter(d => typeof d?.p === 'string' && /^(recettes|semaines|reglages)\/[\w-]{1,80}$/.test(d.p)).map(d => ({ p: d.p, v: d.v == null ? null : JSON.stringify(d.v), b: +d.b || 0 })).filter(d => !d.v || d.v.length < 200000), faits = [];
  if (D.length) { const R = await env.DB.batch(D.map(d => env.DB.prepare('INSERT INTO docs (p, v, n) SELECT ?1, ?2, (SELECT COALESCE(MAX(n), 0) + 1 FROM docs) WHERE ?3 = COALESCE((SELECT n FROM docs WHERE p = ?1), 0) ON CONFLICT (p) DO UPDATE SET v = excluded.v, n = excluded.n').bind(d.p, d.v, d.b))); R.forEach((r, i) => { if (r.meta.changes) faits.push(D[i].p); }); }
  const { results } = await env.DB.prepare('SELECT p, v, n FROM docs WHERE n > ? ORDER BY n').bind(+q.depuis || 0).all(); return { faits, docs: results.map(r => ({ p: r.p, v: r.v == null ? null : JSON.parse(r.v), n: r.n })) }; }

// Freine les essais répétés avec un mauvais code.
const essais = new Map(), trop = ip => { const e = essais.get(ip); return e && e.n >= 20 && Date.now() - e.t < 600000; }, rate = ip => { const e = essais.get(ip); if (!e || Date.now() - e.t > 600000) { if (essais.size > 5000) essais.clear(); essais.set(ip, { n: 1, t: Date.now() }); } else e.n++; };
export default { async fetch(req, env) { const u = new URL(req.url); if (!u.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
  try { if (req.method !== 'POST' || !/json/.test(req.headers.get('content-type') || '')) return rep({ erreur: 'requete' }, 405); if (+(req.headers.get('content-length') || 0) > 3e6) return rep({ erreur: 'taille' }, 413); const ip = req.headers.get('cf-connecting-ip') || ''; if (trop(ip)) return rep({ erreur: 'attente' }, 429); if (!['/api/etat', '/api/creer', '/api/recette', '/api/synchro', '/api/renouveler', '/api/photo', '/api/lecture'].includes(u.pathname)) return rep({ erreur: 'inconnu' }, 404); await base(env); const q = await req.json().catch(() => ({}));
    if (u.pathname === '/api/etat') return rep({ cree: !!await famille(env) });
    if (u.pathname === '/api/creer') { const c = code(), r = await env.DB.prepare("INSERT OR IGNORE INTO cfg (k, v) VALUES ('code', ?)").bind(await empreinte(c)).run(); return r.meta.changes ? rep({ code: c }) : rep({ erreur: 'deja' }, 409); }
    const f = await famille(env); if (!f || f !== await empreinte(req.headers.get('x-code') || '')) { rate(ip); return rep({ erreur: 'code' }, 401); }
    if (u.pathname === '/api/renouveler') { const c = code(); await env.DB.prepare("UPDATE cfg SET v = ? WHERE k = 'code'").bind(await empreinte(c)).run(); return rep({ code: c }); }
    if (u.pathname === '/api/lecture') return rep(await lirePhoto(env, q.image));
    if (u.pathname === '/api/photo') return photo(String(q.url || '').slice(0, 2000));
    if (u.pathname === '/api/recette') return rep(await recette(String(q.url || '').slice(0, 2000))); if (u.pathname === '/api/synchro') return rep({ ...await synchro(env, q), ...(env.RAPPEL ? { rappel: String(env.RAPPEL) } : {}) }); return rep({ erreur: 'inconnu' }, 404);
  } catch (e) { console.error(e); return rep({ erreur: 'serveur' }, 500); } } };
