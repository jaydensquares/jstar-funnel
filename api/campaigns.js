// Email campaigns API. GET ?u=<token> is the unsubscribe link in every campaign email.
import { getActor, sendPlainEmail } from '../lib/auth.js';
import { getDoc, putDoc, listDocs, deleteDoc } from '../lib/db.js';
import { base, cleanCampaign, audience, enroll, sendDueFor, unsubParse, markUnsub, dropEnrollments } from '../lib/campaigns.js';

export const maxDuration = 300;
const originOf = req => `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
const page = msg => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences</title><body style="font-family:system-ui;max-width:460px;margin:60px auto;padding:0 20px;color:#222;text-align:center"><h2>${msg}</h2></body>`;
const ID = /^[a-f0-9]{12}$/;

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const p = unsubParse(req.query?.u); res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (!p) return res.status(400).send(page('This link is invalid.'));
    const [sc, email] = p; await markUnsub(sc, email);
    // A buyer who unsubscribes also stops getting deal blasts
    for (const b of (await listDocs(`${base(sc)}/buyers`).catch(() => [])).filter(b => (b.email || '').toLowerCase() === email)) await putDoc(`${base(sc)}/buyers/${b.id}`, { ...b, unsub: true });
    return res.status(200).send(page("You're unsubscribed. You won't get these emails anymore."));
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {}, actor = await getActor(req, b); if (!actor) return res.status(401).json({ error: 'Log in again.' });
  const sc = actor.scope, col = `${base(sc)}/campaigns`, origin = originOf(req);

  if (b.action === 'list') return res.status(200).json({ campaigns: (await listDocs(col).catch(() => [])).sort((a, z) => z.updatedAt - a.updatedAt) });
  if (b.action === 'count') { const c = cleanCampaign(b.campaign || {}); return res.status(200).json({ count: (await audience(sc, c)).length }); }
  if (b.action === 'save') {
    const prev = b.campaign?.id && ID.test(b.campaign.id) ? await getDoc(`${col}/${b.campaign.id}`).catch(() => null) : null;
    const c = cleanCampaign(b.campaign || {}, prev || {});
    if (!c.steps.length) return res.status(400).json({ error: 'Add at least one email with a subject and message.' });
    await putDoc(`${col}/${c.id}`, c, { keep: 2 });
    return res.status(200).json({ campaign: c });
  }
  const id = String(b.id || ''); if (!ID.test(id)) return res.status(400).json({ error: 'Bad id.' });
  const c = await getDoc(`${col}/${id}`).catch(() => null); if (!c) return res.status(404).json({ error: 'Not found.' });

  if (b.action === 'test') {
    const u = actor.user, to = u?.email || process.env.NOTIFY_EMAIL?.split(',')[0]; if (!to) return res.status(400).json({ error: 'No email on your account.' });
    const st = c.steps[Math.max(0, Math.min(c.steps.length - 1, Number(b.step) || 0))];
    const { bizOf } = await import('../lib/auth.js'); const biz = u ? bizOf(u) : { company: 'JStar Acquisitions', signer: 'Jayden', phone: '' };
    const fill = t => t.replace(/\{first_name\}/g, 'Robert').replace(/\{name\}/g, 'Robert Nguyen').replace(/\{address\}/g, '2914 Lindenwood Dr').replace(/\{company\}/g, biz.company).replace(/\{my_name\}/g, (biz.signer || '').split(' ')[0]).replace(/\{my_phone\}/g, biz.phone || '');
    await sendPlainEmail(to, `[Test] ${fill(st.subject)}`, fill(st.body), undefined, undefined, biz.company);
    return res.status(200).json({ ok: true, to });
  }
  if (b.action === 'start') {
    if (!c.steps.length) return res.status(400).json({ error: 'Add an email first.' });
    c.status = 'active'; c.startedAt = c.startedAt || Date.now();
    const added = await enroll(sc, c, await audience(sc, c));
    c.stats = { ...c.stats, enrolled: (c.stats.enrolled || 0) + added }; await putDoc(`${col}/${id}`, c, { keep: 2 });
    const r = await sendDueFor(sc, c, origin, 500);
    return res.status(200).json({ campaign: await getDoc(`${col}/${id}`), added, sent: r.sent });
  }
  if (b.action === 'pause') { c.status = 'paused'; await putDoc(`${col}/${id}`, c, { keep: 2 }); return res.status(200).json({ campaign: c }); }
  if (b.action === 'resume') { c.status = 'active'; await putDoc(`${col}/${id}`, c, { keep: 2 }); const r = await sendDueFor(sc, c, origin, 500); return res.status(200).json({ campaign: await getDoc(`${col}/${id}`), sent: r.sent }); }
  if (b.action === 'people') {
    const E = (await listDocs(`${base(sc)}/cenroll/${id}`).catch(() => [])).sort((a, z) => z.joinedAt - a.joinedAt).slice(0, 500);
    return res.status(200).json({ people: E.map(e => ({ name: e.name, email: e.email, step: e.step, done: e.done, stopped: e.stopped || '', nextAt: e.nextAt, lastAt: e.lastAt || null })) });
  }
  if (b.action === 'delete') { await dropEnrollments(sc, id).catch(() => {}); await deleteDoc(`${col}/${id}`); return res.status(200).json({ ok: true }); }
  return res.status(400).json({ error: 'Unknown action.' });
}
