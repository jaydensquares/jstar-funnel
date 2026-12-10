// Amped Recruiting coach database: builds the school list (NCAA D1/D2/D3 + NAIA) from Wikipedia,
// finds each athletics site, then reads the school's public staff directory for
// football and basketball coaches (name, title, email, phone).
// Everything lives in one document, sb/db: { schools: [...], built, updatedAt }.
import crypto from 'node:crypto';

export const UA = 'AmpedRecruitingBot/1.0 (+https://ampedrecruiting.com/bot; coach directory for recruits)';
export const LISTS = [
  { div: 'D1', page: 'List of NCAA Division I institutions' },
  { div: 'D2', page: 'List of NCAA Division II institutions' },
  { div: 'D3', page: 'List of NCAA Division III institutions' },
  { div: 'NAIA', page: 'List of NAIA institutions' },
];
export const SPORTS = { fb: 'Football', mbb: "Men's basketball", wbb: "Women's basketball", bsb: 'Baseball', sb: 'Softball', msoc: "Men's soccer", wsoc: "Women's soccer", wvb: "Women's volleyball", bb: 'Basketball', soc: 'Soccer' };

const STATES = ['Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'District of Columbia', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming', 'Puerto Rico', 'British Columbia', 'Ontario', 'Alberta'];
const ABBR = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico', BC: 'British Columbia' };
export const STATE_CODE = Object.fromEntries(Object.entries(ABBR).map(([k, v]) => [v, k]));

export const sid = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 10);

export async function get(url, { timeout = 10000, max = 4e6, accept = 'text/html,application/xhtml+xml' } = {}) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept, 'Accept-Language': 'en-US,en;q=0.8' }, redirect: 'follow', signal: ac.signal });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok) return { status: r.status, url: r.url, text: '' };
    if (!/html|json|text/.test(ct)) return { status: 415, url: r.url, text: '' };
    const text = (await r.text()).slice(0, max);
    return { status: r.status, url: r.url, text };
  } catch (e) { return { status: 0, url, text: '', err: e.name }; }
  finally { clearTimeout(t); }
}

/* ───────────── 1. School list from Wikipedia ───────────── */

const WAPI = 'https://en.wikipedia.org/w/api.php';
export let lastWikiErr = '';
export const resetWikiErr = () => { lastWikiErr = ''; };
export async function wikitext(page) {
  const r = await get(`${WAPI}?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&formatversion=2&redirects=1`, { accept: 'application/json', timeout: 20000, max: 8e6 });
  try { return JSON.parse(r.text).parse?.wikitext || ''; } catch { return ''; }
}

