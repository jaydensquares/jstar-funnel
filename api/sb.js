// Amped Recruiting API: accounts, athlete profile, coach search, emailing coaches, outreach tracker, billing, admin.
// POST { a: <action>, ... }   Public GETs: ?a=px (open pixel), ?a=profile, ?a=unsub, ?a=reset
import { getDoc, putDoc, newId, listDocs } from '../lib/db.js';
import { sha, sendPlainEmail } from '../lib/auth.js';
import { stripe } from '../lib/stripe.js';
import { pinMatches } from '../lib/pin.js';
import { me, cookie, clear, getUser, saveUser, byEmail, bySlug, createUser, checkPassword, hashPassword, isPaid, publicMe, claimSlug, coachRows, bust, mask, search, hmac, today, sentToday, TIERS, PRICE_KEYS, ATH_SPORTS, tierOf, plan, sportsOf } from '../lib/sb/core.js';

export const maxDuration = 60;
const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const STATUSES = ['sent', 'opened', 'viewed', 'film', 'replied', 'interested', 'visit', 'offer', 'committed', 'no'];
const origin = req => `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
const outKey = uid => `sb/out/${uid}`;
const getOut = async uid => (await getDoc(outKey(uid)).catch(() => null)) || { items: [] };

const ATH = {
  first: 40, last: 40, sport: 10, position: 60, gradYear: 4, height: 10, weight: 10, school: 80, city: 60, state: 2, gpa: 5, sat: 5, act: 3,
  club: 80, coachName: 80, coachEmail: 120, stats: 1500, bio: 1500, film: 300, film2: 300, film3: 300, twitter: 60, instagram: 60, hudl: 300, maxpreps: 300,
  contactEmail: 120, contactPhone: 30, showPhone: 1, majors: 120, forty: 6, vertical: 6, wingspan: 10, photo: 300,
  bt: 10, sixty: 6, exitVelo: 6, throwVelo: 6, pitchVelo: 12, popTime: 6, foot: 10,
};
function cleanAthlete(a = {}) {
  const o = {};
  for (const [k, n] of Object.entries(ATH)) if (a[k] != null && a[k] !== '') o[k] = str(a[k], n);
  for (const k of ['film', 'film2', 'film3', 'hudl', 'maxpreps', 'photo']) if (o[k] && !/^https:\/\/[^\s]+$/i.test(o[k])) delete o[k];
  if (o.contactEmail && !EMAIL.test(o.contactEmail)) delete o.contactEmail;
  if (o.coachEmail && !EMAIL.test(o.coachEmail)) delete o.coachEmail;
  if (o.sport && !ATH_SPORTS.includes(o.sport)) delete o.sport;
  return o;
}
function publicProfile(u) {
  const a = u.athlete || {};
  const { contactPhone, showPhone, coachEmail, ...pub } = a;
  return { ...pub, ...(showPhone === '1' && contactPhone ? { contactPhone } : {}), ...(coachEmail ? { coachEmail } : {}), name: [a.first, a.last].filter(Boolean).join(' '), slug: u.slug, contactEmail: a.contactEmail || u.email };
}

async function ai(system, user, max = 900) {
  if (!process.env.ANTHROPIC_API_KEY) throw Object.assign(new Error('AI writing isn\'t set up yet.'), { http: 503 });
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: process.env.ASSIST_MODEL || 'claude-sonnet-5-5', max_tokens: max, system, messages: [{ role: 'user', content: user }] }),
  });
  if (!r.ok) { console.error('sb ai', r.status, (await r.text()).slice(0, 200)); throw new Error('AI is busy. Try again.'); }
  return ((await r.json()).content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim();
}
const filmLeft = u => { const p = plan(u); return p.filmLifetime ? p.film - (u.film?.ever || 0) : p.film - (u.film?.month === new Date().toISOString().slice(0, 7) ? u.film.n : 0); };
const FILM_PROMPT = `You are an experienced college scout and position coach reviewing a high school recruit's film. You get still frames pulled evenly from a short clip, plus the athlete's sport and position.
Rules:
- Only describe what the frames actually show: body position, stance, footwork, hand placement, spacing, effort, size relative to others, the play result if visible. Frames are snapshots, so don't claim to see speed or timing you can't see; say so where it matters.
- Talk to the athlete directly, like a good coach: specific, honest, encouraging, no hype.
- Strengths and fixes must be concrete and tied to frame times (e.g. "At 3.2s your pad level is high coming out of the stance").
- Drills: practical drills that fix the issues you found.
- moments: the best 1 to 4 frame times a coach should see first (use them to order a highlight reel).
- coachLine: one sentence the athlete could put in an email to a coach about this clip, factual, no exaggeration.
- confidence: one short sentence on how much the frames allowed you to judge (blurry, far away, wrong angle, etc).
- Never invent stats, speed numbers, offers or rankings. Never guess which college level they'll play at.
Return JSON only: {"title": "...", "summary": "...", "strengths": ["..."], "improve": ["..."], "drills": ["..."], "moments": [{"t": 3.2, "note": "..."}], "coachLine": "...", "confidence": "..."}`;
const SPORT_NAME = { fb: 'football', mbb: "men's basketball", wbb: "women's basketball", bsb: 'baseball', sb: 'softball', msoc: "men's soccer", wsoc: "women's soccer" };
function facts(u) {
  const a = u.athlete || {};
  return [
    `Athlete: ${a.first || ''} ${a.last || ''}`, a.sport && `Sport: ${SPORT_NAME[a.sport]}`, a.position && `Position: ${a.position}`, a.gradYear && `Class of ${a.gradYear}`,
    a.height && `Height: ${a.height}`, a.weight && `Weight: ${a.weight}`, a.forty && `40-yard dash: ${a.forty}`, a.bt && `Bats/throws: ${a.bt}`, a.sixty && `60-yard dash: ${a.sixty}`, a.exitVelo && `Exit velo: ${a.exitVelo} mph`, a.throwVelo && `Throwing velo: ${a.throwVelo} mph`, a.pitchVelo && `Pitching velo: ${a.pitchVelo}`, a.popTime && `Pop time: ${a.popTime}`, a.foot && `Dominant foot: ${a.foot}`, a.vertical && `Vertical: ${a.vertical}`, a.wingspan && `Wingspan: ${a.wingspan}`,
    a.school && `High school: ${a.school}${a.city ? `, ${a.city}` : ''}${a.state ? `, ${a.state}` : ''}`, a.club && `Club/AAU/7v7: ${a.club}`,
    a.gpa && `GPA: ${a.gpa}`, a.sat && `SAT: ${a.sat}`, a.act && `ACT: ${a.act}`, a.majors && `Interested in studying: ${a.majors}`,
    a.stats && `Stats/honors: ${a.stats}`, a.bio && `About: ${a.bio}`, a.coachName && `High school coach: ${a.coachName}${a.coachEmail ? ` (${a.coachEmail})` : ''}`,
    `Who is writing: ${u.role === 'parent' ? `the athlete's parent, ${u.name}` : 'the athlete'}`,
  ].filter(Boolean).join('\n');
}

function merge(t, c, u) {
  const last = (c.name || '').split(' ').filter(w => !/^(jr|sr|ii|iii|iv)\.?$/i.test(w)).pop() || '';
  const a = u.athlete || {};
  return String(t).replace(/\{\{\s*coach\s*\}\}/gi, last ? `Coach ${last}` : 'Coach').replace(/\{\{\s*school\s*\}\}/gi, c.school).replace(/\{\{\s*first\s*\}\}/gi, a.first || '').replace(/\{\{\s*position\s*\}\}/gi, a.position || '');
}
const unsubLink = (o, email) => `${o}/api/sb?a=unsub&e=${Buffer.from(email).toString('base64url')}&k=${hmac('u:' + email)}`;
function emailHtml(body, link, pixel, unsub, a) {
  const paras = esc(body).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px;font:15px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:#222">${p.replace(/\n/g, '<br>')}</p>`).join('');
  return `<div style="max-width:580px">${paras}<p style="margin:18px 0"><a href="${link}" style="display:inline-block;background:#0b1f4b;color:#fff;text-decoration:none;font:600 14px -apple-system,Segoe UI,Arial,sans-serif;padding:11px 18px;border-radius:6px">View my recruiting profile${a.film ? ' &amp; film' : ''}</a></p><p style="margin:26px 0 0;font:12px/1.5 Arial,sans-serif;color:#999">Sent with Amped Recruiting for ${esc([a.first, a.last].filter(Boolean).join(' '))}. Replies go straight to the family. <a href="${unsub}" style="color:#999">Don't want recruiting emails from Amped Recruiting athletes?</a></p><img src="${pixel}" width="1" height="1" alt="" style="display:block;border:0"></div>`;
}

