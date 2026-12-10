// Amped Recruiting coach scraper. Runs in steps of ~45s; each step starts the next one until the
// whole list is done. GET /api/sb-scrape?kick=1 starts a run (safe to call: one run at a time,
// and schools checked in the last 14 days are skipped). A weekly cron also kicks it.
import crypto from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { getDoc, putDoc } from '../lib/db.js';
import { lastWikiErr, resetWikiErr, LISTS, wikitext, parseList, wikiPages, websiteOf, wikidataSites, searchTeam, scrapeSchool } from '../lib/sb/scrape.js';
import { ampedPinMatches as pinMatches } from '../lib/sb/pin.js';

export const maxDuration = 300;
const PARSER = 5, SITES = 5, SPORTSV = 3; // SPORTSV: bump to re-check every school (new sports) // bump when the parser improves: schools that found nothing get checked again
const STEP_MS = 250000, PAR = 10, FRESH = 14 * 864e5, LIST_FRESH = 30 * 864e5;
const tok = b => crypto.createHmac('sha256', process.env.SESSION_SECRET || 'x').update('sbstep:' + b).digest('hex').slice(0, 32);
const bucket = () => Math.floor(Date.now() / 3e5);
const okTok = t => t && [bucket(), bucket() - 1].some(b => tok(b) === t);

export async function loadDb() { return (await getDoc('sb/db').catch(() => null)) || { schools: [], built: 0 }; }

async function discover(db, log) {
  const byId = new Map(db.schools.map(s => [s.id, s]));
  const fresh = [];
  for (const L of LISTS) {
    const wt = await wikitext(L.page);
    const rows = parseList(wt, L.div);
    log.push(`${L.div}: ${rows.length} schools`);
    fresh.push(...rows);
  }
  if (fresh.length < 500) { log.push('list too short, keeping old list'); return db; }
  // keep what we already know (site, coaches) for schools still on the lists
  db.schools = fresh.map(s => ({ ...(byId.get(s.id) || {}), ...s, site: byId.get(s.id)?.site ?? s.site, coaches: byId.get(s.id)?.coaches || [] }));
  db.built = Date.now(); db.fresh = true;
  return db;
}

async function resolveSites(db, until, log) {
  // 0) schools with only a nickname: find the athletics article by search
  const srch = db.schools.filter(s => s.site === undefined && !s.team && s.nick && !s.searched);
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const limited = () => /429|ratelimit|maxlag/i.test(lastWikiErr);
  for (const s of srch) { // one at a time: Wikipedia asks bots to go slow
    if (Date.now() > until - 15000 || limited()) break;
    const t = await searchTeam(s.name, s.nick).catch(() => undefined);
    if (t !== undefined) { s.team = t; s.searched = true; }
    await pause(1000);
  }
  if (limited()) { db.wikiPause = Date.now() + 10 * 60000; log.push('wikipedia asked us to slow down; pausing lookups 10 min'); return; }
  if (srch.length) log.push(`team search: ${srch.filter(s => s.searched).length}/${srch.length} done, ${srch.filter(s => s.searched && s.team).length} found`);
  if (srch.some(s => !s.searched)) return;
  // 1) athletics team articles  2) for the rest, the school article
  for (const field of ['team', 'wiki']) {
    const todo = db.schools.filter(s => s.site === undefined && s[field] && !(field === 'wiki' && s.team && !s.triedTeam));
    for (let i = 0; i < todo.length && Date.now() < until; i += 50) {
      const batch = todo.slice(i, i + 50);
      const pages = await wikiPages(batch.map(s => s[field]));
      if (!Object.keys(pages).length) { log.push(`wikipedia lookup failed (${field})`); if (/429/.test(lastWikiErr)) db.wikiPause = Date.now() + 10 * 60000; return; } // try again later
      await new Promise(r => setTimeout(r, 1000));
      const need = batch.map(s => pages[s[field]]).filter(pg => pg && !websiteOf(pg) && pg.qid).map(pg => pg.qid);
      const wd = need.length ? await wikidataSites([...new Set(need)]) : {};
      for (const s of batch) {
        const pg = pages[s[field]];
        const site = websiteOf(pg || '') || (pg?.qid && wd[pg.qid]) || null;
        if (field === 'team') { s.triedTeam = true; if (site) s.site = site; }
        else s.site = site || null;
      }
    }
  }
  db.schools.filter(s => s.site === undefined && !s.wiki && (!s.team || s.triedTeam)).forEach(s => { s.site = null; });
  const cnt = {}; db.schools.forEach(s => { if (s.site) cnt[s.site] = (cnt[s.site] || 0) + 1; });
  db.schools.forEach(s => { if (s.site && cnt[s.site] > 2) s.site = null; });
  const n = db.schools.filter(s => s.site).length;
  log.push(`sites: ${n}/${db.schools.length}`);
}