const links = s => [...String(s).matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g)].map(m => ({ target: m[1].trim(), label: (m[2] || m[1]).replace(/'''?/g, '').trim() }));
const plain = s => String(s)
  .replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi, '')
  .replace(/\{\{(?:sortname)\|([^|}]+)\|([^|}]+)[^}]*\}\}/gi, '$1 $2')
  .replace(/\{\{(?:nowrap|nobr|sort|ubl|plainlist)\|(?:[^|}]*\|)?([^}]*)\}\}/gi, '$1')
  .replace(/\{\{[^}]*\}\}/g, '')
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
  .replace(/<[^>]+>/g, ' ').replace(/'''?/g, '').replace(/\s+/g, ' ').trim();

function cellsOf(row) {
  const out = [];
  for (const line of row.split('\n')) {
    if (!/^[|!]/.test(line) || /^\|[-+}]/.test(line)) continue;
    for (let c of line.slice(1).split(/\|\||!!/)) {
      // strip "style=... |" attribute prefix (a single pipe not inside [[ ]] or {{ }})
      const depth = []; let cut = -1;
      for (let i = 0; i < c.length; i++) {
        const two = c.slice(i, i + 2);
        if (two === '[[' || two === '{{') { depth.push(two); i++; continue; }
        if ((two === ']]' || two === '}}') && depth.length) { depth.pop(); i++; continue; }
        if (c[i] === '|' && !depth.length) { cut = i; break; }
      }
      if (cut >= 0 && /=|^\s*$/.test(c.slice(0, cut)) && !/\[\[/.test(c.slice(0, cut))) c = c.slice(cut + 1);
      out.push(c.trim());
    }
  }
  return out;
}

const CONF = /conference|league|association|athletic|collegiate|independent|\bAC\b|\bSAC\b|\bGAC\b|\bACC\b/i;
const NOT_TEAM = /^(NCAA|NAIA|List of|Category:|File:|Image:)|Division|Subdivision|Conference|League|Association|University|College|Institute|Academy|Seminary/;

export function parseList(text, div) {
  const out = [];
  for (const table of ('\n' + text).split(/\n\{\|/).slice(1)) {
    const body = table.split(/\n\|\}/)[0];
    for (const row of body.split(/\n\|-[^\n]*/).slice(1)) {
      const cells = cellsOf(row);
      if (cells.length < 3) continue;
      const all = cells.flatMap(links);
      const school = links(cells[0])[0] || null;
      const name = plain(cells[0]);
      if (!name || name.length > 90 || /^(School|Institution|Name)$/i.test(name)) continue;
      // Athletics article: a link like [[Alabama Crimson Tide|Crimson Tide]]
      let team = all.find(l => l.target !== school?.target && l.target !== l.label && l.target.endsWith(l.label) && !NOT_TEAM.test(l.label) && !CONF.test(l.target) && l.label.split(' ').length <= 4)?.target || null;
      let nick = null;
      if (!team) { // nickname as plain text: the resolver searches Wikipedia for "<school> <nickname>"
        nick = cells.map(plain).find((c, i) => i > 0 && /^[A-Z][A-Za-z'.&-]+(?: [A-Z][A-Za-z'.&-]+){0,2}\*?$/.test(c) && !STATES.includes(c) && !ABBR[c] && !CONF.test(c) && !/^(Public|Private|Yes|No|None|Catholic|Baptist|Methodist|Lutheran|Presbyterian|Independent|Nonsectarian|Christian|Jesuit|Quaker|Mennonite|Episcopal|Adventist|Jewish|Football|Basketball|Full|Associate|Provisional)$/i.test(c) && c !== name)?.replace(/\*$/, '') || null;
      }
      let state = '', city = '', conf = '';
      cells.forEach((c, i) => {
        const p = plain(c).replace(/\*$/, '');
        if (i > 0 && (STATES.includes(p) || ABBR[p])) { state = ABBR[p] || p; city = plain(cells[i - 1] || '').split(',')[0]; }
      });
      const cl = all.find(l => CONF.test(l.target) && l.target !== school?.target && !/^NCAA|^NAIA|Division/.test(l.target));
      if (cl) conf = cl.label;
      if (!state) { const m = all.find(l => /, /.test(l.target) && STATES.includes(l.target.split(', ').pop())); if (m) { state = m.target.split(', ').pop(); city = m.label; } }
      out.push({ id: sid(div + ':' + (school?.target || name)), name, div, state, city, conf, wiki: school?.target || null, team, nick });
    }
  }
  // de-duplicate (some lists repeat schools across tables)
  const seen = new Set();
  return out.filter(s => !seen.has(s.id) && seen.add(s.id));
}

// Pull the official website out of an infobox
const toOrigin = u => { try { const x = new URL(/^https?:/i.test(u) ? u : 'https://' + u); return /wikipedia|ncaa\.(org|com)|naia\.org|archive\.org|facebook|twitter|x\.com|instagram|youtube/i.test(x.hostname) ? null : x.origin; } catch { return null; } };
function urlIn(v) {
  return v.match(/\{\{\s*(?:URL|url|Official URL|official website)\s*\|\s*([^|}\s]+)/i)?.[1] || v.match(/\[(https?:\/\/[^\s\]]+)/)?.[1] || v.match(/(https?:\/\/[^\s|}<\]]+)/)?.[1] || v.match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|edu|org|net|us|ca)\b)/i)?.[1];
}
export function websiteOf(wt) {
  const t = String(wt).replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/gi, '');
  for (const m of t.matchAll(/^\s*\|\s*(?:athletics_website|athletics_url|website|homepage)\s*=\s*([^\n]+)/gim)) {
    const u = urlIn(m[1]); const o = u && toOrigin(u); if (o) return o;
  }
  const ow = t.match(/\{\{\s*official website\s*\|\s*(?:url\s*=\s*)?([^|}\s]+)/i)?.[1];
  return ow ? toOrigin(ow) : null;
}

