(() => {
'use strict';

/* ───────── Outils ───────── */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Math.floor(Date.now() / 1000);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fdate = (s, o = { day: 'numeric', month: 'long', year: 'numeric' }) => s ? parse(s).toLocaleDateString('fr-FR', o) : '';
const plur = (n, w, p = w + 's') => `${n.toLocaleString('fr-FR')} ${n > 1 ? p : w}`;
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const DAY = 86400;
const ago = t => {
  const d = Math.floor((now() - t) / DAY);
  if (d < 1) return "aujourd'hui";
  if (d < 2) return 'hier';
  if (d < 31) return `il y a ${d} jours`;
  if (d < 365) return `il y a ${Math.max(1, Math.round(d / 30.4))} mois`;
  return `il y a ${plur(Math.floor(d / 365), 'an')}`;
};
const ls = {
  get(k) { try { return localStorage.getItem('reprise.' + k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem('reprise.' + k, v) : localStorage.removeItem('reprise.' + k); } catch {} }
};
const P = {
  accueil: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  jour: '<rect x="8" y="4" width="11" height="15" rx="2.5"/><path d="m8 7-3 1 3.500 12 8-1"/>',
  explorer: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  moi: '<circle cx="12" cy="8" r="4"/><path d="M4.500 20c1-4 4-6 7.500-6s6.500 2 7.500 6"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  sort: '<path d="M7 5v14M4 16l3 3 3-3M17 19V5M14 8l3-3 3 3"/>',
  check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  mark: '<path d="M7 4h10v16l-5-4-5 4z"/>',
  flag: '<path d="M6 21V4h12l-2.500 4L18 12H6"/>',
  dots: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.500"/>',
  undo: '<path d="M9 5 4 10l5 5M4 10h9a6 6 0 0 1 0 12"  transform="translate(0 -2)"/>',
  play: '<path d="M7 5v14l11-7z"/>',
  back: '<path d="m14.500 5-7 7 7 7"/>',
  next: '<path d="m9.500 5 7 7-7 7"/>',
  heart: '<path d="M12 20S4 15 4 9.300A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.300C20 15 12 20 12 20z"/>'
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;

/* ───────── Stockage local (IndexedDB) ───────── */
let DEMO = !!window.REPRISE_DEMO;
const mem = { kv: new Map(), cache: new Map() };
let dbp;
const idb = () => dbp ||= new Promise((ok, ko) => {
  const r = indexedDB.open('reprise', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('cache'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
async function dbDo(store, mode, fn) {
  const db = await idb();
  return new Promise((ok, ko) => {
    const tx = db.transaction(store, mode), rq = fn(tx.objectStore(store));
    tx.oncomplete = () => ok(rq?.result); tx.onerror = tx.onabort = () => ko(tx.error);
  });
}
const dbGet = (s, k) => DEMO ? mem[s].get(k) : dbDo(s, 'readonly', o => o.get(k)).catch(() => mem[s].get(k));
const dbSet = async (s, k, v) => {
  if (DEMO) return void mem[s].set(k, v);
  try { await dbDo(s, 'readwrite', o => o.put(v, k)); }
  catch (e) { mem[s].set(k, v); if (s === 'kv') toast("Impossible d'enregistrer sur cet appareil : fais un export."); }
};
// Les données TMDB ne sont gardées que 90 jours.
const purge = () => dbDo('cache', 'readwrite', o => {
  o.openCursor().onsuccess = e => { const c = e.target.result; if (!c) return; if (c.value.at < now() - 90 * DAY) c.delete(); c.continue(); };
}).catch(() => {});

/* ───────── TMDB ───────── */
const IMG = 'https://image.tmdb.org/t/p/';
const img = (p, size) => !p ? '' : p.startsWith('demo:') ? window.DemoTMDB.art(p, size) : IMG + size + p;
let slots = 6; const waiting = [], flying = new Map();
const take = () => slots > 0 ? (slots--, Promise.resolve()) : new Promise(r => waiting.push(r));
const give = () => { const n = waiting.shift(); n ? n() : slots++; };
class ApiError extends Error { constructor(m, code) { super(m); this.code = code; } }

async function tmdb(path, params = {}, ttl = 3600) {
  const q = new URLSearchParams({ language: 'fr-FR', ...params });
  const key = path + '?' + q;
  if (flying.has(key)) return flying.get(key);
  const job = (async () => {
    const old = await dbGet('cache', key);
    if (old && old.at > now() - ttl) return old.data;
    try {
      const data = DEMO ? await window.DemoTMDB.get(path, Object.fromEntries(q)) : await call(path, q);
      dbSet('cache', key, { at: now(), data });
      return data;
    } catch (e) { if (old && e.code !== 401) return old.data; throw e; }
  })().finally(() => flying.delete(key));
  flying.set(key, job);
  return job;
}
async function call(path, q, key = ls.get('tmdb'), tries = 3) {
  const h = { accept: 'application/json' }, u = new URLSearchParams(q);
  if (key.length > 60) h.authorization = 'Bearer ' + key; else u.set('api_key', key);
  await take();
  let r;
  try { r = await fetch('https://api.themoviedb.org/3' + path + '?' + u, { headers: h }); }
  catch { throw new ApiError('Pas de connexion à TMDB. Vérifie ton réseau et réessaie.', 0); }
  finally { give(); }
  if (r.status === 429 && tries) { await new Promise(s => setTimeout(s, 1000 * (+r.headers.get('retry-after') || 2))); return call(path, q, key, tries - 1); }
  if (r.status === 401) throw new ApiError('TMDB refuse ta clé. Vérifie-la dans les réglages.', 401);
  if (r.status === 404) throw new ApiError("TMDB n'a pas cette fiche.", 404);
  if (!r.ok) throw new ApiError('TMDB ne répond pas correctement. Réessaie dans un moment.', r.status);
  return r.json();
}
const APPEND = { tv: 'aggregate_credits,watch/providers,videos,recommendations,images', movie: 'credits,watch/providers,videos,recommendations,release_dates,images' };
const details = (t, id, ttl = 12 * 3600) => tmdb(`/${t}/${id}`, { append_to_response: APPEND[t], include_video_language: 'fr,en', include_image_language: 'null' }, ttl);
const season = (id, n, ttl = 12 * 3600) => tmdb(`/tv/${id}/season/${n}`, {}, ttl);

const GENRES = [['Action et aventure', 10759, 28], ['Animation', 16, 16], ['Comédie', 35, 35], ['Crime', 80, 80], ['Documentaire', 99, 99], ['Drame', 18, 18], ['Familial', 10751, 10751], ['Fantastique', 10765, 14], ['Guerre', 10768, 10752], ['Histoire', 0, 36], ['Horreur', 0, 27], ['Musique', 0, 10402], ['Mystère', 9648, 9648], ['Romance', 0, 10749], ['Science-fiction', 10765, 878], ['Téléréalité', 10764, 0], ['Thriller', 0, 53], ['Western', 37, 37]];
const GNAME = { 28: 'Action', 12: 'Aventure', 16: 'Animation', 35: 'Comédie', 80: 'Crime', 99: 'Documentaire', 18: 'Drame', 10751: 'Familial', 14: 'Fantastique', 36: 'Histoire', 27: 'Horreur', 10402: 'Musique', 9648: 'Mystère', 10749: 'Romance', 878: 'Science-fiction', 10770: 'Téléfilm', 53: 'Thriller', 10752: 'Guerre', 37: 'Western', 10759: 'Action et aventure', 10762: 'Jeunesse', 10763: 'Actualités', 10764: 'Téléréalité', 10765: 'SF et fantastique', 10766: 'Feuilleton', 10767: 'Talk-show', 10768: 'Guerre et politique' };
const COUNTRIES = ['US', 'FR', 'GB', 'KR', 'JP', 'ES', 'IT', 'DE', 'MA', 'DZ', 'TN', 'EG', 'TR', 'IN', 'CN', 'BR', 'MX', 'CA', 'BE', 'SE', 'DK', 'NO', 'AU', 'NG'];
const cname = (() => { let f; try { f = new Intl.DisplayNames('fr', { type: 'region' }); } catch {} return c => { try { return f.of(c); } catch { return c; } }; })();

/* ───────── Bibliothèque ─────────
   items["tv:123"] = { t, id, st, fav, rate, note, lists, added, seen, u, cut, eps:{ "3.8":[date vue, modifié le] }, meta }
   Date vue : 0 = pas vu, 1 = vu à une date inconnue, sinon secondes. */
/* skips["tv:123"] = [date du « pas vu », modifié le]. daily = la sélection du jour. */
let lib = { v: 1, items: {}, lists: {}, skips: {}, daily: null, profile: null };
const live = () => Object.values(lib.items).filter(x => !x.del);
const K = (t, id) => t + ':' + id;
const get = (t, id) => { const x = lib.items[K(t, id)]; return x && !x.del ? x : null; };

function metaOf(t, d) {
  const m = { title: d.name || d.title || '', orig: d.original_name || d.original_title || '', poster: d.poster_path || '', date: d.first_air_date || d.release_date || '', v: d.vote_average || 0, g: (d.genres || []).map(g => g.id), c: d.origin_country?.length ? d.origin_country : (d.production_countries || []).map(c => c.iso_3166_1), at: now() };
  if (t === 'movie') {
    m.rt = d.runtime || 0;
    const loc = d.release_dates?.results?.find(r => r.iso_3166_1 === region())?.release_dates?.filter(r => r.type === 3 || r.type === 4).map(r => r.release_date.slice(0, 10)).sort()[0];
    m.out = loc || d.release_date || '';
    return m;
  }
  const ep = e => e ? [e.season_number, e.episode_number, e.air_date || ''] : null;
  m.ended = ['Ended', 'Canceled'].includes(d.status);
  m.last = ep(d.last_episode_to_air); m.next = ep(d.next_episode_to_air);
  m.rt = d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || (m.g.includes(16) ? 24 : 45);
  m.s = (d.seasons || []).filter(s => s.season_number > 0).map(s => [s.season_number, s.episode_count]).sort((a, b) => a[0] - b[0]);
  // Certaines séries (longs animés) numérotent les épisodes en continu d'une saison à l'autre.
  const l = m.last, cnt = l && m.s.find(s => s[0] === l[0]);
  m.abs = !!(cnt && l[1] > cnt[1] && l[0] > 1);
  return m;
}
function seasonsOf(m) {
  const t = today();
  let lim = m.last; if (m.next && m.next[2] && m.next[2] <= t) lim = m.next;
  let before = 0;
  return (m.s || []).map(([n, count]) => {
    const first = m.abs ? before + 1 : 1; before += count;
    const top = Math.max(count, lim && lim[0] === n ? lim[1] - first + 1 : 0);
    const aired = !lim ? 0 : n < lim[0] ? count : n === lim[0] ? Math.max(0, lim[1] - first + 1) : 0;
    return { n, first, count: top, aired };
  });
}
const isSeen = (x, s, e) => !!(x?.eps?.[s + '.' + e]?.[0]);
function progress(x) {
  const ss = seasonsOf(x.meta); let seen = 0, aired = 0, lastS = null, next = null, hole = null, act = 0;
  for (const s of ss) for (let e = s.first; e < s.first + s.aired; e++) {
    aired++;
    if (isSeen(x, s.n, e)) { seen++; lastS = [s.n, e]; next = null; }
    else { next ||= [s.n, e]; hole ||= [s.n, e]; }
  }
  for (const k in x.eps) if (x.eps[k][0]) act = Math.max(act, x.eps[k][0] > 1 ? x.eps[k][0] : x.eps[k][1]);
  return { ss, seen, aired, left: aired - seen, last: lastS, next: next || hole, act: act || x.added };
}
const LABEL = { plan: 'À voir', watch: 'En cours', uptodate: 'À jour', pause: 'En pause', done: 'Vu', drop: 'Abandonnée' };
function state(x, p) {
  if (x.t === 'movie') return x.seen ? 'done' : 'plan';
  if (x.st === 'drop') return 'drop';
  p ||= progress(x);
  if (p.seen && !p.left) return x.meta.ended ? 'done' : 'uptodate';
  return x.st;
}

let saveT, syncT;
function touch(x) { x.u = Math.max(now(), (x.u || 0) + 1); }
function changed() {
  clearTimeout(saveT); saveT = setTimeout(save, 150);
  clearTimeout(syncT); if (canSync()) syncT = setTimeout(sync, 5000);
}
const save = () => { clearTimeout(saveT); return dbSet('kv', 'lib', JSON.parse(JSON.stringify(lib))); };

async function ensure(t, id, st = 'plan') {
  const k = K(t, id), old = lib.items[k];
  if (old && !old.del) return old;
  const d = await details(t, id);
  if (lib.items[k] && !lib.items[k].del) return lib.items[k];
  const x = { t, id: +id, st, fav: false, rate: 0, note: '', lists: [], added: now(), seen: 0, eps: {}, cut: old?.cut || 0, u: old?.u || 0, meta: metaOf(t, d) };
  touch(x); lib.items[k] = x; changed();
  return x;
}
function setEps(x, list, val) {
  const u = now();
  for (const [s, e] of list) { const k = s + '.' + e; x.eps[k] = [val, Math.max(u, (x.eps[k]?.[1] || 0) + 1, (x.cut || 0) + 1)]; }
  if (val && x.st !== 'watch' && list.length) { x.st = 'watch'; touch(x); }
  changed();
}
const airedList = (x, upto) => {
  const out = [];
  for (const s of seasonsOf(x.meta)) for (let e = s.first; e < s.first + s.aired; e++) {
    if (upto && (s.n > upto[0] || (s.n === upto[0] && e > upto[1]))) return out;
    if (!isSeen(x, s.n, e)) out.push([s.n, e]);
  }
  return out;
};
function remove(x) { const t = now(); x.del = true; x.eps = {}; x.cut = t; x.note = ''; x.rate = 0; x.seen = 0; x.fav = false; x.mood = []; x.char = ''; touch(x); changed(); }

/* Rafraîchir les fiches suivies */
async function refresh() {
  const old = live().filter(x => (x.meta.at || 0) < now() - (x.t === 'movie' ? (x.seen ? 90 : 3) : x.meta.ended ? 30 : .5) * DAY);
  if (!old.length) return;
  await Promise.all(old.map(async x => { try { x.meta = metaOf(x.t, await details(x.t, x.id, 6 * 3600)); } catch {} }));
  await save(); soft();
}

/* ───────── Fusion et synchro (dépôt GitHub privé) ───────── */
function merge(a, b) {
  const out = { v: 1, items: {}, lists: {}, skips: {}, daily: null, profile: null };
  for (const k of new Set([...Object.keys(a.items), ...Object.keys(b.items)])) {
    const x = a.items[k], y = b.items[k];
    if (!x || !y) { out.items[k] = x || y; continue; }
    const z = { ...((y.u || 0) > (x.u || 0) ? y : x) };
    z.cut = Math.max(x.cut || 0, y.cut || 0);
    z.meta = (y.meta?.at || 0) > (x.meta?.at || 0) ? y.meta : x.meta;
    z.eps = {};
    for (const src of [x.eps || {}, y.eps || {}]) for (const e in src) if (src[e][1] > z.cut && (!z.eps[e] || src[e][1] > z.eps[e][1])) z.eps[e] = src[e];
    out.items[k] = z;
  }
  for (const k of new Set([...Object.keys(a.lists), ...Object.keys(b.lists)])) { const x = a.lists[k], y = b.lists[k]; out.lists[k] = !x ? y : !y ? x : y.u > x.u ? y : x; }
  for (const l of [a.skips || {}, b.skips || {}]) for (const k in l) if (!out.skips[k] || l[k][1] > out.skips[k][1]) out.skips[k] = l[k];
  // Même sélection sur tous les appareils : le jour le plus récent, la plus longue, puis la première créée.
  const rank = d => [d.day, d.cards.length, -d.u], win = (x, y) => { if (!x || !y) return x || y || null; const p = rank(x), q = rank(y); for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return p[i] > q[i] ? x : y; return x; };
  out.daily = win(a.daily, b.daily);
  out.profile = !a.profile ? b.profile || null : !b.profile ? a.profile : b.profile.u > a.profile.u ? b.profile : a.profile;
  return out;
}
// Fusionne sur place, pour que les fiches ouvertes gardent les mêmes objets.
function absorb(o) {
  const m = merge(lib, o);
  for (const k in m.items) lib.items[k] = lib.items[k] ? Object.assign(lib.items[k], m.items[k]) : m.items[k];
  lib.lists = m.lists; lib.skips = m.skips; lib.daily = m.daily; lib.profile = m.profile;
}
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const sig = l => JSON.stringify(canon({ i: Object.fromEntries(Object.entries(l.items).map(([k, { meta, ...r }]) => [k, r])), l: l.lists, k: l.skips || {}, d: l.daily || null, p: l.profile || null }));
function valid(o) {
  if (!o || typeof o !== 'object' || !o.items || typeof o.items !== 'object') return null;
  const r = { v: 1, items: {}, lists: {}, skips: {}, daily: null, profile: null };
  for (const k in o.items) {
    const x = o.items[k];
    if (!/^(tv|movie):\d+$/.test(k) || !x || !x.meta || K(x.t, x.id) !== k) continue;
    const eps = {}; for (const e in x.eps || {}) if (/^\d+\.\d+$/.test(e) && Array.isArray(x.eps[e])) eps[e] = [+x.eps[e][0] || 0, +x.eps[e][1] || 0];
    r.items[k] = { ...x, id: +x.id, st: ['plan', 'watch', 'pause', 'drop'].includes(x.st) ? x.st : 'plan', rate: +x.rate || 0, seen: +x.seen || 0, u: +x.u || 0, lists: Array.isArray(x.lists) ? x.lists.map(String) : [], eps };
  }
  if (o.profile && typeof o.profile === 'object') r.profile = { name: String(o.profile.name || '').slice(0, 24), photo: /^data:image\/(jpeg|png|webp);base64,[\w+/=]+$/.test(o.profile.photo) ? o.profile.photo : '', u: +o.profile.u || 0 };
  for (const k in o.skips || {}) if (/^(tv|movie):\d+$/.test(k) && Array.isArray(o.skips[k])) r.skips[k] = [+o.skips[k][0] || 0, +o.skips[k][1] || 0];
  if (/^\d{4}-\d\d-\d\d$/.test(o.daily?.day) && Array.isArray(o.daily.cards)) r.daily = { day: o.daily.day, u: +o.daily.u || 0, cards: o.daily.cards.filter(c => c && /^(tv|movie)$/.test(c.t) && +c.id).map(c => ({ t: c.t, id: +c.id, title: String(c.title || ''), poster: String(c.poster || ''), year: String(c.year || ''), v: +c.v || 0, g: Array.isArray(c.g) ? c.g.map(Number) : [], ...(c.f ? { f: 1 } : {}), ov: String(c.ov || '') })) };
  for (const k in o.lists || {}) if (/^[\w-]+$/.test(k) && o.lists[k]) r.lists[k] = { name: String(o.lists[k].name || ''), u: +o.lists[k].u || 0, ...(o.lists[k].del ? { del: true } : {}) };
  return r;
}
const FILE = 'reprise.json', INBOX = 'titres-retrouves.json';
let inbox = null, asked = '';
const canSync = () => !DEMO && !!(ls.get('gh') && ls.get('repo'));
let syncing = null, again = false, syncErr = '';
async function gh(path, opt = {}, token = ls.get('gh'), repo = ls.get('repo')) {
  let r;
  try { r = await fetch(`https://api.github.com/repos/${repo}${path}`, { cache: 'no-store', ...opt, headers: { accept: 'application/vnd.github+json', authorization: 'Bearer ' + token, ...opt.headers } }); }
  catch { throw new ApiError('Pas de connexion, la synchro reprendra plus tard.', 0); }
  if (r.status === 401) throw new ApiError("GitHub refuse la clé d'accès : elle a peut-être expiré.", 401);
  return r;
}
function sync() {
  if (!canSync()) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  clearTimeout(syncT);
  return syncing = (async () => {
    try {
      for (let i = 0; i < 4; i++) if (await syncOnce()) break; else if (i === 3) throw new ApiError('La synchro est très sollicitée, elle réessaiera.', 409);
      syncErr = ''; ls.set('synced', String(now())); setTimeout(openInbox, 300);
    } catch (e) { syncErr = e.message; }
  })().finally(() => { syncing = null; if (again) { again = false; changed(); } if (route()[0] === 'reglages') soft(); });
}
/* Des titres attendent dans le dépôt privé : on propose de les trier, puis on retire le fichier */
async function openInbox() {
  const sha = inbox; if (!sha || asked === sha || dlg.open || swiping || !ls.get('tmdb') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  asked = sha;
  try {
    const b = await gh('/git/blobs/' + sha, { headers: { accept: 'application/vnd.github.raw+json' } }), o = JSON.parse(await b.text()); if (o.app !== 'reprise-retrouves' || !Array.isArray(o.items)) return;
    if (!await ask('Tes titres TV Time', `${o.items.length} séries et films t'attendent. Ils deviennent des cartes à swiper : à droite si tu l'as vu, puis « Pas tout ? » si tu n'as pas fini la série.`, 'Commencer')) return;
    const r = await importFound(o, () => {});
    await gh('/contents/' + INBOX, { method: 'DELETE', body: JSON.stringify({ message: 'NextSeen : titres importés', sha }) }); inbox = null;
    location.hash = 'jour'; render(); toast(`${plur(r.ask, 'titre')} à trier${r.lost.length ? `, ${r.lost.length} introuvable${r.lost.length > 1 ? 's' : ''} : ${r.lost.join(', ')}` : ''}`);
  } catch (e) { asked = ''; fail(e); }
}
async function syncOnce() {
  const dir = await gh('/contents/'); let sha = null, remote = { v: 1, items: {}, lists: {}, skips: {}, daily: null, profile: null };
  if (dir.ok) { const l = await dir.json(); sha = l.find(f => f.name === FILE)?.sha || null; inbox = l.find(f => f.name === INBOX)?.sha || null; }
  else if (dir.status !== 404) throw new ApiError('GitHub a refusé la lecture (code ' + dir.status + ').', dir.status);
  if (sha) {
    const b = await gh('/git/blobs/' + sha, { headers: { accept: 'application/vnd.github.raw+json' } });
    if (!b.ok) throw new ApiError('GitHub a refusé la lecture (code ' + b.status + ').', b.status);
    remote = valid(JSON.parse(await b.text()));
    // Fichier illisible : on n'écrase jamais, on prévient.
    if (!remote) throw new ApiError('Le fichier de synchro est illisible, rien n\'a été modifié.', 1);
  }
  const before = sig(lib); absorb(remote);
  if (sig(lib) !== before) { await save(); soft(); }
  if (sig(lib) === sig(remote)) return true;
  const bytes = new TextEncoder().encode(JSON.stringify(lib)); let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const r = await gh('/contents/' + FILE, { method: 'PUT', body: JSON.stringify({ message: 'NextSeen ' + new Date().toLocaleString('fr-FR'), content: btoa(bin), ...(sha ? { sha } : {}) }) });
  if (r.ok) return true;
  if (r.status === 409 || r.status === 422) return false;
  throw new ApiError(r.status === 403 || r.status === 404 ? "La clé GitHub n'a pas le droit d'écrire dans ce dépôt (il faut « Contents : Read and write »)." : 'GitHub a refusé l\'écriture (code ' + r.status + ').', r.status);
}

/* ───────── Import d'un historique (TV Time, Trakt ou tout CSV d'épisodes vus) ───────── */
async function unzip(buf) {
  const v = new DataView(buf), out = []; let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error("Ce ZIP n'est pas lisible.");
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n--;) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
    if (/\.csv$/i.test(name) && !/__MACOSX/.test(name)) { const d = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), b = new Blob([new Uint8Array(buf, d, size)]); out.push([name, await new Response(how ? b.stream().pipeThrough(new DecompressionStream('deflate-raw')) : b).text()]); }
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
function csv(t) {
  t = t.replace(/^\ufeff/, ''); const l0 = t.split('\n', 1)[0], sep = [',', ';', '\t'].sort((a, b) => l0.split(b).length - l0.split(a).length)[0], rows = []; let row = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) { const k = t[i]; if (q) { if (k === '"') { if (t[i + 1] === '"') { c += k; i++; } else q = false; } else c += k; } else if (k === '"') q = true; else if (k === sep) { row.push(c); c = ''; } else if (k === '\n') { row.push(c.replace(/\r$/, '')); rows.push(row); row = []; c = ''; } else c += k; }
  if (c || row.length) { row.push(c); rows.push(row); }
  const h = (rows.shift() || []).map(x => x.trim().toLowerCase().replace(/[\s-]+/g, '_')); return rows.filter(r => r.some(Boolean)).map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
}
const COL = { show: ['series_name', 'show_title', 'show_name', 'tv_show_name', 'show', 'series'], movie: ['movie_name', 'movie_title', 'movie'], title: ['title', 'name'], s: ['season_number', 'season', 'episode_season_number', 'season_no'], e: ['episode_number', 'episode', 'number', 'episode_no', 'ep_no'], at: ['watched_at', 'watched_date', 'last_watched_at', 'created_at', 'date', 'updated_at'], type: ['type', 'entity_type', 'media_type'], year: ['year', 'release_year', 'show_year'], sTvdb: ['s_id', 'series_id', 'tv_show_id', 'show_tvdb_id', 'show_id'], sTmdb: ['show_tmdb_id'], tmdb: ['tmdb_id', 'tmdb'], tvdb: ['tvdb_id', 'tvdb'], imdb: ['imdb_id', 'imdb'] };
const pickCol = (r, k) => { for (const c of COL[k]) if (r[c]) return r[c]; return ''; };
/* Rassemble les lignes par titre : { t, title, year, ids, eps: Map('3.8' → date), seen } */
function gather(files) {
  const g = new Map();
  for (const [, text] of files) { const rows = csv(text); if (rows[0] && 'title' in rows[0] && 'date' in rows[0] && !('season' in rows[0]) && !('season_number' in rows[0]) && !('type' in rows[0])) { netflix(rows, g); continue; } for (const r of rows) {
    const f = Object.fromEntries(Object.keys(COL).map(k => [k, pickCol(r, k)])), s = parseInt(f.s, 10), e = parseInt(f.e, 10), ep = s >= 0 && e > 0, ty = f.type.toLowerCase();
    const movie = !ep && (!!f.movie || /movie|film/.test(ty)), show = f.show || (!movie && !/^episode$/.test(ty) ? f.title : '') || (ep && !f.movie ? f.title : '');
    if (!ep && !movie) continue;
    const title = movie ? f.movie || f.title : show, ids = movie ? { tmdb: f.tmdb, imdb: f.imdb } : f.sTmdb || f.sTvdb || title ? { tmdb: f.sTmdb, tvdb: f.sTvdb } : { epTvdb: f.tvdb, epImdb: f.imdb };
    const key = (movie ? 'm:' : 's:') + (fold(title) + '|' + (movie ? f.year : '') || Object.values(ids).join()); if (!title && !Object.values(ids).some(Boolean)) continue;
    const x = g.get(title ? key : key + Object.values(ids).join()) || { t: movie ? 'movie' : 'tv', title, year: f.year, ids, eps: new Map(), seen: 0 }; g.set(title ? key : key + Object.values(ids).join(), x);
    const ms = Date.parse(/^\d{4}-\d\d-\d\d \d/.test(f.at) ? f.at.replace(' ', 'T').replace(/( UTC)?$/, 'Z') : f.at), d = ms > 0 ? Math.floor(ms / 1000) : 1;
    if (movie) x.seen = x.seen > 1 ? Math.min(x.seen, d > 1 ? d : x.seen) : d; else { const k = s + '.' + e, o = x.eps.get(k); x.eps.set(k, o > 1 && d > 1 ? Math.min(o, d) : Math.max(o || 0, d)); }
  } }
  return [...g.values()];
}
/* Netflix : « Série: Saison 2: Titre de l'épisode », sans numéro. On retrouve le numéro par le titre. */
function netflix(rows, g) {
  const p = rows.map(r => r.date.split(/\D+/).map(Number)), us = p.some(d => d[1] > 12), ymd = p.some(d => d[0] > 1900);
  rows.forEach((r, i) => {
    let [a, b, c] = p[i]; const [y, m, d] = ymd ? [a, b, c] : [c < 100 ? 2000 + c : c, us ? a : b, us ? b : a], at = Math.floor(new Date(y, m - 1, d, 20).getTime() / 1000) || 1;
    const t = r.title.split(/\s*:\s+/), k = t.findIndex((s, j) => j && /^(saison|season|partie|part|volume|livre|book|temporada|série|series)\s+\d+$/i.test(s) || j && /^(mini-?série|limited series|série limitée)$/i.test(s));
    if (k > 0) { const title = t.slice(0, k).join(' : '), key = 's:' + fold(title), x = g.get(key) || { t: 'tv', title, year: '', ids: {}, eps: new Map(), seen: 0, names: [] }; (x.names ||= []).push([+(t[k].match(/\d+/) || [1])[0], t.slice(k + 1).join(' : '), at]); g.set(key, x); }
    else { const key = 'm:' + fold(r.title) + '|'; if (!g.has(key)) g.set(key, { t: 'movie', title: r.title, year: '', ids: {}, eps: new Map(), seen: at, exact: 1 }); else g.get(key).seen = Math.min(g.get(key).seen, at); }
  });
}
const plain = s => fold(s).replace(/[^a-z0-9]+/g, '');
async function byName(x, id) {
  let miss = 0; const S = new Map();
  for (const n of new Set(x.names.map(i => i[0]))) try { S.set(n, (await season(id, n, 30 * DAY)).episodes || []); } catch { S.set(n, []); }
  for (const [n, name, at] of x.names) {
    const num = (name.match(/^(?:épisode|episode|chapitre|chapter)\s+(\d+)$/i) || [])[1], l = S.get(n), e = l.find(e => plain(e.name) && plain(e.name) === plain(name)) || (num && l.find(e => e.episode_number === +num)) || [...S.values()].flat().find(e => plain(e.name).length > 4 && plain(e.name) === plain(name));
    if (!e) { miss++; continue; } const k = (e.season_number || n) + '.' + e.episode_number, o = x.eps.get(k); x.eps.set(k, o > 1 ? Math.min(o, at) : at);
  }
  return miss;
}
async function locate(x) {
  const find = async (id, src) => { try { return await tmdb('/find/' + encodeURIComponent(id), { external_source: src }, 30 * DAY); } catch { return {}; } }, res = x.t === 'tv' ? 'tv_results' : 'movie_results', i = x.ids;
  if (+i.tmdb) return +i.tmdb;
  for (const [id, src] of [[i.tvdb, 'tvdb_id'], [i.imdb, 'imdb_id']]) if (id) { const d = await find(id, src); if (d[res]?.[0]) return d[res][0].id; }
  for (const [id, src] of [[i.epTvdb, 'tvdb_id'], [i.epImdb, 'imdb_id']]) if (id) { const d = await find(id, src); if (d.tv_episode_results?.[0]) return d.tv_episode_results[0].show_id; }
  if (!x.title) return 0;
  const y = x.year || (x.title.match(/\((\d{4})\)\s*$/) || [])[1] || '', name = x.title.replace(/\s*\((\d{4}|[A-Z]{2})\)\s*$/, '');
  const go = async q => (await tmdb('/search/' + x.t, { query: name, include_adult: 'false', ...q }, 30 * DAY)).results || [];
  let l = y ? await go({ [x.t === 'tv' ? 'first_air_date_year' : 'year']: y }) : []; if (!l.length) l = await go({});
  return (l.find(r => [r.name, r.title, r.original_name, r.original_title].some(n => n && plain(n) === plain(name))) || (x.exact ? null : l[0]))?.id || 0;
}
/* Titres retrouvés sans leur avancement : « à voir » va dans la liste, le reste devient des cartes à swiper */
async function importFound(o, tell) {
  const r = { tv: 0, movie: 0, eps: 0, lost: [], ask: 0, plan: 0 }, got = [], all = o.items.filter(i => i && /^(tv|movie)$/.test(i.t)), todo = all.map((i, n) => [n, i]); let n = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let q; (q = todo.shift());) {
      const [k, i] = q;
      try {
        const id = await locate({ t: i.t, title: String(i.title || ''), year: String(i.year || ''), ids: { tvdb: +i.tvdb || 0 } }); if (!id) throw 0;
        if (i.a === 'plan') { if (!get(i.t, id)) { await ensure(i.t, id, 'plan'); r.plan++; } }
        else if (!get(i.t, id)) { const d = await details(i.t, id), m = metaOf(i.t, d); got[k] = { t: i.t, id, title: m.title, poster: m.poster, year: m.date.slice(0, 4), v: m.v, g: m.g, ov: (d.overview || '').slice(0, 320), f: 1 }; }
      } catch (e) { if (e.code === 401 || e.code === 0) { todo.length = 0; throw e; } r.lost.push(i.title || 'série n° ' + i.tvdb); }
      tell(++n, all.length);
    }
  }));
  const seen = new Set(), cards = got.filter(c => c && !seen.has(K(c.t, c.id)) && seen.add(K(c.t, c.id))), old = lib.daily?.day === today() ? lib.daily.cards.filter(c => !seen.has(K(c.t, c.id))) : [];
  for (const k of seen) { jr.done.delete(k); if (skipped(k)) lib.skips[k] = [0, stamp(lib.skips[k][1])]; }
  lib.daily = { day: today(), u: now(), cards: [...cards, ...old] }; r.ask = cards.length; changed(); await save(); return r;
}
async function importHistory(file, tell) {
  if (/\.json$/i.test(file.name)) { const o = JSON.parse(await file.text()); if (o.app !== 'reprise-retrouves' || !Array.isArray(o.items)) throw Error("Ce fichier n'est pas un historique. Pour une sauvegarde de NextSeen, passe par « Importer » plus bas."); return importFound(o, tell); }
  const files = /\.zip$/i.test(file.name) ? await unzip(await file.arrayBuffer()) : [[file.name, await file.text()]];
  if (!files.some(f => f[1].trim())) throw Error('Ce fichier est vide : il ne contient aucune donnée.');
  const all = gather(files); if (!all.length) throw Error("Je n'ai pas trouvé d'épisodes ni de films vus dans ce fichier.");
  const lost = [], r = { tv: 0, movie: 0, eps: 0, lost, fuzzy: [] }; let n = 0; const todo = [...all];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let x; (x = todo.shift());) {
      try {
        const id = await locate(x); if (!id) throw 0; const it = await ensure(x.t, id, 'watch');
        if (x.names) { const m = await byName(x, id); if (m) r.fuzzy.push(`${it.meta.title} (${m})`); }
        if (x.t === 'movie') { if (!it.seen || it.seen === 1) { it.seen = x.seen; touch(it); changed(); } r.movie++; }
        else { const by = new Map(); for (const [k, d] of x.eps) if (!it.eps[k]?.[0]) { by.has(d) ? by.get(d).push(k.split('.').map(Number)) : by.set(d, [k.split('.').map(Number)]); r.eps++; } for (const [d, l] of by) setEps(it, l, d); r.tv++; }
      } catch (e) { if (e.code === 401 || e.code === 0) { todo.length = 0; throw e; } lost.push(x.title || Object.values(x.ids).find(Boolean)); }
      tell(++n, all.length);
    }
  }));
  await save(); return r;
}