// The owner's own Amped Recruiting account (full access). Uses NOTIFY_EMAIL if set, so it's the same account as signing up with that email.
export async function ownerAccount() {
  const email = String(process.env.NOTIFY_EMAIL || '').split(/[,\s]+/).find(e => e.includes('@'))?.toLowerCase() || 'owner@ampedrecruiting.com';
  let u = await byEmail(email);
  if (!u) u = await createUser({ email, password: newId() + newId(), name: 'Jayden Squares', role: 'athlete' });
  if (!u.comp) u = await saveUser({ ...u, comp: true });
  return u;
}
export const ownerLink = () => { const x = Date.now() + 5 * 6e4; return `${process.env.SB_PUBLIC_URL || 'https://scoutbound.getjstarpro.com'}/api/sb?a=owner&x=${x}&k=${hmac('own:' + x, 32)}`; };

async function sendReset(u, o) {
  const exp = Date.now() + 36e5, k = hmac(`r:${u.id}:${exp}:${u.pw}`, 32);
  const link = `${o}/reset?u=${u.id}&x=${exp}&k=${k}`;
  await sendPlainEmail(u.email, 'Reset your Amped Recruiting password', `Reset your password (link works for 1 hour): ${link}\n\nIf you didn't ask for this, ignore this email.`, null, null, 'Amped Recruiting');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  const q = req.query || {};
  try {
    /* ── Public GETs ── */
    if (req.method === 'GET') {
      if (q.a === 'px') { // email open
        res.setHeader('Content-Type', 'image/gif'); res.status(200).send(GIF);
        if (q.k === hmac(`px:${q.u}:${q.o}`, 16)) {
          const d = await getOut(q.u); const it = d.items.find(i => i.id === q.o);
          if (it) { it.opens = (it.opens || 0) + 1; it.lastOpen = Date.now(); if (it.status === 'sent') it.status = 'opened'; await putDoc(outKey(q.u), d, { keep: 2 }); }
        }
        return;
      }
      if (q.a === 'profile') {
        const u = await bySlug(str(q.slug, 40));
        if (!u || u.athlete?.hidden) return res.status(404).json({ error: 'Profile not found.' });
        if (q.r && /^[a-z0-9]{6,32}$/.test(q.r)) {
          const d = await getOut(u.id); const it = d.items.find(i => i.id === q.r);
          if (it) { it.views = (it.views || 0) + 1; it.lastView = Date.now(); if (['sent', 'opened'].includes(it.status)) it.status = 'viewed'; await putDoc(outKey(u.id), d, { keep: 2 }); }
        }
        return res.status(200).json({ profile: publicProfile(u) });
      }
      if (q.a === 'filmview') { // a coach pressed play on the profile film
        res.status(204).end();
        const u = await bySlug(str(q.slug, 40));
        if (u && q.r && /^[a-z0-9]{6,32}$/.test(q.r)) {
          const d = await getOut(u.id); const it = d.items.find(i => i.id === q.r);
          if (it) { it.films = (it.films || 0) + 1; it.lastFilm = Date.now(); if (['sent', 'opened', 'viewed'].includes(it.status)) it.status = 'film'; await putDoc(outKey(u.id), d, { keep: 2 }); }
        }
        return;
      }
      if (q.a === 'owner') { // one-click owner sign-in from the admin pages (link works for 5 minutes)
        const x = Number(q.x);
        if (!(x > Date.now() && x < Date.now() + 6 * 6e4) || q.k !== hmac('own:' + x, 32)) { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.status(400).send('<p style="font-family:system-ui;padding:40px">That link expired. Open it again from the admin page.</p>'); }
        const u = await ownerAccount();
        res.setHeader('Set-Cookie', cookie(u.id));
        res.setHeader('Location', '/app'); return res.status(302).end();
      }
      if (q.a === 'unsub') {
        let email = ''; try { email = Buffer.from(String(q.e || ''), 'base64url').toString(); } catch {}
        const ok = email && q.k === hmac('u:' + email);
        if (ok) { const d = (await getDoc('sb/optout').catch(() => null)) || { list: [] }; const h = sha(email.toLowerCase()); if (!d.list.includes(h)) { d.list.push(h); await putDoc('sb/optout', d, { keep: 2 }); bust(); } }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.status(ok ? 200 : 400).send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Amped Recruiting</title><body style="font-family:system-ui;max-width:480px;margin:80px auto;padding:0 20px;color:#222"><h1 style="font-size:22px">${ok ? "Done. You're off the list." : 'That link didn’t work'}</h1><p>${ok ? 'Amped Recruiting athletes won’t be able to email you through Amped Recruiting anymore. Athletes and families who already wrote you can still reply directly.' : 'Reply to the email and ask to be removed, and we’ll take care of it.'}</p></body>`);
      }
      return res.status(400).json({ error: 'Unknown request.' });
    }
    if (req.method !== 'POST') return res.status(405).end();
    const b = req.body || {}, o = origin(req);

    /* ── Accounts ── */
    if (b.a === 'signup') {
      const email = str(b.email, 120).toLowerCase(), pw = String(b.password || ''), name = str(b.name, 80);
      if (!EMAIL.test(email)) return res.status(400).json({ error: 'Enter a valid email.' });
      if (pw.length < 8) return res.status(400).json({ error: 'Password needs at least 8 characters.' });
      if (!name) return res.status(400).json({ error: 'Enter your name.' });
      if (!b.agree) return res.status(400).json({ error: 'Please accept the terms.' });
      if (await byEmail(email)) return res.status(409).json({ error: 'That email already has an account. Log in instead.' });
      const u = await createUser({ email, password: pw, name, role: b.role });
      if (u.role === 'athlete') { const [first, ...rest] = name.split(' '); u.athlete = { first, last: rest.join(' ') }; }
      u.athlete.sport = ATH_SPORTS.includes(b.sport) ? b.sport : undefined;
      await saveUser(u);
      res.setHeader('Set-Cookie', cookie(u.id));
      sendPlainEmail(email, 'Welcome to Amped Recruiting', `Welcome to Amped Recruiting, ${name.split(' ')[0]}.\n\n1. Fill out the recruiting profile: ${o}/app#profile\n2. Find coaches by division, state and position: ${o}/app#coaches\n3. Email them in one click and see who opens and watches your film.\n\nAmped Recruiting`, null, null, 'Amped Recruiting').catch(() => {});
      return res.status(200).json({ ok: true });
    }
    if (b.a === 'login') {
      const u = await byEmail(str(b.email, 120));
      if (!u || !checkPassword(String(b.password || ''), u.pw)) return res.status(401).json({ error: 'Wrong email or password.' });
      res.setHeader('Set-Cookie', cookie(u.id));
      return res.status(200).json({ ok: true });
    }
    if (b.a === 'logout') { res.setHeader('Set-Cookie', clear()); return res.status(200).json({ ok: true }); }
    if (b.a === 'forgot') {
      const u = await byEmail(str(b.email, 120));
      if (u) await sendReset(u, o).catch(e => console.error('sb reset', e.message));
      return res.status(200).json({ ok: true });
    }
    if (b.a === 'reset') {
      const u = await getUser(str(b.u, 32)); const exp = Number(b.x);
      if (!u || !(exp > Date.now()) || b.k !== hmac(`r:${u.id}:${exp}:${u.pw}`, 32)) return res.status(400).json({ error: 'This reset link expired. Ask for a new one.' });
      if (String(b.password || '').length < 8) return res.status(400).json({ error: 'Password needs at least 8 characters.' });
      await saveUser({ ...u, pw: hashPassword(String(b.password)) });
      res.setHeader('Set-Cookie', cookie(u.id));
      return res.status(200).json({ ok: true });
    }

    /* ── Admin (PIN) ── */
    if (b.a?.startsWith('admin')) {
      if (!pinMatches(b.pin)) return res.status(401).json({ error: 'Wrong PIN.' });
      const c = await coachRows();
      if (b.a === 'adminExport') {
        const rows = search(c.rows, b.f || {});
        const csv = ['School,Division,State,Conference,Sport,Name,Title,Email,Phone', ...rows.map(r => [r.school, r.div, r.state, r.conf, r.sport, r.name, r.title, r.email, r.phone].map(v => `"${String(v || '').replace(/"/g, '""')}"`).join(','))].join('\n');
        return res.status(200).json({ csv, n: rows.length });
      }
      if (b.a === 'adminOwner') { await ownerAccount(); res.setHeader('Set-Cookie', cookie((await ownerAccount()).id)); return res.status(200).json({ url: '/app' }); }
      if (b.a === 'adminComp') {
        const u = await byEmail(str(b.email, 120)); if (!u) return res.status(404).json({ error: 'No account with that email.' });
        await saveUser({ ...u, comp: !!b.on, compTier: TIERS[b.tier] ? b.tier : 'max' }); return res.status(200).json({ ok: true });
      }
      if (b.a === 'adminSponsor') {
        const u = await byEmail(str(b.email, 120)); if (!u?.sponsor) return res.status(404).json({ error: 'No application from that email.' });
        const status = b.status === 'approved' ? 'approved' : 'declined';
        await saveUser({ ...u, sponsor: { ...u.sponsor, status, decidedAt: Date.now() } });
        const o2 = origin(req);
        if (status === 'approved') sendPlainEmail(u.email, "You're a Amped Recruiting sponsored athlete", `Good news: you're approved as a Amped Recruiting sponsored athlete.\n\nYou get every Max feature (3 sports, 50 coach emails a day, AI emails, film breakdowns and full tracking) for $50 a month plus the $200 setup.\n\nStart here: ${o2}/app#account\n\nThe deal: post about Amped Recruiting on your socials at least twice a month, tag us, and keep your Amped Recruiting profile link in your bio.\n\nAmped Recruiting`, null, null, 'Amped Recruiting').catch(() => {});
        return res.status(200).json({ ok: true });
      }
      const users = (await listDocs('sb/users').catch(() => [])).filter(x => !x.deleted);
      const bySport = {}; for (const r of c.rows) bySport[`${r.div} ${r.sport}`] = (bySport[`${r.div} ${r.sport}`] || 0) + 1;
      return res.status(200).json({ coaches: c.rows.length, schools: c.schools, updatedAt: c.updatedAt, bySport, users: users.map(u => ({ email: u.email, name: u.name, role: u.role, paid: isPaid(u), tier: tierOf(u), comp: !!u.comp, createdAt: u.createdAt, athlete: [u.athlete?.first, u.athlete?.last].filter(Boolean).join(' '), sport: u.athlete?.sport, sponsor: u.sponsor || null })).sort((x, y) => y.createdAt - x.createdAt) });
    }

    /* ── Signed in ── */
    let u = await me(req);
    if (!u) return res.status(401).json({ error: 'Log in first.' });

    if (b.a === 'me') {
      const c = await coachRows();
      return res.status(200).json({ me: publicMe(u), db: { coaches: c.rows.length, updatedAt: c.updatedAt } });
    }
    if (b.a === 'saveProfile') {
      const athlete = cleanAthlete(b.athlete);
      athlete.hidden = b.athlete?.hidden ? true : undefined;
      if (!u.slug || b.renameSlug) u.slug = await claimSlug(u, [athlete.first, athlete.last, athlete.gradYear].filter(Boolean).join(' '));
      u = await saveUser({ ...u, athlete, name: str(b.name, 80) || u.name });
      return res.status(200).json({ me: publicMe(u) });
    }
    if (b.a === 'search') {
      const mine = sportsOf(u), f = { ...(b.f || {}) };
      if (!f.sport || !mine.includes(f.sport)) {
        if (mine.length && f.sport) return res.status(403).json({ error: `Your ${plan(u).name} plan covers ${mine.length} sport${mine.length > 1 ? 's' : ''}. Change your sports or upgrade on the Account page.`, locked: true });
        f.sport = mine[0] || f.sport || 'fb';
      }
      b.f = f;
      const c = await coachRows();
      const all = search(c.rows, b.f || {});
      const sent = new Set((await getOut(u.id)).items.map(i => i.coachId));
      const page = Math.max(0, Number(b.page) || 0), per = 100;
      const paid = isPaid(u);
      const rows = all.slice(page * per, page * per + per).map(r => ({ ...r, email: paid ? r.email : mask(r.email), phone: paid ? r.phone : '', sent: sent.has(r.id) }));
      return res.status(200).json({ rows, total: all.length, page, per, paid });
    }
    if (b.a === 'draft') {
      if (!plan(u).ai) return res.status(402).json({ error: 'AI email writing is on Pro and Max. Write your own email, or upgrade on the Account page.' });
      const a = u.athlete || {};
      if (!a.first || !a.sport || !a.position || !a.gradYear) return res.status(400).json({ error: 'Fill in name, sport, position and class year on your profile first.' });
      const text = await ai(`You write short first-contact emails from a high school recruit (or their parent) to a college coach. Rules:
- 120 to 170 words. Plain, confident, respectful, like a real teenager who prepared. No hype words, no emojis, no exclamation marks in a row.
- Use these placeholders exactly where they fit: {{coach}} for the coach's name (e.g. "Coach Smith") and {{school}} for the college.
- Open with who they are (name, class year, position, high school, city/state) and one line on why {{school}}.
- Give 2 or 3 of the strongest real facts (measurables, stats, honors, GPA). Never invent facts not given.
- Say the film and full profile are linked below. Ask one clear question (camp dates, what they look for at the position, or whether they're recruiting the class).
- Include the high school coach's name and email as a reference if given.
- Sign with the athlete's full name, class year, position, and contact email/phone if given.
- If the parent is writing, write it from the parent in first person about their child.
Return JSON only: {"subject": "...", "body": "..."}. Subject format like: "2027 QB | John Smith | Dallas, TX | 3.8 GPA".`, facts(u) + (b.tone ? `\nTone: ${str(b.tone, 60)}` : ''));
      let j = null; try { j = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] || ''); } catch {}
      if (!j?.body) return res.status(502).json({ error: 'AI could not write that. Try again.' });
      return res.status(200).json({ subject: str(j.subject, 150), body: str(j.body, 4000) });
    }
    if (b.a === 'send') {
      if (!isPaid(u)) return res.status(402).json({ error: 'Pick a plan to email coaches.' });
      const DAILY = plan(u).daily;
      const a = u.athlete || {};
      if (!u.slug || !a.first) return res.status(400).json({ error: 'Save your profile first so coaches have something to look at.' });
      const subject = str(b.subject, 150), body = str(b.body, 5000);
      if (!subject || body.length < 40) return res.status(400).json({ error: 'Write a subject and a message first.' });
      const ids = [...new Set([].concat(b.ids || []).map(x => str(x, 20)))].slice(0, 100);
      const left = DAILY - sentToday(u);
      if (left <= 0) return res.status(429).json({ error: `You've sent your ${DAILY} emails for today on ${plan(u).name}. More tomorrow${tierOf(u) === 'starter' ? ', or upgrade to Pro for 15 a day' : tierOf(u) === 'pro' ? ', or upgrade to Max for 50 a day' : ''}.` });
      const c = await coachRows();
      const out = await getOut(u.id);
      const already = new Set(out.items.filter(i => Date.now() - i.sentAt < 30 * 864e5).map(i => i.coachId));
      const mine = sportsOf(u), gen = { bb: ['mbb', 'wbb'], soc: ['msoc', 'wsoc'] };
      const targets = ids.map(id => c.rows.find(r => r.id === id)).filter(r => r && !already.has(r.id) && (mine.includes(r.sport) || (gen[r.sport] || []).some(x => mine.includes(x)))).slice(0, left);
      if (!targets.length) return res.status(400).json({ error: 'No new coaches selected (you already emailed these in the last 30 days).' });
      const replyTo = a.contactEmail || u.email, from = [a.first, a.last].filter(Boolean).join(' ') || u.name;
      let sent = 0; const errors = [];
      for (const t of targets) {
        const id = newId();
        const link = `${o}/p/${u.slug}?r=${id}`, pixel = `${o}/api/sb?a=px&u=${u.id}&o=${id}&k=${hmac(`px:${u.id}:${id}`, 16)}`;
        const sub = merge(subject, t, u), txt = merge(body, t, u);
        try {
          await sendPlainEmail(t.email, sub, `${txt}\n\nRecruiting profile and film: ${link}\n\n—\nSent with Amped Recruiting. To stop recruiting emails from Amped Recruiting athletes: ${unsubLink(o, t.email)}`, emailHtml(txt, link, pixel, unsubLink(o, t.email), a), replyTo, from);
          out.items.unshift({ id, coachId: t.id, coach: t.name, title: t.title, school: t.school, div: t.div, state: t.state, sport: t.sport, email: t.email, subject: sub, sentAt: Date.now(), status: 'sent', opens: 0, views: 0 });
          sent++;
        } catch (e) { errors.push(t.school); console.error('sb send', e.message); }
      }
      out.items = out.items.slice(0, 3000);
      await putDoc(outKey(u.id), out, { keep: 2 });
      const fresh = await getUser(u.id);
      await saveUser({ ...fresh, sends: { day: today(), n: sentToday(fresh) + sent } });
      return res.status(200).json({ sent, failed: errors.length, skipped: ids.length - targets.length });
    }
    if (b.a === 'filmList') return res.status(200).json({ items: (await getDoc(`sb/film/${u.id}`).catch(() => null))?.items || [], left: filmLeft(u) });
    if (b.a === 'filmDelete') {
      const d = (await getDoc(`sb/film/${u.id}`).catch(() => null)) || { items: [] };
      d.items = d.items.filter(i => i.id !== b.id); await putDoc(`sb/film/${u.id}`, d, { keep: 2 });
      return res.status(200).json({ ok: true });
    }
    if (b.a === 'filmAnalyze') {
      if (filmLeft(u) <= 0) { const p = plan(u); return res.status(tierOf(u) === 'max' || tierOf(u) === 'sponsored' ? 429 : 402).json({ error: p.filmLifetime ? 'Your free film breakdown is used. Pro gets 5 a month, Max gets 20.' : `You've used your ${p.film} film breakdown${p.film === 1 ? '' : 's'} this month.${tierOf(u) === 'starter' ? ' Pro gets 5 a month, Max gets 20.' : tierOf(u) === 'pro' ? ' Max gets 20 a month.' : ' More on the 1st.'}` }); }
      const frames = [].concat(b.frames || []).filter(f => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(f) && f.length < 400000).slice(0, 12);
      if (frames.length < 4) return res.status(400).json({ error: 'Couldn\'t read that clip. Try an MP4 or MOV under 2 minutes.' });
      const times = [].concat(b.times || []).map(Number).slice(0, frames.length);
      const a = u.athlete || {};
      const ctx = [`Sport: ${SPORT_NAME[a.sport] || 'unknown'}`, a.position && `Position: ${a.position}`, a.gradYear && `Class of ${a.gradYear}`, a.height && `Height: ${a.height}`, a.weight && `Weight: ${a.weight}`, b.note && `Athlete's note about this clip: ${str(b.note, 300)}`, `Clip length: ${Math.round(Number(b.duration) || 0)} seconds`].filter(Boolean).join('\n');
      const content = [{ type: 'text', text: `${ctx}\n\nThese are ${frames.length} still frames taken evenly from the athlete's clip, in order. The time of each frame in seconds: ${times.map(t => t.toFixed(1)).join(', ')}.` }];
      frames.forEach((f, k) => { content.push({ type: 'text', text: `Frame ${k + 1} at ${(times[k] || 0).toFixed(1)}s:` }); content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.split(',')[1] } }); });
      content.push({ type: 'text', text: 'Write the breakdown now. Return JSON only.' });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'AI film breakdown isn\'t set up yet.' });
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: process.env.ASSIST_MODEL || 'claude-sonnet-5-5', max_tokens: 1800, system: FILM_PROMPT, messages: [{ role: 'user', content }] }),
      });
      if (!r.ok) { console.error('sb film', r.status, (await r.text()).slice(0, 300)); return res.status(502).json({ error: 'AI is busy. Try again in a minute.' }); }
      const t = ((await r.json()).content || []).filter(c => c.type === 'text').map(c => c.text).join('');
      let rep = null; try { rep = JSON.parse(t.match(/\{[\s\S]*\}/)?.[0] || ''); } catch {}
      if (!rep?.summary) return res.status(502).json({ error: 'AI couldn\'t break down that clip. Try a clearer one.' });
      const clean = { title: str(rep.title, 80), summary: str(rep.summary, 900), strengths: [].concat(rep.strengths || []).map(x => str(x, 220)).slice(0, 6), improve: [].concat(rep.improve || []).map(x => str(x, 220)).slice(0, 6), drills: [].concat(rep.drills || []).map(x => str(x, 220)).slice(0, 5), moments: [].concat(rep.moments || []).map(m => ({ t: Number(m.t) || 0, note: str(m.note, 160) })).slice(0, 6), coachLine: str(rep.coachLine, 240), confidence: str(rep.confidence, 200) };
      const d = (await getDoc(`sb/film/${u.id}`).catch(() => null)) || { items: [] };
      const item = { id: newId(), at: Date.now(), name: str(b.name, 100), duration: Number(b.duration) || 0, thumb: typeof b.thumb === 'string' && b.thumb.length < 40000 && b.thumb.startsWith('data:image/jpeg;base64,') ? b.thumb : null, report: clean };
      d.items.unshift(item); d.items = d.items.slice(0, 60);
      await putDoc(`sb/film/${u.id}`, d, { keep: 2 });
      const fresh = await getUser(u.id); const m = new Date().toISOString().slice(0, 7);
      await saveUser({ ...fresh, film: { month: m, n: (fresh.film?.month === m ? fresh.film.n : 0) + 1, ever: (fresh.film?.ever || 0) + 1 } });
      return res.status(200).json({ item, left: filmLeft({ ...fresh, film: { month: m, n: (fresh.film?.month === m ? fresh.film.n : 0) + 1, ever: (fresh.film?.ever || 0) + 1 } }) });
    }
    if (b.a === 'outreach') {
      const items = (await getOut(u.id)).items;
      if (plan(u).tracking) return res.status(200).json({ items, tracking: true });
      return res.status(200).json({ items: items.map(({ views, films, lastView, lastFilm, ...i }) => ({ ...i, status: ['viewed', 'film'].includes(i.status) ? 'opened' : i.status })), tracking: false });
    }
    if (b.a === 'setSports') {
      const want = [...new Set([].concat(b.sports || []).filter(x => ATH_SPORTS.includes(x)))];
      if (!want.length) return res.status(400).json({ error: 'Pick at least one sport.' });
      const max = plan(u).sports;
      if (want.length > max) return res.status(403).json({ error: `${plan(u).name} covers ${max} sport${max > 1 ? 's' : ''}. Upgrade to add more.` });
      u = await saveUser({ ...u, athlete: { ...(u.athlete || {}), sport: want[0] }, sports: want.slice(1) });
      return res.status(200).json({ me: publicMe(u) });
    }
    if (b.a === 'sponsorApply') {
      if (u.sponsor?.status === 'approved') return res.status(400).json({ error: 'You\'re already approved.' });
      const ap = { instagram: str(b.instagram, 60), tiktok: str(b.tiktok, 60), x: str(b.x, 60), youtube: str(b.youtube, 120), followers: str(b.followers, 30), why: str(b.why, 800) };
      if (!ap.instagram && !ap.tiktok && !ap.x && !ap.youtube) return res.status(400).json({ error: 'Add at least one social account.' });
      if (!b.agree || !b.nil) return res.status(400).json({ error: 'Please confirm the marketing agreement and NIL rules.' });
      u = await saveUser({ ...u, sponsor: { ...ap, status: 'pending', at: Date.now(), guardian: str(b.guardian, 80) } });
      const to = String(process.env.NOTIFY_EMAIL || '').split(/[,\s]+/).find(e => e.includes('@'));
      if (to) sendPlainEmail(to, `Amped Recruiting sponsored athlete application: ${u.name}`, `${u.name} (${u.email}) applied to be a sponsored athlete.\n\nInstagram: ${ap.instagram || '-'}\nTikTok: ${ap.tiktok || '-'}\nX: ${ap.x || '-'}\nYouTube: ${ap.youtube || '-'}\nFollowers: ${ap.followers || '-'}\nWhy: ${ap.why || '-'}\n\nApprove or decline: ${o}/admin`, null, null, 'Amped Recruiting').catch(() => {});
      return res.status(200).json({ me: publicMe(u) });
    }
    if (b.a === 'track') {
      const d = await getOut(u.id); const it = d.items.find(i => i.id === b.id);
      if (!it) return res.status(404).json({ error: 'Not found.' });
      if (b.status && STATUSES.includes(b.status)) it.status = b.status;
      if (b.notes != null) it.notes = str(b.notes, 1000);
      await putDoc(outKey(u.id), d, { keep: 2 });
      return res.status(200).json({ ok: true, item: it });
    }
    if (b.a === 'checkout' || b.a === 'portal') {
      if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Payments aren’t set up yet.' });
      if (!u.stripeCustomerId) {
        const cu = await stripe('POST', 'customers', { email: u.email, name: u.name, 'metadata[app]': 'sb', 'metadata[sbuid]': u.id });
        u = await saveUser({ ...u, stripeCustomerId: cu.id });
      }
      if (b.a === 'portal') {
        const s = await stripe('POST', 'billing_portal/sessions', { customer: u.stripeCustomerId, return_url: `${o}/app#account` });
        return res.status(200).json({ url: s.url });
      }
      const tier = String(b.tier || '');
      if (!PRICE_KEYS[tier]) return res.status(400).json({ error: 'Pick a plan.' });
      if (tier === 'sponsored' && u.sponsor?.status !== 'approved') return res.status(403).json({ error: 'Sponsored is for approved athletes. Apply on the Account page.' });
      const prices = (await stripe('GET', 'prices', { lookup_keys: [PRICE_KEYS[tier], 'sb_setup_fee'], active: true, limit: 5 })).data || [];
      const price = prices.find(p => p.lookup_key === PRICE_KEYS[tier])?.id, setup = prices.find(p => p.lookup_key === 'sb_setup_fee')?.id;
      if (!price) return res.status(503).json({ error: 'That plan isn’t available yet.' });
      // Already subscribed: switch the plan on the same subscription (prorated)
      if (u.stripeSubId && isPaid(u) && !u.comp) {
        const sub = await stripe('GET', `subscriptions/${u.stripeSubId}`);
        if (sub?.id && ['active', 'trialing', 'past_due'].includes(sub.status)) {
          const item = sub.items?.data?.find(i => i.price?.recurring);
          await stripe('POST', `subscriptions/${sub.id}`, { 'items[0][id]': item.id, 'items[0][price]': price, proration_behavior: 'create_prorations', 'metadata[tier]': tier, 'metadata[app]': 'sb', 'metadata[sbuid]': u.id, cancel_at_period_end: 'false' });
          u = await saveUser({ ...u, tier });
          return res.status(200).json({ switched: true, me: publicMe(u) });
        }
      }
      const params = {
        mode: 'subscription', customer: u.stripeCustomerId, 'line_items[0][price]': price, 'line_items[0][quantity]': '1',
        success_url: `${o}/app?paid=1#coaches`, cancel_url: `${o}/app#account`, client_reference_id: u.id, allow_promotion_codes: 'true',
        'metadata[app]': 'sb', 'metadata[sbuid]': u.id, 'metadata[tier]': tier, 'subscription_data[metadata][app]': 'sb', 'subscription_data[metadata][sbuid]': u.id, 'subscription_data[metadata][tier]': tier,
      };
      if (TIERS[tier].setup && setup && !u.setupPaid) { params['line_items[1][price]'] = setup; params['line_items[1][quantity]'] = '1'; }
      const s = await stripe('POST', 'checkout/sessions', params);
      return res.status(200).json({ url: s.url });
    }
    if (b.a === 'deleteAccount') {
      if (!checkPassword(String(b.password || ''), u.pw)) return res.status(401).json({ error: 'Wrong password.' });
      if (u.slug) await putDoc(`sb/idx/slug/${u.slug}`, { uid: null }, { keep: 1 });
      await putDoc(`sb/idx/email/${sha(u.email)}`, { uid: null }, { keep: 1 });
      await saveUser({ id: u.id, deleted: Date.now(), email: '', pw: '', athlete: {} });
      res.setHeader('Set-Cookie', clear());
      return res.status(200).json({ ok: true });
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error('sb', e);
    return res.status(e.http || 500).json({ error: e.http ? e.message : 'Something went wrong. Try again.' });
  }
}