// Find the athletics article for a school whose list row only has the nickname as text
export async function searchTeam(name, nick) {
  const q = `${name.replace(/^(The )?(University of |College of )/i, '')} ${nick} athletics`;
  const r = await get(`${WAPI}?action=query&maxlag=5&list=search&srlimit=3&format=json&formatversion=2&srsearch=${encodeURIComponent(q)}`, { accept: 'application/json', timeout: 10000 });
  if (!r.text) { lastWikiErr = `search ${r.status} ${r.err || ''}`; return undefined; } // failed: retry later
  let j; try { j = JSON.parse(r.text); } catch { return undefined; }
  if (j.error) { lastWikiErr = 'search ' + j.error.code; return undefined; }
  const word = nick.split(' ').pop().toLowerCase();
  return (j.query?.search || []).map(x => x.title).find(t => t.toLowerCase().includes(word) && !/^List of|season|conference|football team$/i.test(t)) || null;
}

// Batch lookup of up to 50 Wikipedia articles → { title: wikitext }
export async function wikiPages(titles) {
  const out = {};
  if (!titles.length) return out;
  const r = await get(`${WAPI}?action=query&prop=revisions|pageprops&ppprop=wikibase_item&rvprop=content&rvslots=main&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(titles.join('|'))}`, { accept: 'application/json', timeout: 25000, max: 2e7 });
  let j; try { j = JSON.parse(r.text); } catch { lastWikiErr = `pages ${r.status} ${r.err || ''} ${r.text.slice(0, 80)}`; return out; }
  if (j.error) lastWikiErr = 'pages ' + j.error.code;
  const map = {};
  for (const n of j.query?.normalized || []) map[n.to] = n.from;
  for (const n of j.query?.redirects || []) map[n.to] = map[n.from] || n.from;
  for (const p of j.query?.pages || []) {
    const wt = p.revisions?.[0]?.slots?.main?.content || '';
    out[map[p.title] || p.title] = Object.assign(new String(wt), { qid: p.pageprops?.wikibase_item || null });
  }
  return out;
}