async function step(origin, chained = false) {
  let more = true;
  try { more = await runStep(origin, chained); }
  catch (e) { console.error('sb step', e); more = false; } // on errors, stop; the progress endpoint restarts a stalled run
  if (more) await fetch(`${origin}/api/sb-scrape?step=${tok(bucket())}`, { headers: { 'User-Agent': 'sb-step' } }).catch(e => console.error('sb next step', e.message));
}

async function runStep(origin, chained) {
  resetWikiErr();
  const t0 = Date.now(), until = t0 + STEP_MS, log = [];
  const lk = await getDoc('sb/scrape-lock').catch(() => null);
  if (!chained && lk?.at && t0 - lk.at < 75000) return false; // another run is active
  await putDoc('sb/scrape-lock', { at: t0 }, { keep: 1 });
  let db = await loadDb();
  // save progress every 40s, so a run cut short by the platform still keeps its work
  const saver = setInterval(() => { db.updatedAt = Date.now(); putDoc('sb/db', db, { keep: 2 }).catch(() => {}); putDoc('sb/scrape-lock', { at: Date.now() }, { keep: 1 }).catch(() => {}); }, 40000);
  try {

  if ((db.siteV || 1) < SITES) { db.built = 0; db.siteV = SITES; log.push('rebuilding list and sites'); }
  if (!db.schools.length || Date.now() - (db.built || 0) > LIST_FRESH) { db = await discover(db, log); if (db.fresh) { db.schools.forEach(s => { delete s.site; delete s.triedTeam; delete s.searched; }); delete db.fresh; } }
  if ((db.sportsV || 1) < SPORTSV) { db.schools.forEach(s => { s.at = 0; }); db.sportsV = SPORTSV; log.push('re-checking every school for new sports'); }
  const unresolvedBefore = db.schools.filter(s => s.site === undefined).length;
  if (unresolvedBefore && !(db.wikiPause > Date.now())) await resolveSites(db, until - 5000, log);
  const resolved = unresolvedBefore - db.schools.filter(s => s.site === undefined).length + db.schools.filter(s => s.searched).length;
  // scrape schools that are due
  const isDue = s => s.site && (!s.at || Date.now() - s.at > FRESH || (s.st !== 'ok' && (s.v || 1) < PARSER));
  const due = db.schools.filter(isDue).sort((a, b) => (a.at || 0) - (b.at || 0));
  let done = 0, i = 0;
  const worker = async () => {
    while (i < due.length && Date.now() < until - 8000) {
      const s = due[i++];
      try {
        const r = await scrapeSchool(s.site, Math.min(Date.now() + 25000, until));
        s.coaches = r.coaches.length || !s.coaches?.length ? r.coaches : s.coaches; // a failed re-check keeps old data
        Object.assign(s, { dir: r.dir, st: r.st, dx: r.dx, v: PARSER, at: Date.now() });
      } catch (e) { Object.assign(s, { st: 'error', at: Date.now() }); }
      done++;
    }
  };
  // never run past the step budget: save whatever is done (a school still in flight is retried next step)
  await Promise.race([Promise.all(Array.from({ length: PAR }, worker)), new Promise(r => setTimeout(r, Math.max(0, until - Date.now())))]);
  db.updatedAt = Date.now();
  await putDoc('sb/db', db, { keep: 2 });
  const left = db.schools.filter(s => s.site === undefined || isDue(s)).length;
  log.push(`scraped ${done}, left ${left}`); if (lastWikiErr) log.push('wiki: ' + lastWikiErr);
  await putDoc('sb/scrape-log', { at: Date.now(), log, left, coaches: db.schools.reduce((n, s) => n + (s.coaches?.length || 0), 0) }, { keep: 1 });
  if (left > 0 && (done > 0 || resolved > (db.lastResolved || 0))) { db.lastResolved = resolved; await putDoc('sb/db', db, { keep: 2 }); return true; } // the next step answers right away and works in the background
  if (left > 0) { await putDoc('sb/scrape-lock', { at: 0 }, { keep: 1 }); return false; } // nothing could move (e.g. Wikipedia pause): stop; a page visit or the admin page restarts it
  await putDoc('sb/scrape-lock', { at: 0 }, { keep: 1 });
  return false;
  } finally { clearInterval(saver); }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || {};
  // chain steps through a public custom domain (*.vercel.app URLs sit behind Vercel login)
  const origin = process.env.SB_SELF_ORIGIN || 'https://getjstarpro.com';
  if (q.step) {
    if (!okTok(q.step)) return res.status(403).json({ error: 'bad step' });
    waitUntil(step(origin, true).catch(e => console.error('sb step', e)));
    return res.status(202).json({ ok: true });
  }
  if (q.kick || q.cron || (req.method === 'POST' && pinMatches(req.body?.pin))) {
    const lock = await getDoc('sb/scrape-lock').catch(() => null);
    const force = req.method === 'POST' && req.body?.force;
    if (force) { const db = await loadDb(); db.built = 0; db.schools.forEach(s => { s.at = 0; }); await putDoc('sb/db', db, { keep: 2 }); }
    if (lock?.at && Date.now() - lock.at < 75000) return res.status(200).json({ ok: true, running: true });
    waitUntil(step(origin).catch(e => console.error('sb step', e)));
    return res.status(202).json({ ok: true, started: true });
  }
  if (q.sample) { // diagnostics: schools by status, without coach contact details
    const db = await loadDb();
    const pick = db.schools.filter(s => !q.st || s.st === q.st).slice(Number(q.from) || 0, (Number(q.from) || 0) + 25);
    return res.status(200).json(pick.map(s => ({ name: s.name, div: s.div, state: s.state, team: s.team, site: s.site, st: s.st, n: s.coaches?.length || 0, dx: s.dx })));
  }
  // public progress (counts only)
  const [db, lg, lock] = await Promise.all([loadDb(), getDoc('sb/scrape-log').catch(() => null), getDoc('sb/scrape-lock').catch(() => null)]);
  if (lg?.left > 0 && Date.now() - (lock?.at || 0) > 75000 && !(db.wikiPause > Date.now() && !db.schools.some(s => s.site && !s.at))) waitUntil(step(origin).catch(e => console.error('sb step', e))); // chain stalled: restart it
  const by = {};
  for (const s of db.schools) {
    const d = by[s.div] ||= { schools: 0, sites: 0, checked: 0, withCoaches: 0, fb: 0, mbb: 0, wbb: 0, bb: 0, bsb: 0, sb: 0, msoc: 0, wsoc: 0, wvb: 0, soc: 0 };
    d.schools++; if (s.site) d.sites++; if (s.at) d.checked++; if (s.coaches?.length) d.withCoaches++;
    for (const c of s.coaches || []) d[c.sport] = (d[c.sport] || 0) + 1;
  }
  const st = {}; db.schools.forEach(s => { st[s.st || (s.site ? 'queued' : s.site === null ? 'nosite' : 'unresolved')] = (st[s.st || (s.site ? 'queued' : s.site === null ? 'nosite' : 'unresolved')] || 0) + 1; });
  return res.status(200).json({ built: db.built, updatedAt: db.updatedAt, divisions: by, status: st, last: lg });
}