/* ───────── Messages et dialogues ───────── */
let toastT;
function toast(msg, label, fn) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${label ? `<button type="button">${esc(label)}</button>` : ''}`; t.hidden = false;
  if (label) $('button', t).onclick = () => { t.hidden = true; fn(); };
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, label ? 8000 : 3500);
}
const dlg = $('#dlg');
function sheet(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
const ask = (title, text, yes) => new Promise(ok => {
  sheet(`<h2>${esc(title)}</h2><div class="stack"><p>${esc(text)}</p><div class="row"><button class="btn main" id="dy">${esc(yes)}</button><button class="btn" id="dn">Annuler</button></div></div>`);
  let r = false; $('#dy').onclick = () => { r = true; dlg.close(); }; $('#dn').onclick = () => dlg.close();
  dlg.addEventListener('close', () => ok(r), { once: true });
});
const fail = e => { console.error(e); toast(e.message || 'Quelque chose a coincé, réessaie.'); };

/* ───────── Mouvement ───────── */
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const EASE = 'cubic-bezier(.16,1,.3,1)', root = document.documentElement;
/* Étoiles : de vrais points en 3D qui avancent vers toi et suivent le doigt */
function sky() {
  const c = $('#sky canvas'), g = c.getContext('2d'), N = 130, P = Array.from({ length: N }, () => [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random()]);
  let w, h, last = 0, ox = 0, oy = 0; const fit = () => { const d = Math.min(2, devicePixelRatio || 1); w = c.width = innerWidth * d; h = c.height = innerHeight * d; }; fit(); addEventListener('resize', fit);
  const step = t => {
    requestAnimationFrame(step); if (document.hidden || t - last < 32) return; last = t;
    ox += (par.x - ox) * .06; oy += (par.y - oy) * .06; root.style.setProperty('--gx', ox.toFixed(3)); root.style.setProperty('--gy', oy.toFixed(3));
    g.clearRect(0, 0, w, h);
    for (const p of P) {
      p[2] -= .0011; if (p[2] < .04) { p[2] = 1; p[0] = Math.random() * 2 - 1; p[1] = Math.random() * 2 - 1; }
      const k = .42 / p[2], x = w / 2 + (p[0] + ox * .05) * w * k, y = h / 2 + (p[1] + oy * .05) * h * k - scrollY * k * .12, a = Math.min(1, (1 - p[2]) * 1.1);
      if (x < 0 || x > w || y < 0 || y > h) continue;
      g.fillStyle = `rgba(214,196,255,${a * .8})`; g.beginPath(); g.arc(x, y, Math.min(3.4, .55 * k + .3), 0, 7); g.fill();
    }
  };
  if (!calm.matches) requestAnimationFrame(step);
}
const par = { x: 0, y: 0 };
addEventListener('pointermove', e => {
  par.x = e.clientX / innerWidth * 2 - 1; par.y = e.clientY / innerHeight * 2 - 1;
  const el = e.target.closest?.('.tilt'); if (hot && hot !== el) cool(); if (!el || calm.matches) return; hot = el;
  const b = el.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height; el.classList.add('hot');
  for (const [k, v] of [['--rx', (x - .5) * 26], ['--ry', (y - .5) * 22], ['--sc', 1.05], ['--mx', x * 100 + '%'], ['--my', y * 100 + '%'], ['--gl', 1]]) el.style.setProperty(k, v);
}, { passive: true });
let hot = null;
const cool = () => { if (!hot) return; hot.classList.remove('hot'); for (const k of ['--rx', '--ry', '--sc', '--gl']) hot.style.removeProperty(k); hot = null; };
for (const t of ['pointerup', 'pointercancel', 'pointerleave']) document.addEventListener(t, cool);
/* Le relief suit l'inclinaison du téléphone (sur iPhone, il faut l'autoriser dans les réglages) */
function gyro() { let b0 = null; addEventListener('deviceorientation', e => { if (e.gamma == null) return; b0 ??= e.beta; b0 += (e.beta - b0) * .01; par.x = Math.max(-1, Math.min(1, e.gamma / 25)); par.y = Math.max(-1, Math.min(1, (e.beta - b0) / 25)); }); }
/* Les éléments arrivent en profondeur quand ils entrent à l'écran */
const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
  let i = 0; for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); const el = e.target; el.style.opacity = ''; const c = el.matches('.card,.coll'); el.animate([{ opacity: 0, transform: c ? 'perspective(700px) translateX(50px) rotateY(-50deg) scale(.9)' : 'perspective(900px) translateY(46px) rotateX(-16deg)' }, { opacity: 1, transform: 'none' }], { duration: 800, delay: Math.min(i++, 9) * 55, easing: EASE, fill: 'backwards' }); }
}, { rootMargin: '0px 60px -4% 60px' }) : null;
function reveal(box = view) { if (!io || calm.matches) return; box.querySelectorAll('.card,.coll,.item,.res,.ev,.season,.promo,.recap,.box,.nums div,.three div').forEach(el => { if (el.dataset.rv || el.parentElement.closest('.promo,.coll')) return; el.dataset.rv = 1; el.style.opacity = 0; io.observe(el); }); }
/* Éclats violets quand tu coches */
function burst(x, y, n = 18) {
  if (calm.matches) return;
  for (let i = 0; i < n; i++) {
    const b = document.createElement('i'); b.className = 'bit'; const a = Math.random() * 6.28, d = 60 + Math.random() * 110, s = .5 + Math.random();
    b.style.cssText = `left:${x - 5}px;top:${y - 5}px;background:${['#a678ff', '#6d2ff0', '#e0ccff', '#ff6fa8'][i % 4]};border-radius:${i % 3 ? 2 : 9}px`; document.body.append(b);
    b.animate([{ transform: `perspective(300px) scale(${s})` }, { transform: `perspective(300px) translate3d(${Math.cos(a) * d}px,${Math.sin(a) * d}px,${Math.random() * 120}px) rotate3d(1,1,.3,${400 + Math.random() * 400}deg) scale(${s})`, opacity: 1, offset: .55 }, { transform: `perspective(300px) translate3d(${Math.cos(a) * d * 1.15}px,${Math.sin(a) * d + 110}px,0) rotate3d(1,1,.3,900deg) scale(0)`, opacity: 0 }], { duration: 950 + Math.random() * 350, easing: 'cubic-bezier(.15,.7,.4,1)' }).onfinish = () => b.remove();
  }
}
const burstAt = el => { const b = el.getBoundingClientRect(); if (b.width) burst(b.left + b.width / 2, b.top + b.height / 2); };
const countUp = box => { if (calm.matches) return; box.querySelectorAll('[data-to]').forEach(el => { const to = +el.dataset.to, t0 = performance.now(); const f = t => { const k = Math.min(1, (t - t0) / 1100), v = Math.round(to * (1 - (1 - k) ** 4)); el.textContent = v.toLocaleString('fr-FR'); if (k < 1 && el.isConnected) requestAnimationFrame(f); }; requestAnimationFrame(f); }); };
/* L'affiche touchée s'envole et devient l'en-tête de la fiche */
let ghost = null;
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#tv-"],a[href^="#movie-"]'), i = a?.querySelector('.ph img') || a?.closest('.res,.item,.ev')?.querySelector('.ph img'); if (!i || calm.matches || e.metaKey || e.ctrlKey) return;
  const b = i.getBoundingClientRect(); ghost?.remove(); ghost = document.createElement('div'); ghost.className = 'ghost'; ghost.innerHTML = `<img src="${esc(i.currentSrc || i.src)}" alt="">`;
  Object.assign(ghost.style, { width: b.width + 'px', height: b.height + 'px', left: b.left + 'px', top: b.top + 'px' }); ghost.b = b; document.body.append(ghost);
  ghost.animate([{ transform: 'none' }, { transform: 'perspective(900px) translateZ(70px) rotateY(-14deg)' }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
  const g = ghost; setTimeout(() => { if (ghost === g) land(); }, 4000);
});
function land() {
  const g = ghost; if (!g) return; ghost = null; const t = [...document.querySelectorAll('.idc .ph,.hero')].find(e => e.offsetWidth && (e.matches('.idc .ph') || innerWidth < 1000)); if (!t) return void g.remove();
  const f = g.b, b = t.getBoundingClientRect();
  g.animate([{ left: f.left + 'px', top: f.top + 'px', width: f.width + 'px', height: f.height + 'px', transform: 'perspective(900px) translateZ(70px) rotateY(-14deg)', opacity: 1 }, { transform: 'perspective(900px) translateZ(120px) rotateY(16deg)', offset: .45 }, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', transform: 'perspective(900px) translateZ(0) rotateY(0)', opacity: 1, offset: .82 }, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', transform: 'perspective(900px) translateZ(0) rotateY(0)', opacity: 0 }], { duration: 860, easing: 'cubic-bezier(.5,0,.1,1)', fill: 'forwards' }).onfinish = () => g.remove();
}
const words = s => esc(s).split(' ').map((w, i) => `<span style="--i:${i}">${w}</span>`).join(' ');

/* ───────── Morceaux d'interface ───────── */
const ph = (p, title, extra = '', size = 'w342', c = '') => `<div class="ph${c}">${p ? `<img src="${esc(img(p, size))}" alt="" loading="lazy" draggable="false">` : `<span class="no">${esc(title)}</span>`}${extra}</div>`;
const norm = (r, t) => ({ t: r.media_type || t, id: r.id, title: r.name || r.title, poster: r.poster_path, year: (r.first_air_date || r.release_date || '').slice(0, 4), date: r.first_air_date || r.release_date || '', v: r.vote_average || 0, g: r.genre_ids || [], ov: r.overview || '' });
const ofLib = x => ({ t: x.t, id: x.id, title: x.meta.title, poster: x.meta.poster, year: (x.meta.date || '').slice(0, 4), v: x.meta.v, g: x.meta.g });
const TY = { tv: 'Série', movie: 'Film' };
const genres = (g, n = 2) => [...new Set((g || []).map(i => GNAME[i]).filter(Boolean))].slice(0, n).join(', ');
const pct = p => p.aired ? Math.round(p.seen / p.aired * 100) : 0;
/* Affiche seule, avec l'avancement en bas comme repère */
function card(r, pill = '') {
  const x = get(r.t, r.id), p = x && x.t === 'tv' ? progress(x) : null, s = x && state(x, p);
  const extra = (pill ? `<span class="pill">${esc(pill)}</span>` : '') + (s === 'done' || s === 'uptodate' ? `<span class="mark">${icon('check')}</span>` : p?.seen ? `<div class="pbar"><i style="width:${pct(p)}%"></i></div>` : '');
  return `<a class="card" href="#${r.t}-${r.id}" aria-label="${esc(r.title)}${s ? ', ' + LABEL[s].toLowerCase() : ''}">${ph(r.poster, r.title, extra, 'w342', ' tilt')}</a>`;
}
const line = (n, m) => `<div class="line"><i style="width:${m ? n / m * 100 : 0}%"></i></div>`;
const empty = (t, p, btn = '') => `<div class="empty"><img class="bob" src="art/o-stack.webp" alt=""><h2>${t}</h2><p>${p}</p>${btn}</div>`;
const go = (h, l) => `<a class="btn main" href="#${h}">${l}</a>`;
const head = (t, extra = '') => `${DEMO ? '<p class="demo">Démo : titres et affiches inventés, rien n\'est enregistré.</p>' : ''}<div class="head"><h1>${t}</h1>${extra}</div>`;
const tabs = (act, arr, cur) => `<div class="tabs">${arr.map(([v, l]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
const opt = (v, l, cur, dis) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}${dis ? ' disabled' : ''}>${esc(l)}</option>`;
const chips = (act, arr, cur) => `<div class="chips">${arr.map(([v, l]) => `<button class="chip" data-act="${act}" data-v="${esc(v)}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;

/* Teinte dominante d'une affiche : colore le fond et le grand bouton */
const hues = new Map();
function hueOf(poster) {
  if (!poster) return Promise.resolve(48);
  if (hues.has(poster)) return hues.get(poster);
  const p = new Promise(ok => {
    const i = new Image(); if (!DEMO) i.crossOrigin = 'anonymous';
    i.onerror = () => ok(48);
    i.onload = () => { try {
      const c = document.createElement('canvas'); c.width = 20; c.height = 30; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0, 20, 30);
      const d = g.getImageData(0, 0, 20, 30).data, b = Array(24).fill(0);
      for (let k = 0; k < d.length; k += 4) { const [r, v, l] = [d[k], d[k + 1], d[k + 2]], M = Math.max(r, v, l), m = Math.min(r, v, l), D = M - m; if (D < 24) continue; let h = M === r ? (v - l) / D : M === v ? 2 + (l - r) / D : 4 + (r - v) / D; h = (h * 60 + 360) % 360; b[Math.floor(h / 15) % 24] += D * D / M; }
      const top = Math.max(...b); ok(top ? b.indexOf(top) * 15 + 7 : 48);
    } catch { ok(48); } };
    i.src = img(poster, 'w92');
  });
  hues.set(poster, p); return p;
}
const ambient = (poster, ok) => hueOf(poster).then(h => { if (ok()) document.documentElement.style.setProperty('--h', h); });

/* ───────── Accueil ───────── */
const ui = { home: 'next', focus: 0, ex: { q: '', type: 'all', genre: '', year: '', country: '', sort: 'pop' }, mo: { tab: 'tv', q: '', st: 'all', sort: 'recent', list: '' }, open: new Set(), page: 1 };
const region = () => ls.get('region') || 'FR';
const view = $('#view');
let tick = 0;                       // numéro de rendu, pour ignorer les réponses tardives

async function agenda() {
  const from = addDays(today(), -7), out = [];
  await Promise.all(live().map(async x => {
    if (x.t === 'movie') { if (!x.seen && x.meta.out >= from) out.push({ x, date: x.meta.out, label: 'Sortie du film' }); return; }
    if (x.st === 'drop' || x.st === 'pause') return;
    const m = x.meta, ns = new Set([m.next?.[0], m.last && m.last[2] >= from ? m.last[0] : 0].filter(Boolean));
    for (const n of ns) try {
      for (const e of (await season(x.id, n)).episodes || []) if (e.air_date && e.air_date >= from && !isSeen(x, n, e.episode_number)) out.push({ x, date: e.air_date, s: n, e: e.episode_number, label: `S${n} É${e.episode_number}${e.name ? ' · ' + e.name : ''}`, first: e.episode_number === 1 });
    } catch { if (m.next?.[0] === n && m.next[2]) out.push({ x, date: m.next[2], s: n, e: m.next[1], label: `S${n} É${m.next[1]}` }); }
  }));
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.x.meta.title.localeCompare(b.x.meta.title) || (a.e || 0) - (b.e || 0));
}
const dayName = d => d === today() ? "Aujourd'hui" : d === addDays(today(), 1) ? 'Demain' : d === addDays(today(), -1) ? 'Hier' : fdate(d, { weekday: 'long', day: 'numeric', month: 'long', ...(d.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}) });
const evRow = a => `<a class="ev" href="#${a.x.t}-${a.x.id}">${ph(a.x.meta.poster, '', '', 'w185')}<div><b>${esc(a.x.meta.title)}</b><small>${a.n > 1 ? `${a.n} épisodes, saison ${a.s}` : esc(a.label)}</small></div>${a.tag ? `<span class="tagd mono">${a.tag}</span>` : a.first ? '<span class="tagd mono">Saison ' + a.s + '</span>' : ''}</a>`;
const group = l => { const m = new Map(); l.forEach(a => { const k = a.x.t + a.x.id + a.date; m.has(k) ? m.get(k).n++ : m.set(k, { ...a, n: 1 }); }); return [...m.values()]; };

async function vAccueil(id) {
  const all = live(), top = head(ui.home === 'next' ? 'À regarder' : 'À venir', `<a class="icon" href="#explorer" aria-label="Rechercher">${icon('explorer')}</a>`) + tabs('home', [['next', 'Ma liste'], ['soon', 'Prochaines sorties']], ui.home);
  if (ui.home === 'soon') return vSoon(id, top);
  const rows = all.filter(x => x.t === 'tv').map(x => { const p = progress(x); return { x, p, s: state(x, p) }; });
  const cold = now() - 60 * DAY, byAct = (a, b) => b.p.act - a.p.act;
  const act = rows.filter(r => r.s === 'watch' && r.p.next && r.p.act >= cold).sort(byAct);
  const rest = rows.filter(r => r.p.next && r.p.seen && (r.s === 'pause' || (r.s === 'watch' && r.p.act < cold))).sort(byAct);
  const fresh = rows.filter(r => r.s === 'plan').concat(all.filter(x => x.t === 'movie' && !x.seen).map(x => ({ x }))).sort((a, b) => b.x.added - a.x.added);
  const hero = act.length ? act : fresh.filter(r => r.x.t === 'movie' || r.p.next).slice(0, 12);
  // Le titre le plus récent au centre, avec une affiche de chaque côté
  const first = hero[0]; if (hero.length > 2) hero.splice(0, 2, hero[1], hero[0]);
  ui.hero = hero;
  const left = jourLeft();
  const promo = `<a class="promo" href="#jour"><div><span class="eye">${left === null ? '10 titres' : left ? `${left} sur ${lib.daily.cards.length}` : 'Terminée'}</span><h2>Ta sélection du jour</h2><small>${left === 0 ? 'La prochaine arrive demain' : 'Swipe, retourne, garde'}</small></div><img class="bob" src="art/o-stack.webp" alt=""></a>`;
  view.innerHTML = top + (hero.length ? `<section class="hwrap"><div class="flow" id="flow" tabindex="0" role="group" aria-label="À regarder">${hero.map(({ x }, i) => `<div class="slide" data-id="${x.t}-${x.id}" style="--i:${i}"><div class="float"><a href="#${x.t}-${x.id}" aria-label="${esc(x.meta.title)}">${ph(x.meta.poster, x.meta.title, '', 'w500', ' tilt')}</a></div></div>`).join('')}</div><div style="position:relative"><div class="arrows"><button class="icon" data-act="flow" data-v="-1" aria-label="Précédent">${icon('back')}</button><button class="icon" data-act="flow" data-v="1" aria-label="Suivant">${icon('next')}</button></div><div class="now" id="now"></div></div></section>`
      : empty(all.length ? 'Tu es à jour' : 'On commence ?', all.length ? 'Aucun épisode en attente dans tes séries.' : 'Swipe ta sélection du jour pour remplir ta liste, ou cherche une série que tu regardes.', go('jour', 'Swiper ma sélection')))
    + promo
    + (rest.length ? `<section><h2>Laissées de côté</h2><div class="list">${rest.map(({ x, p }) => `<div class="item"><a href="#tv-${x.id}" tabindex="-1" aria-hidden="true">${ph(x.meta.poster, x.meta.title, '', 'w185')}</a><div><h3>${esc(x.meta.title)}</h3><span class="e">Arrêtée à S${p.last[0]} É${p.last[1]}, ${ago(p.act)}</span><div class="prog">${line(p.seen, p.aired)}<span class="mono">${p.seen}/${p.aired}</span></div><a class="btn" href="#tv-${x.id}">Reprendre</a></div></div>`).join('')}</div></section>` : '')
    + (fresh.length && act.length ? `<section><h2>À commencer</h2><div class="rail">${fresh.slice(0, 20).map(r => card(ofLib(r.x))).join('')}</div></section>` : '');
  const f = $('#flow');
  if (f) {
    const sl = [...f.children], pad = parseFloat(getComputedStyle(f).paddingLeft); let cur = -1, raf = 0;
    const upd = () => {
      raf = 0; if (id !== tick || !f.isConnected) return; const mid = f.scrollLeft + f.clientWidth / 2; let best = 0, bd = 1e9;
      sl.forEach((s, i) => { const q = (s.offsetLeft - sl[0].offsetLeft + pad + s.offsetWidth / 2 - mid) / s.offsetWidth, d = Math.abs(q); s.style.setProperty('--d', Math.min(1.5, d).toFixed(3)); s.style.setProperty('--s', Math.max(-1.5, Math.min(1.5, q)).toFixed(3)); if (d < bd) { bd = d; best = i; } });
      if (best !== cur) { cur = best; ui.focus = hero[cur].x.id; drawNow(hero[cur], id); }
    };
    f.addEventListener('scroll', () => raf ||= requestAnimationFrame(upd), { passive: true });
    f.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); moveFlow(d); } });
    let i = hero.findIndex(r => r.x.id === ui.focus); if (i < 0) i = hero.indexOf(first); if (i > 0) f.scrollLeft = i * sl[0].offsetWidth;
    upd();
  }
  if (left === null) buildDeck().catch(() => {});
  const near = (await agenda()).filter(a => a.date === today() || a.date === addDays(today(), 1)); dot(near.length);
}
function moveFlow(d) { const f = $('#flow'), i = ui.hero.findIndex(r => r.x.id === ui.focus); f.children[i + d]?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); }
function drawNow({ x, p }, id) {
  const b = $('#now'), here = () => id === tick && ui.focus === x.id; ambient(x.meta.poster, here);
  if (x.t === 'movie') return b.innerHTML = `<div><h2>${words(x.meta.title)}</h2><p class="mute">${esc([x.meta.date.slice(0, 4), genres(x.meta.g)].filter(Boolean).join(', '))}</p></div><p><button class="btn main" data-act="heroTick" data-t="movie" data-id="${x.id}">Je l'ai vu</button></p>`;
  const n = p.next;
  b.innerHTML = `<div><span class="eye">Saison ${n[0]}, épisode ${n[1]}</span><h2 style="margin-top:10px">${words(x.meta.title)}</h2><p class="mute" id="nm">&nbsp;</p></div><div><div class="prog">${line(p.seen, p.aired)}<span class="mono">${p.seen}/${p.aired}</span></div><button class="btn main" data-act="heroTick" data-t="tv" data-id="${x.id}">${icon('check')}J'ai vu S${n[0]} É${n[1]}</button></div>`;
  season(x.id, n[0], 7 * DAY).then(d => { const e = d.episodes?.find(e => e.episode_number === n[1]); if (e?.name && here() && $('#nm')) $('#nm').textContent = e.name; }).catch(() => {});
}
async function vSoon(id, top) {
  view.innerHTML = top + '<div id="ag"><p class="mute">Je regarde les prochaines sorties…</p></div>';
  const l = await agenda(); if (id !== tick) return; setTimeout(() => id === tick && reveal());
  const t = today(), past = group(l.filter(a => a.date < t)).reverse(), next = group(l.filter(a => a.date >= t));
  dot(next.some(a => a.date <= addDays(t, 1)));
  const m = new Map(); next.forEach(a => m.has(a.date) ? m.get(a.date).push(a) : m.set(a.date, [a]));
  const nodate = live().filter(x => x.t === 'tv' && x.st !== 'drop' && !x.meta.ended && !x.meta.next && progress(x).seen);
  $('#ag').innerHTML = (past.length ? `<section><h2>Sortis cette semaine</h2><div class="list">${past.map(a => evRow({ ...a, tag: dayName(a.date).split(' ')[0].replace(/^./, c => c.toUpperCase()) })).join('')}</div></section>` : '') +
    (m.size ? [...m].map(([d, es]) => `<div class="daygrp"><h3>${dayName(d)}</h3><div class="list">${es.map(evRow).join('')}</div></div>`).join('') : past.length ? '' : empty('Aucune date annoncée', "Dès qu'un titre de ta liste a une date de sortie, il apparaît ici.", go('explorer', 'Ajouter des titres'))) +
    (nodate.length ? `<section style="margin-top:34px"><h2>Suite pas encore datée</h2><div class="rail">${nodate.map(x => card(ofLib(x))).join('')}</div></section>` : '') +
    "<p><small>Dates du pays d'origine : un épisode américain peut arriver le lendemain matin chez toi.</small></p>";
}

/* ───────── Du jour : la sélection à swiper ─────────
   Droite : déjà vu. Gauche : pas vu. Deux tapes : dans ma liste. Une tape : le résumé. */
const jr = { done: new Map(), hist: [], building: null };
const skipped = k => (lib.skips[k]?.[0] || 0) > now() - 90 * DAY;
const jourDone = c => { const k = K(c.t, c.id); return jr.done.has(k) ? jr.done.get(k) : get(c.t, c.id) ? 'in' : skipped(k) ? 'no' : ''; };
const jourLeft = () => lib.daily?.day === today() ? lib.daily.cards.filter(c => !jourDone(c)).length : null;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function buildDeck(more) {
  return jr.building ||= (async () => {
    const old = more && lib.daily?.day === today() ? lib.daily.cards : (lib.daily?.cards || []).filter(c => c.f && !get(c.t, c.id) && !skipped(K(c.t, c.id))), taken = new Set(old.map(c => K(c.t, c.id)));
    const ok = (c, t) => c.t === t && c.poster && !taken.has(K(c.t, c.id)) && !get(c.t, c.id) && !skipped(K(c.t, c.id)) && !c.g.some(g => [10763, 10766, 10767].includes(g));
    const pick = async t => {
      const out = [], add = (l, n) => { for (const r of shuffle(l)) { const c = norm(r, t); if (n > 0 && ok(c, t)) { taken.add(K(t, c.id)); out.push({ t, id: c.id, title: c.title, poster: c.poster, year: c.year, v: c.v, g: c.g, ov: c.ov.slice(0, 320) }); n--; } } };
      // 2 titres proches de ce que tu aimes, le reste parmi les plus connus
      const liked = shuffle(live().filter(x => x.t === t && (x.fav || x.rate >= 7)))[0];
      if (liked) try { add((await details(t, liked.id)).recommendations?.results || [], 2); } catch {}
      if (out.length < 2) add((await tmdb(`/trending/${t}/week`, {}, 6 * 3600)).results || [], 2 - out.length);
      for (let i = 0; i < 6 && out.length < 5; i++) {
        const page = i < 4 ? 1 + Math.floor(Math.random() * (6 + i * 8)) : i - 3;
        add((await tmdb('/discover/' + t, { sort_by: 'vote_count.desc', include_adult: 'false', page }, 7 * DAY)).results || [], i < 4 ? Math.min(3, 5 - out.length) : 5 - out.length);
      }
      return out;
    };
    const [a, b] = await Promise.all([pick('movie'), pick('tv')]), mix = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) { if (a[i]) mix.push(a[i]); if (b[i]) mix.push(b[i]); }
    if (more && !mix.length) { toast('Plus rien de nouveau à proposer pour le moment.'); return; }
    lib.daily = { day: today(), u: more ? lib.daily.u : now(), cards: [...old, ...mix] }; changed();
  })().finally(() => jr.building = null);
}
const HELP = { r: 'Déjà vu', l: 'Pas vu', u: 'Dans ma liste' };
async function vJour(id) {
  if (lib.daily?.day !== today()) {
    view.innerHTML = head('Du jour') + '<p class="mute">Je prépare ta sélection…</p>';
    try { await buildDeck(); } catch (e) { if (id === tick) view.innerHTML = head('Du jour') + empty('Ça ne charge pas', esc(e.message), '<button class="btn main" data-act="retry">Réessayer</button>'); return; }
    if (id !== tick) return;
  }
  drawJour();
}
function drawJour() {
  const cs = lib.daily.cards, left = cs.filter(c => !jourDone(c)), n = cs.length, d = n - left.length, block = cs.slice(Math.floor(Math.max(0, d - (left.length ? 0 : 1)) / 10) * 10).slice(0, 10), bd = block.filter(jourDone).length;
  const top = left[0];
  if (!top) {
    const r = { in: 0, no: 0, plan: 0 }; cs.forEach(c => { const x = get(c.t, c.id); x ? (['done', 'uptodate', 'watch'].includes(state(x)) ? r.in++ : r.plan++) : r.no++; });
    const plan = cs.map(c => get(c.t, c.id)).filter(x => x && state(x) === 'plan');
    view.innerHTML = `<div class="jour">${head('Du jour')}<div class="over"><img class="bob" src="art/o-check.webp" alt=""><h2>C'est fait pour aujourd'hui</h2><p class="mute">Une nouvelle sélection arrive demain.</p><div class="three">${[[r.in, 'déjà vus'], [r.plan, 'dans ma liste'], [r.no, 'pas vus']].map(([a, b]) => `<div><span class="big" data-to="${a}">${a}</span><br><small>${b}</small></div>`).join('')}</div>${plan.length ? `<section><h2>Ajoutés à ta liste</h2><div class="rail">${plan.map(x => card(ofLib(x))).join('')}</div></section>` : ''}<div class="row"><button class="btn main" data-act="moreDeck">Encore 10</button><button class="btn" data-act="undoSwipe"${jr.hist.length ? '' : ' disabled'}>${icon('undo')}Annuler le dernier</button></div></div></div>`;
    countUp(view); reveal(); return;
  }
  const meta = c => [TY[c.t], c.year, genres(c.g, 1)].filter(Boolean).join(', ');
  const face = (c, i) => `<div class="sw" data-k="${c.t}:${c.id}" style="--n:${i};--z:${c.id % 2 ? 2.5 : -2.5};z-index:${9 - i}"${i ? ' aria-hidden="true"' : ''}><div class="in"><div class="face">${c.poster ? `<img src="${esc(img(c.poster, 'w500'))}" alt="${i ? '' : esc(c.title)}" draggable="false">` : `<span class="no">${esc(c.title)}</span>`}</div><div class="face bk"><div><span class="eye">${esc(meta(c))}</span><h3>${esc(c.title)}</h3><p>${esc(c.ov || 'Pas de résumé.')}</p></div>${c.v ? `<span class="mono">★ ${c.v.toFixed(1).replace('.', ',')}</span>` : ''}</div></div><span class="stamp r">${HELP.r}</span><span class="stamp l">${HELP.l}</span><span class="stamp u">${HELP.u}</span></div>`;
  view.innerHTML = `<div class="jour">${head('Du jour', `<span class="mono">${Math.min(bd + 1, block.length)} sur ${block.length}</span>`)}<div class="pips" aria-hidden="true">${block.map(c => `<i class="${jourDone(c) ? 'd' : ''}"></i>`).join('')}</div><div class="deck">${left.slice(0, 4).map(face).join('')}</div><div class="what">${top.f ? '<span class="eye" style="margin-bottom:8px">Retrouvé dans TV Time</span>' : ''}<h2>${esc(top.title)}</h2><p>${esc(meta(top))}</p></div>
    <div class="acts"><button class="n" data-act="swipe" data-v="l"><span>${icon('x')}</span>Pas vu</button><button data-act="undoSwipe"${jr.hist.length ? '' : ' disabled'}><span>${icon('undo')}</span>Annuler</button><button data-act="swipe" data-v="u"><span>${icon('mark')}</span>À voir</button><button class="y" data-act="swipe" data-v="r"><span>${icon('check')}</span>Déjà vu</button></div></div>`;
  const id = tick; ambient(top.poster, () => id === tick);
  const sws = [...view.querySelectorAll('.sw')];
  if (!calm.matches) { // Distribution des cartes à l'arrivée, puis la pile avance d'un cran
    if (jr.dealt !== id) sws.forEach((e, i) => e.animate([{ transform: `translate3d(${i % 2 ? 90 : -90}%,-130%,300px) rotateX(60deg) rotateZ(${i % 2 ? 40 : -40}deg)`, opacity: 0 }, {}], { duration: 950, delay: (sws.length - 1 - i) * 110, easing: EASE, fill: 'backwards' }));
    else sws.forEach((e, i) => e.animate([{ transform: `translate3d(0,${(i + 1) * -15}px,${(i + 1) * -95}px) rotateX(${(i + 1) * 3}deg)`, opacity: i === 3 ? 0 : 1 }, {}], { duration: 480, easing: EASE }));
  }
  jr.dealt = id; grab(sws[0], top);
}
function grab(el, c) {
  let x0, y0, dx = 0, dy = 0, t0, on = false, far = false, last = 0, one;
  const st = { r: $('.stamp.r', el), l: $('.stamp.l', el) };
  const show = () => { el.style.transform = dx ? `translate3d(${dx}px,${dy * .25}px,${Math.min(90, Math.abs(dx) * .5)}px) rotateY(${Math.max(-38, Math.min(38, dx / 5))}deg) rotateZ(${dx / 26}deg)` : ''; el.style.setProperty('--gp', 50 - dx / 2.4); st.r.style.opacity = Math.max(0, Math.min(1, dx / 80)); st.l.style.opacity = Math.max(0, Math.min(1, -dx / 80)); };
  const reset = () => { el.classList.remove('drag'); dx = dy = 0; show(); };
  el.addEventListener('pointerdown', e => { if (e.button) return; on = true; far = false; x0 = e.clientX; y0 = e.clientY; t0 = e.timeStamp; dx = dy = 0; try { el.setPointerCapture(e.pointerId); } catch {} });
  el.addEventListener('pointermove', e => { if (!on) return; dx = e.clientX - x0; dy = e.clientY - y0; if (Math.abs(dx) > 6 || far) { far = true; el.classList.add('drag'); show(); } });
  el.addEventListener('pointercancel', () => { on = false; reset(); });
  el.addEventListener('pointerup', e => {
    if (!on) return; on = false; const v = Math.abs(dx) / Math.max(1, e.timeStamp - t0);
    if (Math.abs(dx) > 95 || (Math.abs(dx) > 35 && v > .55)) return decide(dx > 0 ? 'r' : 'l');
    const tap = !far && Math.abs(dx) < 8 && Math.abs(dy) < 8; reset(); if (!tap) return;
    if (e.timeStamp - last < 320) { clearTimeout(one); last = 0; decide('u'); }
    else { last = e.timeStamp; one = setTimeout(() => el.classList.toggle('more'), 330); }
  });
}
let swiping = false;
function decide(how) {
  const el = $('.sw'); if (!el || swiping) return;
  const k = el.dataset.k, c = lib.daily.cards.find(c => K(c.t, c.id) === k); swiping = true;
  const s = $('.stamp.' + how, el); s.style.opacity = 1;
  const job = commit(c, how); jr.done.set(k, how); jr.hist.push({ c, how, job });
  const from = el.style.transform || 'none', btn = $(`.acts [data-v="${how}"] span`), T = calm.matches ? 1 : how === 'u' ? 720 : 430; el.classList.remove('drag');
  if (how === 'u') { // La carte file se ranger dans « À voir »
    const a = el.getBoundingClientRect(), b = btn.getBoundingClientRect(), x = b.left + b.width / 2 - a.left - a.width / 2, y = b.top + b.height / 2 - a.top - a.height / 2;
    el.animate([{ transform: from }, { transform: 'translate3d(0,-26px,130px) rotateY(0deg)', offset: .35 }, { transform: `translate3d(${x}px,${y}px,0) rotateY(360deg) scale(.08)`, opacity: .9 }], { duration: T, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' }); setTimeout(() => burstAt(btn), T - 90);
  } else {
    const q = how === 'r' ? 1 : -1; el.animate([{ transform: from }, { transform: `translate3d(${q * 150}%,-8%,220px) rotateY(${q * 75}deg) rotateZ(${q * 20}deg)`, opacity: .2 }], { duration: T, easing: 'cubic-bezier(.4,0,.7,.6)', fill: 'forwards' }); if (how === 'r') burstAt(btn);
  }
  setTimeout(() => { swiping = false; if (route()[0] === 'jour') drawJour(); }, T - 10);
  job.then(x => { if (how === 'r' && x?.t === 'tv' && jr.hist.at(-1)?.c === c) toast(`${c.title} : tout vu`, 'Pas tout ?', () => { upto(x.id, x.meta, c); }); })
    .catch(e => { jr.done.delete(k); jr.hist = jr.hist.filter(h => h.c !== c); fail(e); if (route()[0] === 'jour' && !swiping) drawJour(); });
}
async function commit(c, how) {
  const k = K(c.t, c.id);
  if (how === 'l') { lib.skips[k] = [now(), stamp(lib.skips[k]?.[1])]; changed(); return null; }
  const x = await ensure(c.t, c.id, how === 'r' ? 'watch' : 'plan');
  if (how === 'r') { if (c.t === 'movie') { x.seen = 1; touch(x); changed(); } else setEps(x, airedList(x), 1); }
  return x;
}
const stamp = old => Math.max(now(), (old || 0) + 1);

/* ───────── Explorer ───────── */
const nFilters = () => ['genre', 'year', 'country'].filter(k => ui.ex[k] !== '').length + (ui.ex.sort !== 'pop');
function vExplorer() {
  const f = ui.ex;
  view.innerHTML = `${DEMO ? '<p class="demo">Démo : titres et affiches inventés, rien n\'est enregistré.</p>' : ''}<h1 style="margin-bottom:20px">Explorer</h1><div class="head"><div class="search">${icon('explorer')}<input type="search" id="q" value="${esc(f.q)}" placeholder="Série, film, personne" aria-label="Rechercher" autocomplete="off"></div><button class="icon" data-act="filters" aria-label="Filtres">${icon('gear')}<em id="nf"${nFilters() ? '' : ' hidden'}>${nFilters()}</em></button></div>
    ${chips('extype', [['all', 'Tout'], ['tv', 'Séries'], ['movie', 'Films'], ['anime', 'Animés']], f.type)}<div id="res"></div>`;
  results(false);
}
const railsOf = type => {
  const t = today(), tv = type !== 'movie', mv = type === 'all' || type === 'movie', an = { with_genres: 16, with_origin_country: 'JP' };
  const D = (k, q) => () => tmdb('/discover/' + k, { include_adult: 'false', ...q }).then(d => d.results.map(r => norm(r, k)));
  if (type === 'anime') return [['Animés du moment', D('tv', { ...an, sort_by: 'popularity.desc' }), 1], ['Les mieux notés', D('tv', { ...an, sort_by: 'vote_average.desc', 'vote_count.gte': 300 })], ['Nouveautés', D('tv', { ...an, sort_by: 'first_air_date.desc', 'first_air_date.lte': t, 'vote_count.gte': 5 })]];
  return [['Tendances', () => tmdb(`/trending/${type}/week`).then(d => d.results.filter(r => r.media_type !== 'person').map(r => norm(r, type))), 1],
    mv && ['Bientôt au cinéma', D('movie', { sort_by: 'popularity.desc', region: region(), 'primary_release_date.gte': addDays(t, 1), 'primary_release_date.lte': addDays(t, 150) }), 0, 1],
    tv && ['Séries cultes', D('tv', { sort_by: 'vote_count.desc' })],
    type === 'all' && ['Animés', D('tv', { ...an, sort_by: 'popularity.desc' })],
    mv && ['Films les mieux notés', D('movie', { sort_by: 'vote_average.desc', 'vote_count.gte': 3000 })]].filter(Boolean);
};
let resN = 0;
async function results(more) {
  const n = ++resN, f = ui.ex, box = $('#res'); if (!box) return;
  const e = $('#nf'); e.hidden = !nFilters(); e.textContent = nFilters();
  if (!more) { ui.page = 1; ui.got = new Map(); ui.people = []; }
  const oops = e => { if (n === resN && $('#res')) $('#res').innerHTML = empty('Ça ne charge pas', esc(e.message), e.code === 401 ? go('reglages', 'Ouvrir les réglages') : '<button class="btn main" data-act="retry">Réessayer</button>'); };
  if (!f.q.trim() && !nFilters()) {
    ui.rails = railsOf(f.type).map(r => ({ h: r[0], go: r[1], big: r[2], date: r[3], l: null })); drawResults();
    await Promise.all(ui.rails.map(async r => { try { r.l = await r.go(); } catch (e) { r.l = []; r.err = e; } if (n === resN) { drawResults(); reveal($('#res') || view); } }));
    if (n === resN && ui.rails.every(r => r.err)) oops(ui.rails[0].err);
    return;
  }
  ui.rails = null;
  try {
    let list = [], pages = 1;
    if (f.q.trim()) {
      const d = await tmdb('/search/multi', { query: f.q.trim(), page: ui.page, include_adult: 'false' }); pages = d.total_pages;
      if (n !== resN) return;
      if (!more) ui.people = f.type === 'all' ? d.results.filter(r => r.media_type === 'person').slice(0, 8) : [];
      list = d.results.filter(r => r.media_type !== 'person' && (f.type === 'all' || (f.type === 'anime' ? r.genre_ids?.includes(16) && r.original_language === 'ja' : r.media_type === f.type))).map(r => norm(r));
    } else {
      const g = f.genre === '' ? null : GENRES[f.genre], kinds = f.type === 'all' ? ['tv', 'movie'] : [f.type === 'anime' ? 'tv' : f.type];
      const rs = await Promise.all(kinds.map(async t => {
        const gid = g && g[t === 'tv' ? 1 : 2]; if (g && !gid) return [];
        const dk = t === 'tv' ? 'first_air_date' : 'primary_release_date', gs = [f.type === 'anime' && 16, gid].filter(Boolean);
        const q = { page: ui.page, include_adult: 'false', sort_by: { pop: 'popularity.desc', note: 'vote_average.desc', new: dk + '.desc' }[f.sort], 'vote_count.gte': f.sort === 'note' ? 200 : f.sort === 'new' ? 5 : 0 };
        if (gs.length) q.with_genres = [...new Set(gs)].join(','); if (f.year) q[t === 'tv' ? 'first_air_date_year' : 'primary_release_year'] = f.year;
        if (f.sort === 'new') q[dk + '.lte'] = today();
        const c = f.type === 'anime' ? 'JP' : f.country; if (c) q.with_origin_country = c;
        const d = await tmdb('/discover/' + t, q); pages = Math.max(pages, d.total_pages); return d.results.map(r => norm(r, t));
      }));
      for (let i = 0; i < Math.max(...rs.map(r => r.length)); i++) rs.forEach(r => r[i] && list.push(r[i]));
    }
    if (n !== resN || !$('#res')) return;
    list.forEach(r => ui.got.set(K(r.t, r.id), r)); ui.more = ui.page < pages; drawResults(); reveal($('#res'));
  } catch (e) { oops(e); }
}
function resRow(r) {
  const x = get(r.t, r.id), s = x && state(x), p = x?.t === 'tv' && progress(x);
  return `<div class="res"><a href="#${r.t}-${r.id}" tabindex="-1" aria-hidden="true">${ph(r.poster, '', '', 'w185')}</a><a href="#${r.t}-${r.id}"><h3>${esc(r.title)}${r.year ? ` <span class="y mono">${esc(r.year)}</span>` : ''}</h3><p><span class="ty">${TY[r.t]}</span> ${esc(genres(r.g))}</p><p>${r.v ? `<span class="star">${r.v.toFixed(1).replace('.', ',')}</span>` : ''}${s ? `${r.v ? ' · ' : ''}${s === 'plan' ? 'dans ta liste' : s === 'watch' && p?.last ? `vu jusqu'à S${p.last[0]} É${p.last[1]}` : LABEL[s].toLowerCase()}` : ''}</p></a><button class="add${x ? ' on' : ''}" data-act="add" data-t="${r.t}" data-id="${r.id}" aria-pressed="${!!x}" aria-label="${x ? 'Dans ta bibliothèque' : 'Ajouter à ma liste'} : ${esc(r.title)}">${icon(x ? 'check' : 'plus')}</button></div>`;
}
function drawResults() {
  const box = $('#res'); if (!box) return;
  if (ui.rails) {
    const sc = [...box.querySelectorAll('.rail')].map(r => r.scrollLeft);
    box.innerHTML = ui.rails.map(r => r.l && !r.l.length ? '' : `<section><h2>${r.h}</h2><div class="rail${r.big ? ' big' : ''}">${r.l ? r.l.filter(c => c.poster).map(c => card(c, r.date && c.date ? fdate(c.date, { day: 'numeric', month: 'short' }) : '')).join('') : '<div class="card"><div class="ph"></div></div>'.repeat(6)}</div></section>`).join('');
    box.querySelectorAll('.rail').forEach((r, i) => r.scrollLeft = sc[i] || 0); return;
  }
  const l = [...(ui.got || []).values()];
  box.innerHTML = (ui.people?.length ? `<section><h2>Personnes</h2><div class="rail people">${ui.people.map(p => `<a class="card" href="#person-${p.id}">${ph(p.profile_path, '', '', 'w185')}<b>${esc(p.name)}</b></a>`).join('')}</div></section>` : '') +
    (l.length ? `<section class="list">${l.map(resRow).join('')}</section>` : ui.people?.length ? '' : empty('Aucun résultat', ui.ex.q ? 'Essaie le titre original ou une autre orthographe.' : 'Enlève un filtre pour élargir.')) +
    (ui.more ? '<button class="btn" data-act="more">Voir plus</button>' : '');
}

/* ───────── Profil : photo et pseudo ───────── */
const me = () => lib.profile || { name: '', photo: '', u: 0 };
const avatar = (p = me()) => `<span class="ava">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : p.name ? esc([...p.name][0].toUpperCase()) : icon('moi')}</span>`;
const navMe = () => { const a = $('nav a[href="#moi"]'); if (a) a.innerHTML = (me().photo ? avatar() : icon('moi')) + 'Moi'; };
// La photo est recadrée au carré et réduite, pour rester légère dans la synchro.
const shrink = file => new Promise((ok, ko) => {
  const i = new Image(), u = URL.createObjectURL(file); i.onerror = () => { URL.revokeObjectURL(u); ko(Error("Cette image n'est pas lisible. Essaie en JPG ou en PNG.")); };
  i.onload = () => { const c = document.createElement('canvas'), m = Math.min(i.naturalWidth, i.naturalHeight); c.width = c.height = 320; const g = c.getContext('2d'); g.fillStyle = '#131322'; g.fillRect(0, 0, 320, 320); g.drawImage(i, (i.naturalWidth - m) / 2, (i.naturalHeight - m) / 2, m, m, 0, 0, 320, 320); URL.revokeObjectURL(u); ok(c.toDataURL('image/jpeg', .85)); };
  i.src = u;
});
function editProfile() {
  let photo = me().photo;
  sheet(`<h2>Mon profil</h2><form class="stack"><div class="pava"><button type="button" id="pp" aria-label="Choisir une photo"></button><div class="row"><button type="button" class="btn" id="pc">Choisir une photo</button><button type="button" class="btn bad" id="px">Enlever</button></div></div><input type="file" id="pf" accept="image/*" hidden><label class="f">Pseudo<input type="text" id="pn" maxlength="24" autocomplete="nickname" value="${esc(me().name)}"></label><button class="btn main">Enregistrer</button></form>`);
  const draw = () => { $('#pp').innerHTML = avatar({ name: $('#pn').value.trim(), photo }); $('#px').hidden = !photo; $('#pc').textContent = photo ? 'Changer la photo' : 'Choisir une photo'; }; draw();
  $('#pp').onclick = $('#pc').onclick = () => $('#pf').click(); $('#px').onclick = () => { photo = ''; draw(); }; $('#pn').oninput = draw;
  $('#pf').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { photo = await shrink(f); if ($('#pp')) draw(); } catch (er) { fail(er); } };
  $('form', dlg).onsubmit = e => { e.preventDefault(); lib.profile = { name: $('#pn').value.trim(), photo, u: stamp(me().u) }; changed(); dlg.close(); navMe(); render(true); toast('Profil enregistré'); };
}

/* ───────── Moi ───────── */
function numbers() {
  const all = live(), nd = new Date(), m0 = nd.getFullYear() * 12 + nd.getMonth() - 11, mo = Array(12).fill(0), g = {}, c = {}; let eps = 0, min = 0, unk = 0, tv = 0, mv = 0;
  const when = t => { if (t === 1) return unk++; const d = new Date(t * 1000), i = d.getFullYear() * 12 + d.getMonth() - m0; if (i >= 0 && i < 12) mo[i]++; };
  for (const x of all) {
    let n = 0;
    if (x.t === 'tv') { for (const k in x.eps) if (x.eps[k][0]) { n++; when(x.eps[k][0]); } eps += n; min += n * x.meta.rt; if (n) tv++; }
    else if (x.seen) { when(x.seen); min += x.meta.rt; mv++; }
    if (n || x.seen) { new Set(x.meta.g.map(i => GNAME[i]).filter(Boolean)).forEach(i => g[i] = (g[i] || 0) + 1); x.meta.c.forEach(i => c[i] = (c[i] || 0) + 1); }
  }
  const h = Math.round(min / 60);
  return { tv, mv, eps, mo, m0, g, c, unk, time: h >= 48 ? Math.round(h / 24) : h, unit: h >= 48 ? 'jours' : 'heures' };
}
const fan = l => `<div class="fan">${[2, 1, 0].map(i => l[i] ? ph(l[i].meta.poster, '', '', 'w185') : '<div class="ph"></div>').join('')}</div>`;
const inList = k => live().filter(x => k === 'fav' ? x.fav : x.lists.includes(k));
function vMoi() {
  const s = numbers(), f = ui.mo;
  view.innerHTML = head(`<button class="meh" data-act="profile" aria-label="Modifier mon profil">${avatar()}<span${me().name.length > 11 ? ' class="lg"' : ''}>${esc(me().name || 'Moi')}</span></button>`, `<a class="icon" href="#reglages" aria-label="Réglages">${icon('gear')}</a>`) +
    `<div class="nums">${[[s.tv, 'séries'], [s.mv, 'films'], [s.eps, 'épisodes'], [s.time, s.unit + ' de visionnage']].map(([n, l]) => `<div><b data-to="${n}">${n.toLocaleString('fr-FR')}</b><small>${l}</small></div>`).join('')}</div>` +
    tabs('motab', [['tv', 'Séries'], ['movie', 'Films'], ['lists', 'Listes'], ['stats', 'Stats']], f.tab) + '<div id="mo"></div>';
  countUp(view); drawMoi(s);
}
function drawMoi(s) { fillMoi(s); reveal($('#mo')); }
function fillMoi(s) {
  const f = ui.mo, box = $('#mo');
  if (f.tab === 'stats') {
    s ||= numbers(); const top = Math.max(1, ...s.mo), bars = (o, name = i => i) => { const l = Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 6), m = l[0]?.[1] || 1; return l.map(([k, n]) => `<div class="bar"><span>${esc(name(k))}</span>${line(n, m)}<em>${n}</em></div>`).join(''); };
    if (!s.tv && !s.mv) return box.innerHTML = empty('Pas encore de chiffres', 'Coche tes premiers épisodes ou films et tout se remplit ici.', go('jour', 'Swiper ma sélection'));
    const best = live().filter(x => x.rate >= 8).sort((a, b) => b.rate - a.rate).slice(0, 15);
    box.innerHTML = `<section><h2 style="margin-bottom:18px">12 derniers mois</h2><div class="months">${s.mo.map((n, i) => `<div class="${i === 11 ? 'cur' : ''}">${n || ''}<i style="--i:${i};height:${Math.round(n / top * 140)}px"></i><span>${'JFMAMJJASOND'[(s.m0 + i) % 12]}</span></div>`).join('')}</div>${s.unk ? `<p style="margin-top:10px"><small>Sans compter ${plur(s.unk, 'visionnage')} à une date inconnue.</small></p>` : ''}</section><div class="two"><section><h2>Tes genres</h2>${bars(s.g)}</section><section><h2>Tes pays</h2>${bars(s.c, cname)}</section></div>${best.length ? `<section><h2>Tes mieux notés</h2><div class="rail">${best.map(x => card(ofLib(x), x.rate + '/10')).join('')}</div></section>` : ''}`;
    return;
  }
  if (f.tab === 'lists') {
    const ls = [['fav', { name: 'Favoris' }], ...Object.entries(lib.lists).filter(([, l]) => !l.del)];
    if (f.list && ls.some(l => l[0] === f.list)) {
      const l = inList(f.list);
      return box.innerHTML = `<div class="head"><h2>${esc(ls.find(i => i[0] === f.list)[1].name)}</h2><button class="btn" data-act="openlist" data-v="">Toutes les listes</button></div>` + (l.length ? `<div class="grid">${l.map(x => card(ofLib(x))).join('')}</div>` : empty('Liste vide', 'Ajoute des titres depuis leur fiche, avec le bouton « Listes ».'));
    }
    return box.innerHTML = `<div class="cols2">${ls.map(([k, l]) => { const i = inList(k); return `<button class="coll" data-act="openlist" data-v="${esc(k)}">${fan(i)}<b>${esc(l.name)}</b><small>${plur(i.length, 'titre')}</small></button>`; }).join('')}</div>`;
  }
  const S = f.tab === 'tv' ? [['all', 'Toutes'], ['watch', 'En cours'], ['uptodate', 'À jour'], ['done', 'Terminées'], ['plan', 'À voir'], ['pause', 'En pause'], ['drop', 'Abandonnées']] : [['all', 'Tous'], ['done', 'Vus'], ['plan', 'À voir']];
  if (!S.some(i => i[0] === f.st)) f.st = 'all';
  box.innerHTML = `<div class="head"><div class="search">${icon('explorer')}<input type="search" id="bq" value="${esc(f.q)}" placeholder="Est-ce que je l'ai déjà vu ?" aria-label="Chercher dans ma bibliothèque" autocomplete="off"></div><button class="icon" data-act="sort" aria-label="Trier">${icon('sort')}</button></div>${chips('bist', S, f.st)}<div id="bres"></div>`;
  drawGrid();
}
function drawGrid() {
  const f = ui.mo, q = fold(f.q.trim()), act = x => x.t === 'tv' ? progress(x).act : x.seen > 1 ? x.seen : x.added;
  // Une recherche regarde partout : séries et films, tous statuts.
  const l = live().filter(x => q ? fold(x.meta.title).includes(q) || fold(x.meta.orig).includes(q) : x.t === f.tab && (f.st === 'all' || state(x) === f.st));
  l.sort({ recent: (a, b) => act(b) - act(a), title: (a, b) => a.meta.title.localeCompare(b.meta.title, 'fr'), rate: (a, b) => b.rate - a.rate, year: (a, b) => (b.meta.date || '').localeCompare(a.meta.date || '') }[f.sort]);
  $('#bres').innerHTML = l.length ? (q ? `<div class="list">${l.map(x => resRow(ofLib(x))).join('')}</div>` : `<div class="grid">${l.map(x => card(ofLib(x))).join('')}</div>`) : q ? empty('Pas dans ta bibliothèque', `Aucun titre ne ressemble à « ${esc(f.q)} ».`, '<button class="btn main" data-act="lookup">Chercher dans le catalogue</button>') : empty('Rien ici', 'Remplis ta bibliothèque en swipant ta sélection du jour.', go('jour', 'Swiper'));
}

/* ───────── Fiche ───────── */
const MOODS = ['😂 Drôle', '😍 J\'adore', '😭 Émue', '😱 Stressée', '🤯 Retournée', '🥰 Doudou', '😴 Ennuyée', '😡 Énervée'];
let cur = null;
const back = () => `<button class="back" data-act="back" aria-label="Retour">${icon('back')}</button>`;
async function vFiche(id, t, mid, keep) {
  if (!keep) { ui.open = new Set(); view.innerHTML = back() + '<p class="mute" style="padding-top:70px">Chargement…</p>'; }
  let d;
  try { d = await details(t, mid); }
  catch (e) {
    if (id !== tick) return; const x = get(t, mid);
    return view.innerHTML = back() + `<div style="padding-top:60px">${empty(esc(x?.meta.title || 'Fiche indisponible'), esc(e.message) + (x ? ' Ton suivi, lui, est bien enregistré.' : ''), '<button class="btn main" data-act="retry">Réessayer</button>')}</div>`;
  }
  if (!d.overview && !DEMO) try { const en = await tmdb(`/${t}/${mid}`, { language: 'en-US' }, 30 * DAY); d = { ...d, overview: en.overview }; } catch {}
  if (id !== tick) return;
  cur = { t, id: +mid, d }; const x0 = get(t, mid); if (x0) x0.meta = metaOf(t, d);
  ambient(d.poster_path, () => id === tick); drawFiche(); if (!keep) { land(); reveal(); }
}
function drawFiche() {
  const { t, id, d } = cur, x = get(t, id), tv = t === 'tv', m = metaOf(t, d), p = tv ? progress(x || { eps: {}, meta: m }) : null, s = x && state(x, p);
  const cast = (tv ? d.aggregate_credits : d.credits)?.cast?.slice(0, 15) || [], pv = d['watch/providers']?.results?.[region()], flat = [...(pv?.flatrate || []), ...(pv?.free || []), ...(pv?.ads || [])].filter((a, i, l) => l.findIndex(b => b.provider_id === a.provider_id) === i);
  const vid = d.videos?.results?.filter(v => v.site === 'YouTube' && v.type === 'Trailer'), tr = vid?.find(v => v.iso_639_1 === 'fr') || vid?.[0], recs = (d.recommendations?.results || []).filter(r => r.poster_path).slice(0, 12);
  const who = tv ? (d.created_by || []).map(c => c.name) : (d.credits?.crew || []).filter(c => c.job === 'Director').map(c => c.name), seen = s === 'done' || s === 'uptodate';
  const facts = [m.date.slice(0, 4), tv ? plur(p.ss.length, 'saison') : m.rt ? `${Math.floor(m.rt / 60)} h ${String(m.rt % 60).padStart(2, '0')}` : '', who[0]].filter(Boolean);
  const q = (a, ic, l, on, v = '') => `<button data-act="${a}"${v && ` data-v="${v}"`} aria-pressed="${!!on}"><span>${icon(ic)}</span>${l}</button>`;
  const cta = tv ? (x && p.seen && p.next ? ['ctaEp', `J'ai vu S${p.next[0]} É${p.next[1]}`] : !x ? ['plan', 'Ajouter à ma liste'] : s === 'plan' && p.next ? ['ctaEp', `Commencer : j'ai vu S${p.next[0]} É${p.next[1]}`] : null) : !x ? ['plan', 'Ajouter à ma liste'] : !x.seen && m.out <= today() ? ['seenAll', "Je l'ai vu"] : null;
  const box = (k, l, html, w) => `<button class="box${w ? ' w' : ''}" data-act="${k}"><small>${l}</small>${html}</button>`, ask = l => `<b class="mute">${l}</b>`;
  const face = x?.char && cast.find(c => (c.roles?.[0]?.character || c.character) === x.char);
  const tall = d.images?.posters?.[0]?.file_path || m.poster; // affiche sans texte si elle existe
  view.innerHTML = `${back()}<div class="hero"><div class="px">${tall ? `<img class="tall" src="${esc(img(tall, 'w780'))}" alt="">` : ''}${d.backdrop_path || m.poster ? `<img class="wide" src="${esc(img(d.backdrop_path || m.poster, 'w1280'))}" alt="">` : ''}</div></div>
  <div class="fiche"><div class="idc">${ph(m.poster, m.title, '', 'w500', ' tilt')}<div><h1>${words(m.title)}</h1><p class="facts mono">${facts.map(f => `<span>${esc(f)}</span>`).join('')}${m.v ? `<span class="star">${m.v.toFixed(1).replace('.', ',')}</span>` : ''}</p><div class="tags">${s ? `<span class="s">${LABEL[s]}</span>` : ''}${genres(m.g, 3).split(', ').filter(Boolean).map(g => `<span>${esc(g)}</span>`).join('')}</div></div></div>
  <div class="quick">${q('plan', 'mark', 'À voir', s === 'plan')}${!tv || p.aired ? q('seenAll', 'check', 'Déjà vu', seen) : ''}${tv && p.aired ? q('upto', 'flag', "J'en suis à", 0) : ''}${q('fav', 'heart', 'Favori', x?.fav)}${q('plus', 'dots', 'Plus', 0)}</div>
  ${cta ? `<button class="cta" data-act="${cta[0]}">${esc(cta[1])}</button>` : ''}
  <div class="two"><div>
    ${tv && p.last ? `<section class="recap" id="recap"><div class="txt"><span class="eye">Tu t'es arrêtée là, ${ago(p.act)}</span><h3>S${p.last[0]} É${p.last[1]}</h3></div></section>` : ''}
    <section><p>${esc(d.overview || 'Pas de synopsis pour ce titre.')}</p>${tr ? `<p style="margin-top:14px"><a class="btn" href="https://www.youtube.com/watch?v=${encodeURIComponent(tr.key)}" target="_blank" rel="noopener">${icon('play')}Bande-annonce</a></p>` : ''}</section>
    ${tv ? `<section><h2>Épisodes</h2>${p.ss.map(s => { const n = seenIn(x, s); return `<div class="season"><button data-act="season" data-n="${s.n}" aria-expanded="${ui.open.has(s.n)}"><h3>Saison ${s.n}</h3><small class="mono">${s.aired ? `${n}/${s.count}` : 'Bientôt'}</small>${line(n, s.count)}</button><div class="eps" id="s${s.n}"${ui.open.has(s.n) ? '' : ' hidden'}></div></div>`; }).join('') || '<p class="mute">Aucun épisode annoncé.</p>'}</section>` : ''}
  </div><div>
    ${x && (seen || p?.seen || x.rate) ? `<section><h2>Mon avis</h2><div class="bento">${box('rate', 'Ma note', x.rate ? `<span class="big">${x.rate}</span><span class="mono"> /10</span>` : ask('Noter'))}${box('mood', 'Mon humeur', x.mood?.length ? `<div class="mood">${x.mood.map(i => `<span>${esc(i)}</span>`).join('')}</div>` : ask('Choisir'))}${cast.length ? box('char', 'Perso préféré', x.char ? `<div class="who">${ph(face?.profile_path, '', '', 'w185')}${esc(x.char)}</div>` : ask('Choisir'), 1) : ''}<div class="w" style="grid-column:1/-1"><textarea id="note" placeholder="Ce que j'en ai pensé" aria-label="Mon avis" style="border-radius:22px;padding:16px">${esc(x.note)}</textarea></div>${!tv && x.seen ? `<label class="f w" style="grid-column:1/-1">Vu le${x.seen === 1 ? ' (date inconnue)' : ''}<input type="date" id="seen" max="${today()}" value="${x.seen > 1 ? iso(new Date(x.seen * 1000)) : ''}"></label>` : ''}</div></section>` : ''}
    <section><h2>Où regarder</h2>${flat.length ? `<div class="prov">${flat.map(v => `<span>${v.logo_path ? `<img src="${esc(img(v.logo_path, 'w92'))}" alt="">` : ''}${esc(v.provider_name)}</span>`).join('')}</div>` : `<p class="mute">Aucun abonnement connu pour ce pays : ${esc(cname(region()))}.</p>`}<p style="margin-top:8px"><small>Données JustWatch</small></p></section>
    ${cast.length ? `<section><h2>Distribution</h2><div class="rail people">${cast.map(c => `<a class="card" href="#person-${c.id}">${ph(c.profile_path, c.name.split(' ').map(w => w[0]).join(''), '', 'w185')}<b>${esc(c.name)}</b><small>${esc(c.roles?.[0]?.character || c.character || '')}</small></a>`).join('')}</div></section>` : ''}
  </div></div>
  ${recs.length ? `<section><h2>Dans le même esprit</h2><div class="rail">${recs.map(r => card(norm(r, t))).join('')}</div></section>` : ''}</div>`;
  ui.open.forEach(n => drawSeason(n));
  if (p?.last) season(id, p.last[0], 7 * DAY).then(s => {
    const e = s.episodes?.find(e => e.episode_number === p.last[1]), el = $('#recap');
    if (e && el && cur.id === id) el.innerHTML = `${e.still_path ? `<div class="still"><img src="${esc(img(e.still_path, 'w780'))}" alt=""></div>` : ''}<div class="txt"><span class="eye">Tu t'es arrêtée là, ${ago(p.act)}</span><h3>S${p.last[0]} É${p.last[1]}${e.name ? ' · ' + esc(e.name) : ''}</h3>${e.overview ? `<p>${esc(e.overview)}</p>` : ''}</div>`;
  }).catch(() => {});
}
const seenIn = (x, s) => { let n = 0; if (x) for (let e = s.first; e < s.first + s.count; e++) n += isSeen(x, s.n, e); return n; };
async function drawSeason(n) {
  const { id } = cur, box = $('#s' + n); if (!box) return;
  if (!box.children.length) box.innerHTML = '<p class="mute">Chargement…</p>';
  try {
    const d = await season(id, n), x = get('tv', id), t = today(); if (cur.id !== id || !$('#s' + n)) return;
    const eps = d.episodes || [], out = e => e.air_date && e.air_date <= t, left = eps.filter(e => out(e) && !isSeen(x, n, e.episode_number)).length;
    $('#s' + n).innerHTML = `<div class="row">${left ? `<button class="btn" data-act="allseason" data-n="${n}">Cocher toute la saison</button>` : ''}${eps.some(e => isSeen(x, n, e.episode_number)) ? `<button class="btn" data-act="noseason" data-n="${n}">Décocher toute la saison</button>` : ''}</div>` + eps.map(e => {
      const on = isSeen(x, n, e.episode_number);
      return `<div class="ep"><button data-act="syn" aria-expanded="false"><b>${e.episode_number}. ${esc(e.name || 'Épisode ' + e.episode_number)}</b><small>${[e.air_date ? fdate(e.air_date) : 'Date à venir', e.runtime ? e.runtime + ' min' : ''].filter(Boolean).join(' · ')}</small><p hidden>${esc(e.overview || 'Pas de résumé.')}</p></button><button class="tick${on ? ' on' : ''}" data-act="ep" data-id="${id}" data-s="${n}" data-e="${e.episode_number}" aria-pressed="${on}" aria-label="Épisode ${e.episode_number}"${on || out(e) ? '' : ' disabled'}>${icon('check')}</button></div>`;
    }).join('');
  } catch (e) { if ($('#s' + n)) $('#s' + n).innerHTML = `<p class="mute">${esc(e.message)}</p>`; }
}
async function vPerson(id, pid) {
  view.innerHTML = back() + '<p class="mute" style="padding-top:70px">Chargement…</p>';
  try {
    const d = await tmdb('/person/' + pid, { append_to_response: 'combined_credits' }, 7 * DAY); if (id !== tick) return;
    const m = new Map(); [...(d.combined_credits?.cast || []), ...(d.combined_credits?.crew || []).filter(c => ['Director', 'Creator'].includes(c.job))].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).forEach(r => m.set(K(r.media_type, r.id), norm(r)));
    const l = [...m.values()], seen = l.filter(r => { const x = get(r.t, r.id); return x && ['done', 'uptodate', 'watch', 'pause'].includes(state(x)); });
    view.innerHTML = back() + `<div style="padding-top:66px"><div class="head"><h1>${esc(d.name)}</h1></div>${seen.length ? `<section><h2>Dans ce que tu as vu</h2><div class="rail">${seen.map(r => card(r)).join('')}</div></section>` : ''}<section><h2>Filmographie</h2><div class="grid">${l.slice(0, 60).map(r => card(r)).join('')}</div></section></div>`;
  } catch (e) { if (id === tick) view.innerHTML = back() + `<div style="padding-top:60px">${empty('Ça ne charge pas', esc(e.message), '<button class="btn main" data-act="retry">Réessayer</button>')}</div>`; }
}

