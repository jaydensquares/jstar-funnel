// Amped Recruiting accounts, sessions, plan, coach search.
import crypto from 'node:crypto';
import { getDoc, putDoc, newId } from '../db.js';
import { hashPassword, checkPassword, sha } from '../auth.js';
import { SPORTS, STATE_CODE } from './scrape.js';

// Plans. Sponsored = Max features at the Starter price, for approved athletes who promote Amped Recruiting.
export const TIERS = {
  free:      { name: 'Free',      price: 0,   setup: 0,   sports: 1, daily: 0,  ai: false, tracking: false },
  starter:   { name: 'Starter',   price: 50,  setup: 200, sports: 1, daily: 5,  ai: false, tracking: false },
  pro:       { name: 'Pro',       price: 99,  setup: 0,   sports: 2, daily: 15, ai: true,  tracking: true, trial: 7 },
  max:       { name: 'Max',       price: 300, setup: 0,   sports: 3, daily: 50, ai: true,  tracking: true },
  sponsored: { name: 'Sponsored', price: 50,  setup: 200, sports: 3, daily: 50, ai: true,  tracking: true },
};
export const PRICE_KEYS = { starter: 'sb_starter_monthly', pro: 'sb_pro_monthly', max: 'sb_max_monthly', sponsored: 'sb_sponsored_monthly' };
export const ATH_SPORTS = ['fb', 'mbb', 'wbb', 'bsb', 'sb', 'msoc', 'wsoc', 'wvb'];
export const DAILY_SEND = 50;
const COOKIE = 'sb_sess', MAX_AGE = 60 * 864e2;
const secret = () => { const s = process.env.SESSION_SECRET; if (!s || s.length < 32) throw new Error('SESSION_SECRET not set'); return s + ':sb'; };
const sign = d => crypto.createHmac('sha256', secret()).update(d).digest('base64url');
export const hmac = (d, n = 24) => crypto.createHmac('sha256', secret()).update(String(d)).digest('base64url').slice(0, n);