// Official website (P856) from Wikidata for up to 50 items → { Q123: origin }
export async function wikidataSites(qids) {
  const out = {};
  if (!qids.length) return out;
  const r = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&ids=${qids.join('|')}`, { accept: 'application/json', timeout: 25000, max: 3e7 });
  let j; try { j = JSON.parse(r.text); } catch { return out; }
  for (const [q, e] of Object.entries(j.entities || {})) {
    const c = (e.claims?.P856 || []).find(x => x.rank === 'preferred') || (e.claims?.P856 || []).find(x => x.rank !== 'deprecated');
    const v = c?.mainsnak?.datavalue?.value; const o = v && toOrigin(v);
    if (o) out[q] = o;
  }
  return out;
}

/* ───────────── 2. Staff directory → coaches ───────────── */

const dec = s => String(s).replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&nbsp;/g, ' ').replace(/&rsquo;|&#8217;/g, '’').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const txt = s => dec(String(s).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
function cf(hex) { // Cloudflare email protection
  try { const k = parseInt(hex.slice(0, 2), 16); let s = ''; for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k); return s; } catch { return ''; }
}
const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const JUNK = /sidearm|prestosports|example\.|sentry|wixpress|wordpress|domain\.|email\.com$|\.(png|jpg|gif|webp)$|^(noreply|no-reply|webmaster|info|tickets?|sid|media|communications)@/i;
function emailsIn(html, plain = false) {
  const out = [];
  for (const m of html.matchAll(/mailto:([^"'?>\s]+)/gi)) { try { out.push(decodeURIComponent(dec(m[1])).trim()); } catch {} }
  for (const m of html.matchAll(/(?:data-cfemail="|email-protection#)([0-9a-f]{6,})/gi)) out.push(cf(m[1]));
  // Sidearm: var firstHalf = "jsmith"; var secondHalf = "school.edu";
  for (const m of html.matchAll(/firstHalf\s*=\s*["']([^"']+)["'][\s\S]{0,120}?secondHalf\s*=\s*["']([^"']+)["']/g)) out.push(m[1] + '@' + m[2]);
  if (plain) for (const m of dec(html.replace(/<[^>]+>/g, ' ')).matchAll(/[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:edu|com|org|net|us)\b/gi)) out.push(m[0]);
  return [...new Set(out.map(e => e.toLowerCase()).filter(e => EMAIL.test(e) && !JUNK.test(e)))];
}

// Sidearm "next" (Nuxt) pages carry the staff list as a devalue payload in __NUXT_DATA__
export function nuxtStaff(html, fixedSport = null) {
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return [];
  let a; try { a = JSON.parse(m[1]); } catch { return []; }
  if (!Array.isArray(a)) return [];
  const val = i => (typeof i === 'number' && i >= 0 && i < a.length ? a[i] : i);
  const str = i => { const v = val(i); return typeof v === 'string' ? v : ''; };
  const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
  const sportAt = new Map();
  // groups such as { title: "Football", members: [..] }
  a.forEach(g => {
    if (!isObj(g)) return;
    const gs = sportOf(str(g.title) || str(g.name) || str(g.category) || str(g.groupName) || str(g.sportTitle) || str(g.sport_title));
    if (!gs) return;
    for (const k of Object.keys(g)) {
      const arr = val(g[k]);
      if (Array.isArray(arr)) arr.forEach(ix => { if (typeof ix === 'number' && !sportAt.has(ix)) sportAt.set(ix, gs); });
    }
  });
  const out = [];
  a.forEach((o, i) => {
    if (!isObj(o) || !('email' in o)) return;
    const email = str(o.email).trim().toLowerCase();
    if (!EMAIL.test(email) || JUNK.test(email)) return;
    const name = (str(o.firstName) || str(o.first_name)) ? `${str(o.firstName) || str(o.first_name)} ${str(o.lastName) || str(o.last_name)}`.trim() : str(o.name) || str(o.fullName) || str(o.full_name);
    const title = str(o.title) || str(o.position) || str(o.jobTitle) || str(o.staffTitle);
    const own = sportOf(title) || sportOf(str(o.sport) || str(o.sportTitle) || str(o.category) || str(val(o.sport)?.title));
    const sport = fixedSport || (own && own !== 'bb' ? own : sportAt.get(i) || own);
    if (!sport) return;
    if (!fixedSport && !COACH.test(title)) return;
    if (SKIP_TITLE.test(title) && !/coach/i.test(title)) return;
    out.push({ name: name.slice(0, 60), title: title.slice(0, 100), email, phone: str(o.phone) || str(o.phoneNumber), sport });
  });
  return out;
}

const best = (...xs) => xs.find(x => x && x !== 'bb' && x !== 'soc') || xs.find(Boolean) || null;
export function sportOf(s) {
  const t = String(s).replace(/[’`]/g, "'");
  if (/football/i.test(t)) return 'fb';
  if (/women'?s basketball|\bwbb\b|\bwbkb\b|w\.? basketball|girls'? basketball|lady .{0,20}basketball/i.test(t)) return 'wbb';
  if (/\bmen'?s basketball|\bmbb\b|\bmbkb\b|\bm\.? basketball/i.test(t)) return 'mbb';
  if (/basketball/i.test(t)) return 'bb';
  if (/softball/i.test(t)) return 'sb';
  if (/baseball/i.test(t)) return 'bsb';
  if (/women'?s soccer|\bwsoc\b|girls'? soccer|w\.? soccer/i.test(t)) return 'wsoc';
  if (/\bmen'?s soccer|\bmsoc\b|\bm\.? soccer/i.test(t)) return 'msoc';
  if (/soccer/i.test(t)) return 'soc';
  // Women's indoor volleyball only: ignore beach/sand mentions, skip men's-only volleyball
  const v = t.replace(/(?:beach|sand)\s*volleyball/gi, '');
  if (/\bmen'?s volleyball|\bmvb\b|\bm\.? volleyball/i.test(v) && !/women'?s volleyball|\bwvb\b/i.test(v)) return null;
  if (/volleyball|\bwvb\b|\bw?vball\b/i.test(v)) return 'wvb';
  return null;
}
const COACH = /coach|coordinator|recruit|personnel|analyst|quality control|graduate assistant|director of (?:football|basketball|player|operations)|operations/i;
const SKIP_TITLE = /athletic trainer|sports information|communications|ticket|marketing|compliance|academic|equipment|video|nutrition|strength/i;
const NAME = /^(?:Dr\.? |Coach )?[A-Z][a-zA-Z'’.-]+(?: [A-Z][a-zA-Z'’.-]*){1,3}(?:,? (?:Jr|Sr|II|III|IV)\.?)?$/;
const PHONE = /\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/;