/* ───────── Réglages et premier lancement ───────── */
const KEYHELP = `<ol><li>Crée un compte gratuit sur <a class="l" href="https://www.themoviedb.org/signup" target="_blank" rel="noopener">themoviedb.org</a>.</li><li>Ouvre <a class="l" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">Paramètres, API</a> et demande une clé d'usage personnel.</li><li>Copie la « clé d'API » et colle-la ici.</li></ol>`;
function vWelcome() {
  view.innerHTML = `<div class="welcome"><img class="bob" src="art/o-stack.webp" alt=""><h1>NextSeen</h1><p style="font-size:20px">Tes séries et tes films, là où tu les as laissés.</p>
    <div class="panel" style="margin-top:30px"><section class="box"><h2>Brancher le catalogue</h2>${KEYHELP}<label class="f">Clé TMDB<input type="password" id="key" autocomplete="off"></label><div class="row"><button class="btn main" data-act="savekey">Commencer</button><button class="btn" data-act="demo">Voir la démo</button></div></section>
    <section class="box"><h2>Déjà installée ailleurs ?</h2><p class="mute">Sur l'autre appareil, ouvre les réglages, copie le code de liaison et colle-le ici.</p><label class="f">Code de liaison<input type="password" id="link" autocomplete="off"></label><div><button class="btn" data-act="uselink">Relier cet appareil</button></div></section></div></div>`;
}
function vReglages() {
  const on = canSync(), t = +ls.get('synced');
  view.innerHTML = `${back()}<div class="head" style="padding-top:60px"><h1>Réglages</h1></div><div class="panel">
  ${DEMO ? '<section class="box"><h2>Tu es dans la démo</h2><p class="mute">La clé du catalogue, la synchro entre appareils et les sauvegardes se règlent ici, dans ton appli installée.</p></section>' : `
  <section class="box"><h2>Synchro entre appareils</h2>${on ? `<p>${syncErr ? esc(syncErr) : t ? 'Synchronisée ' + (now() - t < DAY ? 'à ' + new Date(t * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ago(t)) : 'Synchro en cours…'}<br><small>Dépôt ${esc(ls.get('repo'))}. Chaque synchro y laisse une version, tu peux donc revenir en arrière.</small></p><div class="row"><button class="btn main" data-act="sync">Synchroniser</button><button class="btn" data-act="copylink">Copier le code de liaison</button><button class="btn" data-act="unsync">Déconnecter</button></div><p><small>Le code de liaison contient tes clés d'accès : ne le partage avec personne.</small></p>`
      : `<ol><li>Sur GitHub, <a class="l" href="https://github.com/new" target="_blank" rel="noopener">crée un dépôt</a> réglé sur « Private », par exemple « nextseen-data ».</li><li>Crée une <a class="l" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">clé d'accès</a> limitée à ce seul dépôt (« Only select repositories »), avec la permission « Contents » sur « Read and write ».</li><li>Colle les deux ici. Sur tes autres appareils, il suffira du code de liaison.</li></ol>
    <label class="f">Dépôt<input type="text" id="repo" placeholder="ton-pseudo/nextseen-data" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off"></label><label class="f">Clé d'accès GitHub<input type="password" id="gh" autocomplete="off"></label><div><button class="btn main" data-act="savesync">Activer la synchro</button></div>`}</section>
  <section class="box"><h2>Importer mon historique</h2><p class="mute">Un fichier Netflix, Trakt ou TV Time, en CSV ou en ZIP, tel quel. Les épisodes et films vus s'ajoutent à ta bibliothèque, sans rien effacer.</p><div><button class="btn main" data-act="history">Choisir le fichier</button><input type="file" id="hist" accept=".zip,.csv,.json,application/zip,text/csv,application/json" hidden></div></section>
  <section class="box"><h2>Sauvegarde</h2><p class="mute">Un fichier avec toute ta bibliothèque : ${plur(live().length, 'titre')}, épisodes, notes et avis.</p><div class="row"><button class="btn" data-act="export">Exporter</button><button class="btn" data-act="import">Importer</button><input type="file" id="file" accept=".json,application/json" hidden></div></section>
  <section class="box"><h2>Clé TMDB</h2><label class="f">Remplacer la clé<input type="password" id="key" placeholder="Une clé est enregistrée" autocomplete="off"></label><div><button class="btn" data-act="savekey">Enregistrer</button></div></section>`}
  ${typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission ? '<section class="box"><h2>Relief</h2><p class="mute">Le décor et les affiches suivent l\'inclinaison de ton téléphone.</p><div><button class="btn" data-act="gyro">Activer</button></div></section>' : ''}
  <section class="box"><h2>Mon profil</h2><div class="who">${avatar()}<span>${esc(me().name || 'Pas encore de pseudo')}</span></div><div><button class="btn" data-act="profile">Modifier</button></div></section>
  <section class="box"><h2>Quand je coche un épisode</h2><label class="f">Cocher aussi ceux d'avant<select id="prev">${opt('tout', 'Oui, dans toute la série', prevMode())}${opt('saison', 'Oui, dans la même saison', prevMode())}${opt('non', 'Non, seulement celui-là', prevMode())}</select></label></section>
  <section class="box"><h2>Où regarder</h2><label class="f">Pays<select id="region">${['FR', 'MA', 'BE', 'CH', 'CA', 'ES', 'GB', 'US'].map(c => opt(c, cname(c), region())).join('')}</select></label></section>
  <p><small>This product uses the TMDB API but is not endorsed or certified by TMDB. Disponibilités fournies par JustWatch.</small></p></div>`;
}

