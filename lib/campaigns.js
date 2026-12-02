// Email campaigns: multi-step email drips to a list (seller leads or cash buyers).
// Starting a campaign enrolls everyone who matches; new leads/buyers can be added by automations.
// Step 1 goes out right away, later steps on the daily job. Every email has an unsubscribe link and your address.
import crypto from 'node:crypto';
import { getDoc, putDoc, listDocs, deleteTree } from './db.js';
import { sendPlainEmail, bizOf, getUserById } from './auth.js';
import { isDemoAddress } from './demoaddr.js';

const DAY = 864e5;
export const base = sc => (sc ? `t/${sc}` : 'owner');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ekey = e => crypto.createHash('sha256').update(String(e).trim().toLowerCase()).digest('hex').slice(0, 24);
const sig = s => crypto.createHmac('sha256', process.env.SESSION_SECRET || 'x').update('cu:' + s).digest('base64url').slice(0, 22);
export const unsubToken = (sc, email) => Buffer.from(`${sc}|${String(email).toLowerCase()}`).toString('base64url') + '.' + sig(`${sc}|${String(email).toLowerCase()}`);
export const unsubParse = t => { const [p, s] = String(t || '').split('.'); try { const raw = Buffer.from(p, 'base64url').toString(); return s && sig(raw) === s ? raw.split('|') : null; } catch { return null; } };
export const isUnsub = async (sc, email) => !!(await getDoc(`${base(sc)}/unsub/${ekey(email)}`).catch(() => null));
export const markUnsub = (sc, email) => putDoc(`${base(sc)}/unsub/${ekey(email)}`, { at: Date.now() }, { keep: 1 });

export function cleanCampaign(c, prev = {}) {
  const steps = (Array.isArray(c.steps) ? c.steps : []).slice(0, 10).map((s, i) => ({
    day: i === 0 ? 0 : Math.max(1, Math.min(365, Math.round(Number(s.day) || 1))),
    subject: String(s.subject || '').trim().slice(0, 150), body: String(s.body || '').trim().slice(0, 6000),
  })).filter(s => s.subject && s.body);
  for (let i = 1; i < steps.length; i++) if (steps[i].day <= steps[i - 1].day) steps[i].day = steps[i - 1].day + 1;
  const aud = ['leads', 'buyers'].includes(c.audience) ? c.audience : 'leads';
  const f = c.filter || {};
  return {
    id: prev.id || crypto.randomBytes(6).toString('hex'), createdAt: prev.createdAt || Date.now(), updatedAt: Date.now(),
    name: String(c.name || '').trim().slice(0, 80) || 'Untitled campaign', audience: aud, steps,
    filter: aud === 'leads' ? { status: (Array.isArray(f.status) ? f.status : ['new', 'contacted']).filter(x => ['new', 'contacted', 'converted', 'dead'].includes(x)), label: (Array.isArray(f.label) ? f.label : []).filter(x => ['HOT', 'WARM', 'COLD'].includes(x)) }
      : { type: ['flipper', 'landlord', 'builder', 'any', ''].includes(f.type) ? f.type : '' },
    status: prev.status || 'draft', stats: prev.stats || { enrolled: 0, sent: 0, unsub: 0, done: 0 }, startedAt: prev.startedAt || null,
  };
}

// Who's on the list right now
export async function audience(sc, c) {
  if (c.audience === 'buyers') {
    return (await listDocs(`${base(sc)}/buyers`).catch(() => [])).filter(b => b.email && EMAIL.test(b.email) && !b.unsub && (!c.filter.type || b.type === c.filter.type || b.type === 'any'))
      .map(b => ({ kind: 'buyer', id: b.id, email: b.email.toLowerCase(), first: (b.name || '').split(' ')[0], name: b.name || '', address: b.areas || '' }));
  }
  return (await listDocs(`${base(sc)}/leads`).catch(() => [])).filter(l => l.lead?.email && EMAIL.test(l.lead.email) && !l.optOut && (!c.filter.status.length || c.filter.status.includes(l.status)) && (!c.filter.label.length || c.filter.label.includes(l.brief?.label)))
    .map(l => ({ kind: 'lead', id: l.id, email: l.lead.email.toLowerCase(), first: (l.lead.firstName || '').split(' ')[0], name: [l.lead.firstName, l.lead.lastName].filter(Boolean).join(' '), address: (l.lead.street || l.lead.address || '').split(',')[0] }));
}