function pickPerson(chunks) {
  const name = chunks.find(c => NAME.test(c) && !COACH.test(c) && !/@|\d/.test(c) && c.length < 40) || '';
  const title = chunks.find(c => c !== name && COACH.test(c) && c.length < 120) || chunks.find(c => c !== name && /director|assistant|head/i.test(c) && c.length < 120) || '';
  const phone = (chunks.join(' ').match(PHONE) || [''])[0];
  return { name, title, phone };
}

// Parse a directory or coaches page. fixedSport: the page is for one sport (a team's coaches page).
export function parseStaff(html, fixedSport = null) {
  const nx = nuxtStaff(html, fixedSport);
  if (nx.length) return nx;
  const found = new Map();
  const add = (email, p, sport) => {
    if (!sport || found.has(email)) return;
    if (!p.title && !fixedSport) return;
    if (p.title && (SKIP_TITLE.test(p.title) && !/coach/i.test(p.title))) return;
    if (!fixedSport && !COACH.test(p.title)) return;
    found.set(email, { name: p.name.replace(/^Coach /, '').slice(0, 60), title: p.title.slice(0, 100), email, phone: p.phone, sport });
  };
  // A) table rows / headings, in page order
  let section = null, rowsWithEmail = 0;
  for (const m of html.matchAll(/<tr[\s\S]*?<\/tr>|<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>|<(?:div|li|span)[^>]*class="[^"]*(?:category|group-title|section-title|staff-heading|sidearm-staff-category)[^"]*"[^>]*>[\s\S]*?<\/(?:div|li|span)>/gi)) {
    const seg = m[0];
    const em = emailsIn(seg, true);
    if (!em.length) {
      const t = txt(seg);
      if (t && t.length < 70 && (/^<h/i.test(seg) || /<th/i.test(seg) && !/<td/i.test(seg) || /category|heading|title/i.test(seg.slice(0, 200)))) section = t;
      continue;
    }
    rowsWithEmail++;
    const chunks = seg.split(/<\/t[hd]>|<br\s*\/?>|<\/(?:a|div|span|p|li)>/i).map(txt).filter(Boolean);
    const p = pickPerson(chunks);
    const sport = fixedSport || best(sportOf(p.title), sportOf(section || ''));
    for (const e of em.slice(0, 1)) add(e, p, sport);
  }
  // B) card layouts: look at the text just before each email
  if (rowsWithEmail < 3) {
    let lastHead = null;
    const heads = [...html.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi)].map(h => ({ i: h.index, t: txt(h[1]) }));
    for (const m of html.matchAll(/mailto:|email-protection#|data-cfemail=|firstHalf|[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:edu|com|org|net)\b/gi)) {
      const end = Math.max(html.indexOf('>', m.index) + 1, m.index + m[0].length);
      const em = emailsIn(html.slice(Math.max(0, m.index - 10), end + 120), true)[0];
      if (!em || found.has(em)) continue;
      const before = html.slice(Math.max(0, m.index - 1800), m.index);
      const chunks = before.split(/<[^>]+>/).map(s => dec(s).replace(/\s+/g, ' ').trim()).filter(s => s && s.length < 120).slice(-8).reverse();
      const p = pickPerson(chunks);
      lastHead = heads.filter(h => h.i < m.index).pop()?.t || lastHead;
      add(em, p, fixedSport || best(sportOf(p.title), sportOf(lastHead || '')));
    }
  }
  return [...found.values()].filter(c => c.name || c.title);
}