/* ───────── Navigation ───────── */
const TABS = [['accueil', 'Accueil'], ['jour', 'Du jour'], ['explorer', 'Explorer'], ['moi', 'Moi']];
const route = () => { const h = location.hash.slice(1), m = h.match(/^(tv|movie|person)-(\d+)$/); return m ? [m[1], m[2]] : [[...TABS.map(t => t[0]), 'reglages'].includes(h) ? h : 'accueil']; };
let hasDot = false, lastTab = 'accueil', depth = 0;
const dot = v => { hasDot = !!v; $('nav a[href="#accueil"]')?.classList.toggle('dot', hasDot); };
const scrolls = {}; let shown = '';
function render(keep) {
  const id = ++tick, [r, a] = route(), ready = DEMO || ls.get('tmdb'), b = document.body.classList;
  if (TABS.some(t => t[0] === r)) lastTab = r;
  b.toggle('bare', !ready); b.toggle('fiche-on', r === 'tv' || r === 'movie');
  const nv = $('nav'); if (!nv.children.length) nv.innerHTML = '<span class="ind"></span>' + TABS.map(([k, l]) => `<a href="#${k}">${icon(k)}${l}</a>`).join('');
  navMe();
  TABS.forEach(([k], i) => { const a = nv.children[i + 1]; if (k === lastTab) { a.setAttribute('aria-current', 'page'); nv.children[0].style.transform = `translateX(${i * 100}%)`; } else a.removeAttribute('aria-current'); });
  if (!['accueil', 'jour', 'tv', 'movie'].includes(r)) root.style.setProperty('--h', 262);
  if (!ready) return vWelcome();
  const y = scrollY;
  ({ accueil: vAccueil, jour: vJour, explorer: vExplorer, moi: vMoi, reglages: vReglages, tv: i => vFiche(i, 'tv', a, keep), movie: i => vFiche(i, 'movie', a, keep), person: i => vPerson(i, a) })[r](id);
  if (keep) scrollTo(0, y); else if (r !== 'jour') reveal();
}
// Rendu « doux » après une synchro : jamais pendant que tu écris, swipes ou qu'une boîte est ouverte.
function soft() {
  const f = document.activeElement; if (dlg.open || swiping || $('.sw.drag') || (f && /INPUT|TEXTAREA|SELECT/.test(f.tagName))) return;
  const [r] = route(); if (r === 'explorer') return drawResults(); if (r === 'person') return; if (r === 'tv' || r === 'movie') { if (cur && $('.fiche')) keepY(drawFiche); return; }
  render(true);
}
const keepY = fn => { const y = scrollY; fn(); scrollTo(0, y); };
const paint = () => { const [r] = route(); r === 'tv' || r === 'movie' ? cur && keepY(drawFiche) : r === 'explorer' ? drawResults() : r === 'moi' ? ($('#bres') ? keepY(drawGrid) : render(true)) : render(true); };
addEventListener('hashchange', () => {
  scrolls[shown] = ui.y || 0; shown = location.hash; depth++;
  $('#toast').hidden = true; if (dlg.open) dlg.close(); render(); const y = scrolls[shown] || 0; ui.y = y;
  scrollTo(0, 0); if (y) { let n = 0; const t = setInterval(() => { scrollTo(0, y); if (Math.abs(scrollY - y) < 4 || ++n > 12) clearInterval(t); }, 60); }
});
addEventListener('scroll', () => { ui.y = scrollY; const h = $('.hero .px'); if (h && scrollY < 900) h.style.setProperty('--sy', Math.max(0, scrollY)); }, { passive: true });