export function cookie(uid) {
  const body = Buffer.from(JSON.stringify({ u: uid, e: Math.floor(Date.now() / 1000) + MAX_AGE })).toString('base64url');
  return `${COOKIE}=${body}.${sign(body)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`;
}
export const clear = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
export async function me(req) {
  const raw = String(req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [body, sig] = raw.slice(COOKIE.length + 1).split('.');
  const want = body && sign(body);
  if (!sig || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { const s = JSON.parse(Buffer.from(body, 'base64url').toString()); return s.e > Date.now() / 1000 ? getUser(s.u) : null; } catch { return null; }
}

export const getUser = id => (/^[a-z0-9]{6,32}$/.test(id || '') ? getDoc(`sb/users/${id}`) : null);
export const saveUser = u => putDoc(`sb/users/${u.id}`, { ...u, updatedAt: Date.now() });
export async function byEmail(email) { const ix = await getDoc(`sb/idx/email/${sha(String(email).trim().toLowerCase())}`); return ix ? getUser(ix.uid) : null; }
export async function bySlug(slug) { const ix = /^[a-z0-9-]{3,40}$/.test(slug || '') ? await getDoc(`sb/idx/slug/${slug}`) : null; return ix ? getUser(ix.uid) : null; }

// Referral codes: 6 characters, no look-alike letters. Index key is lowercase (db keys are lowercase).
const REF_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const REF_CREDIT = 25; // dollars: friend gets this off their first payment, referrer gets it off their next one
export async function refCodeFor(u) {
  if (u.refCode) return u;
  for (let i = 0; i < 20; i++) {
    const code = Array.from({ length: 6 }, () => REF_ABC[crypto.randomInt(REF_ABC.length)]).join('');
    if (await getDoc(`sb/idx/ref/${code.toLowerCase()}`)) continue;
    await putDoc(`sb/idx/ref/${code.toLowerCase()}`, { uid: u.id }, { keep: 1 });
    return saveUser({ ...u, refCode: code });
  }
  throw new Error('could not make a referral code');
}
export async function byRef(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(c)) return null;
  const ix = await getDoc(`sb/idx/ref/${c.toLowerCase()}`);
  const u = ix?.uid ? await getUser(ix.uid) : null;
  return u && !u.deleted ? u : null;
}

export async function createUser({ email, password, name, role }) {
  const id = newId();
  const u = { id, email: email.toLowerCase(), pw: hashPassword(password), name, role: role === 'parent' ? 'parent' : 'athlete', createdAt: Date.now(), athlete: {}, slug: null, paidUntil: 0 };
  await putDoc(`sb/idx/email/${sha(u.email)}`, { uid: id }, { keep: 1 });
  await saveUser(u);
  return u;
}
export { checkPassword, hashPassword };

export const isPaid = u => !!u && (u.comp || (u.paidUntil || 0) > Date.now());
export const tierOf = u => !u ? 'free' : u.comp ? (u.compTier || 'max') : (u.paidUntil || 0) > Date.now() ? (TIERS[u.tier] ? u.tier : 'max') : 'free';
export const plan = u => TIERS[tierOf(u)];
// Free trial (Pro only): full features, but sending is capped so the trial can't be used up as free outreach
export const TRIAL_DAILY = 5;
export const onTrial = u => !u.comp && (u.trialEnd || 0) > Date.now();
export const dailyOf = u => onTrial(u) ? Math.min(TRIAL_DAILY, plan(u).daily) : plan(u).daily;
// The sports this account covers: primary sport first, then extras, capped by the plan
export function sportsOf(u) {
  const list = [u.athlete?.sport, ...(u.sports || [])].filter(x => ATH_SPORTS.includes(x));
  return [...new Set(list)].slice(0, plan(u).sports);
}
export function publicMe(u) {
  const t = tierOf(u), p = TIERS[t];
  return { id: u.id, email: u.email, name: u.name, role: u.role, athlete: u.athlete || {}, slug: u.slug, paid: isPaid(u), tier: t, plan: p, sports: sportsOf(u), chosenSports: [...new Set([u.athlete?.sport, ...(u.sports || [])].filter(Boolean))], paidUntil: u.paidUntil || 0, cancelAt: u.cancelAt || null, comp: !!u.comp, sentToday: sentToday(u), dailyLimit: dailyOf(u), hasBilling: !!u.stripeCustomerId, hasSub: !!u.stripeSubId && isPaid(u) && !u.comp, trialEligible: !u.trialUsed && !u.paidUntil && !u.comp, trialEnd: u.trialEnd > Date.now() ? u.trialEnd : null, sponsor: u.sponsor ? { status: u.sponsor.status, at: u.sponsor.at } : null, tiers: TIERS };
}
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
export const sentToday = u => (u.sends?.day === today() ? u.sends.n : 0);

export async function claimSlug(u, want) {
  let base = String(want || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'athlete';
  if (base.length < 3) base += '-sb';
  for (let i = 0; i < 30; i++) {
    const s = i ? `${base}-${i + 1}` : base;
    const ix = await getDoc(`sb/idx/slug/${s}`);
    if (!ix || ix.uid === u.id) {
      if (u.slug && u.slug !== s) await putDoc(`sb/idx/slug/${u.slug}`, { uid: null }, { keep: 1 });
      await putDoc(`sb/idx/slug/${s}`, { uid: u.id }, { keep: 1 });
      return s;
    }
  }
  return base + '-' + newId().slice(-4);
}

/* ── Coach database (cached in memory for 10 minutes) ── */
let cache = { at: 0, rows: null, schools: null };
export async function coachRows() {
  if (cache.rows && Date.now() - cache.at < 12e4 && (cache.rows.length || Date.now() - cache.at < 15e3)) return cache;
  const db = (await getDoc('sb/db').catch(() => null)) || { schools: [] };
  const opt = (await getDoc('sb/optout').catch(() => null))?.list || [];
  const out = new Set(opt);
  const rows = [];
  for (const s of db.schools) for (const c of s.coaches || []) {
    if (out.has(sha(c.email))) continue;
    rows.push({ id: c.id, sid: s.id, name: c.name, title: c.title, email: c.email, phone: c.phone || '', sport: c.sport, school: s.name, div: s.div, state: STATE_CODE[s.state] || s.state || '', conf: s.conf || '', city: s.city || '', head: /^head (?:[a-z' ]+ )?coach$/i.test(c.title.trim()) && !/assistant|associate/i.test(c.title) });
  }
  cache = { at: Date.now(), rows, schools: db.schools.length, updatedAt: db.updatedAt };
  return cache;
}
export const bust = () => { cache.at = 0; };
export const mask = e => { const [a, d] = String(e).split('@'); return (a[0] || '') + '•••@' + d; };

const POS = {
  qb: /quarterback|\bqb/i, rb: /running back|\brb\b/i, wr: /wide receiver|receivers|\bwr\b/i, te: /tight end|\bte\b/i, ol: /offensive line|\bol\b/i,
  dl: /defensive line|\bdl\b|defensive tackle|defensive end/i, lb: /linebacker|\blb/i, db: /defensive back|secondary|cornerback|safet|\bdb\b|\bcb\b/i,
  st: /special teams|kick/i, oc: /offensive coordinator/i, dc: /defensive coordinator/i, rec: /recruit|personnel/i,
};
export function search(rows, f = {}) {
  const sp = f.sport, divs = new Set([].concat(f.div || []).filter(Boolean)), states = new Set([].concat(f.state || []).filter(Boolean).map(s => s.toUpperCase()));
  const q = String(f.q || '').toLowerCase().trim();
  return rows.filter(r =>
    (!sp || r.sport === sp || (r.sport === 'bb' && (sp === 'mbb' || sp === 'wbb')) || (r.sport === 'soc' && (sp === 'msoc' || sp === 'wsoc'))) &&
    (!divs.size || divs.has(r.div)) && (!states.size || states.has(r.state)) &&
    (!f.headOnly || r.head) && (!f.pos || !POS[f.pos] || POS[f.pos].test(r.title) || (f.withHead && r.head)) &&
    (!q || r.school.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.conf.toLowerCase().includes(q) || r.city.toLowerCase().includes(q)));
}
export { SPORTS };