// robots.txt: honor "Disallow" rules for all agents
async function robotsOk(origin) {
  const r = await get(origin + '/robots.txt', { timeout: 5000, accept: 'text/plain' });
  if (!r.text) return () => true;
  const groups = { all: [], us: null }; let cur = null, lastWasAgent = false;
  for (const raw of r.text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(), val = line.slice(i + 1).trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) cur = [];
      if (val === '*') groups.all = cur; else if (/ampedrecruiting|scoutbound/i.test(val)) groups.us = cur;
      lastWasAgent = true; continue;
    }
    lastWasAgent = false;
    if (cur && key === 'disallow' && val) cur.push(val);
  }
  const rules = groups.us || groups.all;
  const res = rules.map(d => new RegExp('^' + d.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')));
  return p => !res.some(re => re.test(p));
}

const DIRS = ['/staff-directory', '/information/directory/index', '/staff.aspx', '/directory'];
const TEAM_PAGES = {
  fb: ['/sports/football/coaches', '/sports/fball/coaches/index'],
  mbb: ['/sports/mens-basketball/coaches', '/sports/mbkb/coaches/index'],
  wbb: ['/sports/womens-basketball/coaches', '/sports/wbkb/coaches/index'],
  bsb: ['/sports/baseball/coaches', '/sports/bsb/coaches/index'],
  sb: ['/sports/softball/coaches', '/sports/sball/coaches/index'],
  msoc: ['/sports/mens-soccer/coaches', '/sports/msoc/coaches/index'],
  wsoc: ['/sports/womens-soccer/coaches', '/sports/wsoc/coaches/index'],
  wvb: ['/sports/womens-volleyball/coaches', '/sports/volleyball/coaches', '/sports/wvball/coaches/index'],
};
const GENERIC = { mbb: 'bb', wbb: 'bb', msoc: 'soc', wsoc: 'soc' };

export async function scrapeSchool(site, deadline = Date.now() + 30000) {
  const origin = new URL(site).origin;
  const left = () => deadline - Date.now();
  const ok = await robotsOk(origin);
  let coaches = [], dir = null, blocked = 0; const dx = [];
  const note = (p, r, n) => dx.push([p, r.status, r.text.length, n, /__NUXT_DATA__/.test(r.text) ? 'nx' : /sidearm/i.test(r.text) ? 'sa' : /presto/i.test(r.text) ? 'pr' : '']);
  for (const p of DIRS) {
    if (!ok(p)) { dx.push([p, 'robots']); continue; }
    if (left() < 3000) break;
    const r = await get(origin + p, { timeout: Math.min(8000, left()) });
    if (r.status === 403 || r.status === 429 || r.status === 503) blocked++;
    const got = r.text ? parseStaff(r.text) : [];
    note(p, r, got.length);
    if (!r.text || (!got.length && emailsIn(r.text, true).length < 3)) continue;
    dir = r.url; coaches = got;
    if (got.length) break;
  }
  // Team coaches pages for sports the directory didn't cover (or when there's no directory)
  for (const [sport, paths] of Object.entries(TEAM_PAGES)) {
    if (coaches.some(c => c.sport === sport || (GENERIC[sport] && c.sport === GENERIC[sport]))) continue;
    for (const p of paths) {
      if (!ok(p) || left() < 3000) continue;
      const r = await get(origin + p, { timeout: Math.min(7000, left()) });
      if (!r.text || !/coach/i.test(r.text)) { if (r.status && r.status !== 404) note(p, r, 0); continue; }
      const got = parseStaff(r.text, sport).filter(c => !coaches.some(x => x.email === c.email));
      note(p, r, got.length);
      if (got.length) { coaches.push(...got); break; }
    }
  }
  coaches.forEach(c => { c.id = sid(c.email); });
  const st = coaches.length ? 'ok' : dir ? 'none' : blocked ? 'blocked' : 'nodir';
  return { coaches, dir, st, dx: dx.slice(0, 10) };
}