/* ───────── Actions ───────── */
const undo = (x, list) => { const old = list.map(([s, e]) => [s, e, x.eps[s + '.' + e]?.[0] || 0]); return () => { old.forEach(([s, e, v]) => setEps(x, [[s, e]], v)); paint(); }; };
function tickEp(x, s, e) { const u = undo(x, [[s, e]]); setEps(x, [[s, e]], now()); paint(); toast(`S${s} É${e} coché`, 'Annuler', u); }
/* « J'en suis à » : coche tout jusque-là, décoche la suite */
function upto(id, meta, fromSwipe) {
  const ss = seasonsOf(meta).filter(s => s.aired), x0 = get('tv', id), p = x0 && progress(x0), s0 = p?.last?.[0] || ss[0].n;
  const es = n => { const s = ss.find(s => s.n === +n); return Array.from({ length: s.aired }, (_, i) => opt(s.first + i, 'Épisode ' + (s.first + i), p?.last?.[0] === s.n ? p.last[1] : s.first + s.aired - 1)).join(''); };
  sheet(`<h2>Le dernier épisode que tu as vu</h2><div class="stack"><label class="f">Saison<select id="us">${ss.map(s => opt(s.n, 'Saison ' + s.n, s0)).join('')}</select></label><label class="f">Épisode<select id="ue">${es(s0)}</select></label><p class="mute">Ce qui précède sera coché, la suite restera à voir.</p><button class="btn main" id="uo">Valider</button></div>`);
  $('#us').onchange = e => $('#ue').innerHTML = es(e.target.value);
  $('#uo').onclick = async () => {
    const a = +$('#us').value, b = +$('#ue').value; dlg.close();
    try {
      const x = await ensure('tv', id, 'watch'), l = airedList(x, [a, b]), after = [];
      for (const s of seasonsOf(x.meta)) for (let e = s.first; e < s.first + s.aired; e++) if ((s.n > a || (s.n === a && e > b)) && isSeen(x, s.n, e)) after.push([s.n, e]);
      const u = undo(x, [...l, ...after]); setEps(x, l, 1); setEps(x, after, 0); if (x.st !== 'watch') { x.st = 'watch'; touch(x); changed(); }
      if (!fromSwipe) paint(); toast(`Tu en es à S${a} É${b}`, 'Annuler', u);
    } catch (e) { fail(e); }
  };
}
const act = {
  home(b) { ui.home = b.dataset.v; render(); },
  flow(b) { moveFlow(+b.dataset.v); },
  profile() { editProfile(); },
  async gyro() { if (await DeviceOrientationEvent.requestPermission() === 'granted') { ls.set('gyro', '1'); gyro(); toast('Relief activé. Incline ton téléphone.'); } else toast('Le mouvement a été refusé.'); },
  heroTick(b) { burstAt(b); setTimeout(() => $(`.slide[data-id="${b.dataset.t}-${b.dataset.id}"] .float`)?.animate([{ transform: 'perspective(900px) rotateY(0) scale(1)' }, { transform: 'perspective(900px) translateZ(80px) rotateY(180deg)' }, { transform: 'perspective(900px) rotateY(360deg) scale(1)' }], { duration: calm.matches ? 1 : 1000, easing: EASE })); const x = get(b.dataset.t, b.dataset.id); if (x.t === 'movie') { x.seen = now(); touch(x); changed(); render(true); return toast('Film vu', 'Annuler', () => { x.seen = 0; touch(x); changed(); paint(); }); } ui.focus = x.id; tickEp(x, ...progress(x).next); },
  swipe(b) { decide(b.dataset.v); },
  async undoSwipe() {
    const h = jr.hist.pop(); if (!h || swiping) return; $('#toast').hidden = true;
    const k = K(h.c.t, h.c.id); try { await h.job; } catch {}
    if (h.how === 'l') { lib.skips[k] = [0, stamp(lib.skips[k]?.[1])]; changed(); } else { const x = get(h.c.t, h.c.id); if (x) remove(x); }
    jr.done.delete(k); drawJour();
  },
  async moreDeck(b) { b.disabled = true; await buildDeck(true); if (route()[0] === 'jour') drawJour(); },
  async ep(b) {
    const s = +b.dataset.s, e = +b.dataset.e; b.disabled = true;
    const x = await ensure('tv', b.dataset.id, 'watch');
    if (isSeen(x, s, e)) { setEps(x, [[s, e]], 0); return paint(); }
    burstAt(b);
    // Coche aussi ce qui précède, selon le réglage : toute la série, la saison, ou rien
    const mode = prevMode(), before = mode === 'non' ? [] : airedList(x, [s, e]).filter(([a, c]) => (a !== s || c !== e) && (mode === 'tout' || a === s));
    if (!before.length) return tickEp(x, s, e);
    const u = undo(x, [...before, [s, e]]); setEps(x, before, 1); setEps(x, [[s, e]], now()); paint();
    toast(`S${s} É${e} et ${before.length > 1 ? `les ${before.length} épisodes` : "l'épisode"} d'avant cochés`, 'Annuler', u);
  },
  noseason(b) {
    const n = +b.dataset.n, x = get('tv', cur.id), l = Object.keys(x.eps).filter(k => x.eps[k][0] && +k.split('.')[0] === n).map(k => k.split('.').map(Number)), u = undo(x, l);
    setEps(x, l, 0); paint(); toast(`Saison ${n} décochée`, 'Annuler', u);
  },
  ctaEp(b) { burstAt(b); const x = get('tv', cur.id); tickEp(x, ...progress(x).next); },
  syn(b) { const p = $('p', b); p.hidden = !p.hidden; b.setAttribute('aria-expanded', !p.hidden); },
  season(b) { const n = +b.dataset.n, on = !ui.open.has(n); on ? ui.open.add(n) : ui.open.delete(n); b.setAttribute('aria-expanded', on); $('#s' + n).hidden = !on; if (on) drawSeason(n); },
  async allseason(b) {
    const n = +b.dataset.n, d = await season(cur.id, n), x = await ensure('tv', cur.id, 'watch');
    const l = d.episodes.filter(e => e.air_date && e.air_date <= today() && !isSeen(x, n, e.episode_number)).map(e => [n, e.episode_number]), u = undo(x, l);
    setEps(x, l, 1); paint(); toast(`Saison ${n} cochée`, 'Annuler', u);
  },
  async plan(b) {
    const old = get(cur.t, cur.id);
    if (old && state(old) === 'plan') { remove(old); paint(); return toast('Retiré de ta liste', 'Annuler', async () => { await ensure(cur.t, cur.id); paint(); }); }
    if (old) return toast(old.t === 'tv' ? 'Tu as déjà commencé cette série' : 'Tu as déjà vu ce film');
    burstAt(b); await ensure(cur.t, cur.id); paint(); toast('Ajouté à ta liste');
  },
  async seenAll(b) {
    burstAt(b);
    if (cur.t === 'movie') { const x = await ensure('movie', cur.id), o = x.seen; x.seen = o ? 0 : now(); touch(x); changed(); paint(); return toast(o ? 'Remis à voir' : 'Film vu', 'Annuler', () => { x.seen = o; touch(x); changed(); paint(); }); }
    const x = await ensure('tv', cur.id, 'watch'), l = airedList(x); if (!l.length) return toast('Tous les épisodes sortis sont déjà cochés');
    const u = undo(x, l); setEps(x, l, 1); paint(); toast(plur(l.length, 'épisode coché', 'épisodes cochés'), 'Annuler', u);
  },
  upto() { upto(cur.id, metaOf('tv', cur.d)); },
  async fav(b) { if (!get(cur.t, cur.id)?.fav) burstAt(b); const x = await ensure(cur.t, cur.id); x.fav = !x.fav; touch(x); changed(); paint(); },
  plus() {
    const x = get(cur.t, cur.id), b = (k, l, c = '') => `<button class="btn ${c}" data-k="${k}">${l}</button>`;
    sheet(`<h2>${esc(cur.d.name || cur.d.title)}</h2><div class="stack">${b('lists', `Mes listes${x?.lists.length ? ` (${x.lists.filter(l => lib.lists[l] && !lib.lists[l].del).length})` : ''}`)}${x && x.t === 'tv' ? (x.st === 'pause' || x.st === 'drop' ? b('watch', 'Reprendre la série') : '') + (x.st !== 'pause' ? b('pause', 'Mettre en pause') : '') + (x.st !== 'drop' ? b('drop', 'Abandonner la série') : '') : ''}${x ? b('del', 'Retirer de ma bibliothèque', 'bad') : ''}</div>`);
    dlg.querySelectorAll('[data-k]').forEach(e => e.onclick = () => { const k = e.dataset.k; dlg.close(); if (k === 'lists' || k === 'del') return dlg.addEventListener('close', () => act[k]().catch(fail), { once: true }); x.st = k; touch(x); changed(); paint(); });
  },
  rate() {
    const x = get(cur.t, cur.id); sheet(`<h2>Ma note</h2><div class="notes">${Array.from({ length: 10 }, (_, i) => `<button data-n="${i + 1}" aria-pressed="${x.rate === i + 1}">${i + 1}</button>`).join('')}</div>`);
    dlg.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { const n = +b.dataset.n; x.rate = x.rate === n ? 0 : n; touch(x); changed(); dlg.close(); paint(); });
  },
  mood() {
    const x = get(cur.t, cur.id); sheet(`<h2>Mon humeur</h2><div class="stack"><div class="moods">${MOODS.map(m => `<button aria-pressed="${!!x.mood?.includes(m)}">${esc(m)}</button>`).join('')}</div><button class="btn main" id="mo1">Terminé</button></div>`);
    dlg.querySelectorAll('.moods button').forEach((b, i) => b.onclick = () => { const l = x.mood || [], m = MOODS[i]; x.mood = l.includes(m) ? l.filter(i => i !== m) : [...l, m].slice(-3); touch(x); changed(); dlg.querySelectorAll('.moods button').forEach((c, j) => c.setAttribute('aria-pressed', x.mood.includes(MOODS[j]))); });
    $('#mo1').onclick = () => dlg.close(); dlg.addEventListener('close', paint, { once: true });
  },
  char() {
    const x = get(cur.t, cur.id), l = ((cur.t === 'tv' ? cur.d.aggregate_credits : cur.d.credits)?.cast || []).map(c => [c.roles?.[0]?.character || c.character, c.profile_path]).filter(c => c[0]).slice(0, 15);
    sheet(`<h2>Mon perso préféré</h2><div class="stack">${l.map(([n, p], i) => `<button class="who" data-i="${i}">${ph(p, '', '', 'w185')}${esc(n)}</button>`).join('')}</div>`);
    dlg.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const n = l[b.dataset.i][0]; x.char = x.char === n ? '' : n; touch(x); changed(); dlg.close(); paint(); });
  },
  async del() { const x = get(cur.t, cur.id); if (await ask('Retirer ce titre ?', `Les épisodes cochés, ta note et ton avis sur « ${x.meta.title} » seront effacés.`, 'Retirer')) { remove(x); paint(); } },
  async lists() {
    const x = await ensure(cur.t, cur.id); paint();
    const draw = () => {
      const l = Object.entries(lib.lists).filter(([, v]) => !v.del);
      sheet(`<h2>Mes listes</h2><div class="stack">${l.map(([k, v]) => `<div class="row" style="flex-wrap:nowrap"><button class="pick" data-l="${esc(k)}" aria-pressed="${x.lists.includes(k)}"><span class="tick${x.lists.includes(k) ? ' on' : ''}">${icon('check')}</span>${esc(v.name)}</button><button class="btn bad" data-x="${esc(k)}" aria-label="Supprimer la liste ${esc(v.name)}">Supprimer</button></div>`).join('') || '<p class="mute">Crée ta première liste : doudous, à revoir, soirée filles…</p>'}<form class="row" style="flex-wrap:nowrap"><input type="text" id="nl" placeholder="Nouvelle liste" aria-label="Nom de la nouvelle liste" maxlength="40"><button class="btn">Créer</button></form><button class="btn main" id="lo">Terminé</button></div>`);
      dlg.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { const k = b.dataset.l; x.lists = x.lists.includes(k) ? x.lists.filter(i => i !== k) : [...x.lists, k]; touch(x); changed(); draw(); });
      dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = 'Sûre ?'; return; } const v = lib.lists[b.dataset.x]; v.del = true; v.u = now(); changed(); draw(); });
      $('form', dlg).onsubmit = e => { e.preventDefault(); const n = $('#nl').value.trim(); if (!n) return; const k = 'l' + Date.now().toString(36); lib.lists[k] = { name: n, u: now() }; x.lists = [...x.lists, k]; touch(x); changed(); draw(); };
      $('#lo').onclick = () => dlg.close();
    };
    draw(); dlg.addEventListener('close', () => { if (cur?.id === x.id) paint(); }, { once: true });
  },
  back() { depth > 0 ? history.back() : location.hash = lastTab; },
  retry() { route()[0] === 'explorer' ? results(false) : render(); },
  more(b) { b.disabled = true; ui.page++; results(true); },
  extype(b) { ui.ex.type = b.dataset.v; if (ui.ex.type === 'anime') ui.ex.country = ''; const g = GENRES[ui.ex.genre]; if (g && !(ui.ex.type === 'movie' ? g[2] : ui.ex.type === 'all' ? 1 : g[1])) ui.ex.genre = ''; press(b); results(false); },
  filters() {
    const f = ui.ex, y = new Date().getFullYear();
    sheet(`<h2>Filtres</h2><div class="stack">${f.q.trim() ? '<p class="mute">Les filtres s\'appliquent au catalogue, pas à une recherche par nom : elle sera effacée.</p>' : ''}<label class="f">Genre<select id="fgenre">${opt('', 'Tous', f.genre)}${GENRES.map(([l, a, b], i) => opt(i, l, f.genre, f.type === 'movie' ? !b : f.type === 'all' ? 0 : !a)).join('')}</select></label><label class="f">Année<select id="fyear">${opt('', 'Toutes', f.year)}${Array.from({ length: y - 1949 }, (_, i) => opt(y + 1 - i, y + 1 - i, f.year)).join('')}</select></label><label class="f">Pays<select id="fcountry"${f.type === 'anime' ? ' disabled' : ''}>${opt('', 'Tous', f.country)}${COUNTRIES.map(c => [c, cname(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => opt(c, n, f.country)).join('')}</select></label><label class="f">Trier par<select id="fsort">${opt('pop', 'Popularité', f.sort)}${opt('note', 'Note', f.sort)}${opt('new', 'Plus récents', f.sort)}</select></label><div class="row"><button class="btn main" id="fo">Voir les titres</button><button class="btn" id="fr">Tout enlever</button></div></div>`);
    const set = v => { Object.assign(f, v); dlg.close(); if (nFilters()) { f.q = ''; $('#q').value = ''; } results(false); };
    $('#fo').onclick = () => set({ genre: $('#fgenre').value, year: $('#fyear').value, country: $('#fcountry').value, sort: $('#fsort').value });
    $('#fr').onclick = () => set({ genre: '', year: '', country: '', sort: 'pop' });
  },
  async add(b) {
    const { t, id } = b.dataset, x = get(t, id);
    if (x) { if (state(x) !== 'plan') return void (location.hash = `${t}-${id}`); remove(x); paint(); return toast('Retiré de ta liste', 'Annuler', async () => { await ensure(t, id); paint(); }); }
    b.disabled = true; burstAt(b); await ensure(t, id); paint(); toast('Ajouté à ta liste');
  },
  motab(b) { Object.assign(ui.mo, { tab: b.dataset.v, list: '', q: '' }); press(b); drawMoi(); },
  openlist(b) { ui.mo.list = b.dataset.v; drawMoi(); },
  bist(b) { ui.mo.st = b.dataset.v; press(b); drawGrid(); },
  sort() {
    const S = [['recent', 'Activité récente'], ['title', 'Titre'], ['rate', 'Ma note'], ['year', 'Année de sortie']];
    sheet(`<h2>Trier par</h2><div class="stack">${S.map(([k, l]) => `<button class="pick" data-k="${k}" aria-pressed="${ui.mo.sort === k}"><span class="tick${ui.mo.sort === k ? ' on' : ''}">${icon('check')}</span>${l}</button>`).join('')}</div>`);
    dlg.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { ui.mo.sort = b.dataset.k; dlg.close(); drawGrid(); });
  },
  lookup() { ui.ex = { ...ui.ex, q: ui.mo.q, type: 'all' }; location.hash = 'explorer'; },
  async savekey(b) {
    const k = $('#key').value.trim(); if (!k) return toast('Colle ta clé TMDB dans le champ.');
    b.disabled = true;
    try { await call('/configuration', {}, k); ls.set('tmdb', k); toast('Catalogue branché'); location.hash = live().length ? 'accueil' : 'jour'; render(); }
    catch (e) { b.disabled = false; toast(e.code === 401 ? "TMDB ne reconnaît pas cette clé. Vérifie qu'elle est complète." : e.message); }
  },
  async demo() { await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'demo.js'; s.onload = ok; s.onerror = () => ko(Error('La démo ne charge pas.')); document.body.append(s); }); DEMO = true; lib = await window.DemoTMDB.seed(metaOf); location.hash = 'accueil'; render(); },
  async savesync(b) {
    const repo = $('#repo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), tk = $('#gh').value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !tk) return toast('Il faut le dépôt (pseudo/nom) et la clé.');
    b.disabled = true;
    try {
      const r = await gh('', {}, tk, repo); if (!r.ok) throw Error("Dépôt introuvable avec cette clé. Vérifie le nom et l'accès donné à la clé.");
      if (!(await r.json()).private) throw Error('Ce dépôt est public. Passe-le en « Private » pour garder ta bibliothèque pour toi.');
      ls.set('repo', repo); ls.set('gh', tk); await sync(); vReglages(); toast(syncErr || 'Synchro activée');
    } catch (e) { b.disabled = false; toast(e.message); }
  },
  async sync(b) { b.disabled = true; await sync(); vReglages(); toast(syncErr || 'Tout est à jour'); },
  async unsync() { if (await ask('Déconnecter la synchro ?', 'Ta bibliothèque reste sur cet appareil et sur GitHub, mais les changements ne circulent plus.', 'Déconnecter')) { ls.set('gh', ''); ls.set('repo', ''); ls.set('synced', ''); vReglages(); } },
  async copylink() { const c = 'RP1.' + btoa(JSON.stringify({ t: ls.get('tmdb'), g: ls.get('gh'), r: ls.get('repo') })); try { await navigator.clipboard.writeText(c); toast('Code copié. Colle-le sur ton autre appareil.'); } catch { sheet(`<h2>Code de liaison</h2><div class="stack"><textarea readonly>${esc(c)}</textarea><button class="btn main" onclick="this.closest('dialog').close()">Fermer</button></div>`); } },
  async uselink(b) {
    let o; try { o = JSON.parse(atob($('#link').value.trim().replace(/^RP1\./, ''))); if (!o.t || !o.g || !o.r) throw 0; } catch { return toast("Ce code n'est pas complet. Recopie-le depuis l'autre appareil."); }
    b.disabled = true; ls.set('tmdb', o.t); ls.set('gh', o.g); ls.set('repo', o.r); await sync(); location.hash = 'accueil'; render(); toast(syncErr || 'Appareil relié');
  },
  async export() {
    const f = new File([JSON.stringify({ app: 'reprise', at: new Date().toISOString(), ...lib }, null, 1)], `nextseen-${today()}.json`, { type: 'application/json' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  history() { $('#hist').click(); },
  import() { $('#file').click(); }
};
const prevMode = () => ls.get('prev') || 'tout';
const press = b => [...b.parentNode.children].forEach(c => c.setAttribute('aria-pressed', c === b));
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; Promise.resolve().then(() => act[b.dataset.act](b)).catch(er => { b.disabled = false; fail(er); }); });

let qT;
document.addEventListener('input', e => {
  const i = e.target.id, v = e.target.value;
  if (i === 'q') { ui.ex.q = v; if (v.trim()) Object.assign(ui.ex, { genre: '', year: '', country: '', sort: 'pop' }); clearTimeout(qT); qT = setTimeout(() => results(false), 300); }
  if (i === 'bq') { ui.mo.q = v; drawGrid(); }
  if (i === 'note') { const x = get(cur.t, cur.id); if (x) { x.note = v; touch(x); changed(); } }
});
document.addEventListener('change', async e => {
  const i = e.target.id, v = e.target.value;
  if (i === 'prev') { ls.set('prev', v); toast('Réglage enregistré'); }
  if (i === 'region') { ls.set('region', v); toast('Pays enregistré'); }
  if (i === 'seen') { const x = get(cur.t, cur.id); x.seen = v ? Math.floor(parse(v).getTime() / 1000) + 43200 : 1; touch(x); changed(); paint(); }
  if (i === 'hist' && e.target.files[0]) {
    const f = e.target.files[0]; e.target.value = ''; sheet('<h2>Import en cours</h2><div class="stack"><p id="ih">Lecture du fichier…</p><div class="line"><i id="ib" style="width:0"></i></div><p class="mute">Garde l\'appli ouverte.</p></div>');
    try { const r = await importHistory(f, (n, t) => { if ($('#ih')) { $('#ih').textContent = `${n} titres sur ${t}`; $('#ib').style.width = n / t * 100 + '%'; } });
      vReglages(); sheet(r.ask !== undefined ? `<h2>Te revoilà</h2><div class="stack"><p>${plur(r.ask, 'titre')} à trier en swipant${r.plan ? `, et ${plur(r.plan, 'film')} dans ta liste à voir` : ''}.</p><p class="mute">À droite si tu l'as vu. Pour une série pas finie, touche « Pas tout ? » et choisis ton dernier épisode.</p>${r.lost.length ? `<p class="mute">Introuvables : ${esc(r.lost.join(', '))}.</p>` : ''}<a class="btn main" href="#jour">Commencer</a></div>` : `<h2>Te revoilà</h2><div class="stack"><p>${plur(r.tv, 'série')}, ${plur(r.eps, 'épisode')} et ${plur(r.movie, 'film')} retrouvés.</p>${r.fuzzy.length ? `<p class="mute">Épisodes au titre non reconnu, à vérifier avec « J'en suis à » : ${esc(r.fuzzy.slice(0, 30).join(', '))}.</p>` : ''}${r.lost.length ? `<p class="mute">Introuvables dans le catalogue, à ajouter à la main : ${esc(r.lost.slice(0, 40).join(', '))}${r.lost.length > 40 ? `, et ${r.lost.length - 40} autres` : ''}.</p>` : ''}<a class="btn main" href="#moi">Voir ma bibliothèque</a></div>`); burst(innerWidth / 2, innerHeight / 2, 40);
    } catch (er) { dlg.close(); fail(er); }
  }
  if (i === 'file' && e.target.files[0]) {
    try { const o = valid(JSON.parse(await e.target.files[0].text())); if (!o) throw 0; const n = live().length; absorb(o); await save(); changed(); vReglages(); toast(`Import terminé : ${plur(live().length - n, 'nouveau titre', 'nouveaux titres')}`); }
    catch { toast("Ce fichier n'est pas une sauvegarde de NextSeen."); }
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'q') e.target.blur();
  if (route()[0] === 'jour' && !dlg.open && $('.sw')) { const h = { ArrowRight: 'r', ArrowLeft: 'l', ArrowUp: 'u' }[e.key]; if (h) { e.preventDefault(); decide(h); } }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { save(); if (canSync() && ls.get('synced')) sync(); }
  else { if (canSync()) sync(); if (ls.get('tmdb') && !DEMO) refresh(); if (ui.day !== today()) { ui.day = today(); jr.hist = []; jr.done.clear(); soft(); } }
});

/* ───────── Démarrage ───────── */
(async () => {
  ui.day = today(); shown = location.hash; sky();
  if (typeof DeviceOrientationEvent !== 'undefined' && (!DeviceOrientationEvent.requestPermission || ls.get('gyro'))) gyro();
  setTimeout(() => $('#intro')?.remove(), 2400);
  if (DEMO) lib = await window.DemoTMDB.seed(metaOf);
  else { try { lib = valid(await dbGet('kv', 'lib')) || lib; } catch {} }
  render();
  if (DEMO) return;
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (ls.get('tmdb')) { await sync(); refresh(); purge(); }
})();
window.__reprise = { gather, get lib() { return lib; }, merge, metaOf, seasonsOf, progress, sync, state };
})();