const fill = (t, p, biz) => String(t).replace(/\{(first_name|name|address|company|my_name|my_phone)\}/g, (_, k) => ({ first_name: p.first || 'there', name: p.name || p.first || 'there', address: p.address || 'your property', company: biz.company, my_name: (biz.signer || '').split(' ')[0] || biz.company, my_phone: biz.phone || '' })[k] || '');

async function sendOne(sc, u, c, step, p, origin) {
  if (isDemoAddress(p.email)) return true; // demo account sample contact
  if (await isUnsub(sc, p.email)) return false;
  const biz = u ? bizOf(u) : { company: 'JStar Acquisitions', signer: 'Jayden Squares', phone: '(832) 833-0125' }, addr = [biz.company, u?.settings?.address].filter(Boolean).join(' · ');
  const subject = fill(step.subject, p, biz), body = fill(step.body, p, biz), unsub = `${origin}/api/campaigns?u=${unsubToken(sc, p.email)}`;
  await sendPlainEmail(p.email, subject, `${body}\n\n—\n${addr}\nUnsubscribe: ${unsub}`,
    `<div style="font:15px/1.6 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#282828;max-width:560px">${esc(body).replace(/\n/g, '<br>')}<p style="margin-top:28px;font-size:12px;color:#8a8a8a">${esc(addr)}<br><a href="${unsub}" style="color:#8a8a8a">Unsubscribe</a></p></div>`,
    u?.settings?.notifyEmail || u?.email || undefined, biz.company);
  return true;
}

// Enroll people who aren't on this campaign yet; returns how many were added
export async function enroll(sc, c, people, now = Date.now()) {
  const col = `${base(sc)}/cenroll/${c.id}`, have = new Set((await listDocs(col).catch(() => [])).map(e => e.key));
  let n = 0;
  for (const p of people) {
    const key = ekey(p.email); if (have.has(key)) continue; have.add(key);
    await putDoc(`${col}/${key}`, { key, ...p, step: 0, nextAt: now, joinedAt: now, done: false }, { keep: 1 }); n++;
  }
  return n;
}

// Send whatever is due for one campaign (step 1 right away, later steps by day)
export async function sendDueFor(sc, c, origin, limit = 300) {
  if (c.status !== 'active' || !c.steps.length) return { sent: 0 };
  const u = sc ? await getUserById(sc) : null; if (sc && (!u || u.disabled)) return { sent: 0 };
  const col = `${base(sc)}/cenroll/${c.id}`, now = Date.now();
  const due = (await listDocs(col).catch(() => [])).filter(e => !e.done && e.nextAt <= now + 2 * 36e5).slice(0, limit);
  let sent = 0, unsub = 0, done = 0;
  for (const e of due) {
    const step = c.steps[e.step]; if (!step) { await putDoc(`${col}/${e.key}`, { ...e, done: true }, { keep: 1 }); done++; continue; }
    let ok = false; try { ok = await sendOne(sc, u, c, step, e, origin); } catch (err) { console.error('campaign send', err.message); continue; }
    if (!ok) { unsub++; await putDoc(`${col}/${e.key}`, { ...e, done: true, stopped: 'unsubscribed' }, { keep: 1 }); continue; }
    sent++;
    const nx = c.steps[e.step + 1], isDone = !nx;
    if (isDone) done++;
    await putDoc(`${col}/${e.key}`, { ...e, step: e.step + 1, lastAt: now, done: isDone, nextAt: nx ? e.joinedAt + nx.day * DAY : null }, { keep: 1 });
  }
  if (sent || unsub || done) {
    const cur = await getDoc(`${base(sc)}/campaigns/${c.id}`).catch(() => null);
    if (cur) { cur.stats = { ...cur.stats, sent: (cur.stats.sent || 0) + sent, unsub: (cur.stats.unsub || 0) + unsub, done: (cur.stats.done || 0) + done }; await putDoc(`${base(sc)}/campaigns/${c.id}`, cur, { keep: 2 }); }
  }
  return { sent, unsub, done };
}

// Daily job: every active campaign in every account
export async function runCampaigns(origin, scopes) {
  const out = [];
  for (const sc of scopes) {
    for (const c of (await listDocs(`${base(sc)}/campaigns`).catch(() => [])).filter(c => c.status === 'active')) {
      try { out.push({ sc, id: c.id, ...(await sendDueFor(sc, c, origin)) }); } catch (e) { console.error('campaign', sc, c.id, e.message); }
    }
  }
  return out;
}
export const dropEnrollments = (sc, id) => deleteTree(`${base(sc)}/cenroll/${id}`);
