// Phone system: Twilio webhooks (?hook=sms|voice|bridge|voicemail|status) and the Inbox's account actions.
import { getActor, getUserById, saveUser, sendPlainEmail } from '../lib/auth.js';
import { getDoc, putDoc, listDocs, deleteDoc } from '../lib/db.js';
import { configured, phone10, e164, pretty, tw, validSignature, bridgeSig, logMsg, textContact, usage, bump, getNumber, releaseNumber, isOptedOut } from '../lib/phone.js';
import { isActive } from '../lib/plan.js';

export const maxDuration = 300;
const base = sc => (sc ? `t/${sc}` : 'owner');
const xml = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const twiml = (res, body) => { res.setHeader('Content-Type', 'text/xml'); return res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`); };
const originOf = req => `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*$/i, START = /^\s*(start|unstop|yes)\s*$/i;

async function scopeOfNumber(n) { const ix = await getDoc(`pn/${phone10(n)}`).catch(() => null); return ix?.scope || null; }

export default async function handler(req, res) {
  const hook = req.query?.hook;
  if (hook) {
    if (!validSignature(req)) return res.status(403).send('Bad signature');
    const p = req.body || {};
    if (hook === 'status') {
      const sc = String(req.query.sc || ''); const d = phone10(p.To), k = d && `${base(sc)}/sms/${d}`, t = k && await getDoc(k).catch(() => null);
      if (t) { const m = t.msgs.find(x => x.sid === p.MessageSid); if (m) { m.status = p.MessageStatus; if (p.ErrorCode) m.err = p.ErrorCode; await putDoc(k, t, { keep: 1 }); } }
      return res.status(204).end();
    }
    const sc = await scopeOfNumber(hook === 'bridge' ? p.From : p.To);
    const u = sc ? await getUserById(sc) : null;
    if (!u || u.disabled) return twiml(res, hook === 'sms' ? '' : '<Say>This number is not in service.</Say>');

    if (hook === 'sms') {
      const from = phone10(p.From), body = String(p.Body || '').slice(0, 1600);
      if (STOP.test(body)) await putDoc(`${base(sc)}/smsout/${from}`, { at: Date.now() }, { keep: 1 });
      else if (START.test(body)) await deleteDoc(`${base(sc)}/smsout/${from}`).catch(() => {});
      // Match the texter to a lead or buyer for a name in the Inbox
      let meta = {};
      const known = await getDoc(`${base(sc)}/sms/${from}`).catch(() => null);
      if (!known?.name) {
        const lead = (await listDocs(`${base(sc)}/leads`).catch(() => [])).find(l => phone10(l.lead?.phone) === from);
        const buyer = !lead && (await listDocs(`${base(sc)}/buyers`).catch(() => [])).find(b => phone10(b.phone) === from);
        meta = lead ? { name: [lead.lead.firstName, lead.lead.lastName].filter(Boolean).join(' '), leadId: lead.id } : buyer ? { name: buyer.name, buyerId: buyer.id } : {};
      }
      const media = Number(p.NumMedia) > 0 ? [p.MediaUrl0].filter(Boolean) : [];
      const t = await logMsg(sc, from, { at: Date.now(), dir: 'in', body, sid: p.MessageSid, media }, meta);
      await bump(sc, 'inbound');
      const who = t?.name || pretty(from), to = u.settings?.notifyEmail || u.email, link = `${originOf(req)}/inbox#${from}`;
      if (to && !STOP.test(body)) await sendPlainEmail(to, `Text from ${who}`, `${who}: ${body}\n\nReply in your Inbox: ${link}`, `<p><b>${who.replace(/</g, '&lt;')}</b>: ${body.replace(/</g, '&lt;')}</p><p><a href="${link}">Reply in your Inbox</a></p>`, undefined, 'JStar Pro').catch(() => {});
      return twiml(res, '');
    }
    if (hook === 'voice') {
      // Incoming call to the account's number: ring their cell, then voicemail
      const cell = e164(u.twilio?.cell || u.phone), from = phone10(p.From);
      await logMsg(sc, from, { at: Date.now(), dir: 'in', kind: 'call', body: 'Incoming call', sid: p.CallSid });
      await bump(sc, 'calls');
      const vm = `<Say voice="Polly.Joanna">Sorry we missed you. Leave a message after the tone and we'll call you back.</Say><Record maxLength="120" playBeep="true" action="${originOf(req)}/api/phone?hook=voicemail" />`;
      return twiml(res, cell ? `<Dial timeout="20" callerId="${xml(p.From)}" action="${originOf(req)}/api/phone?hook=missed">${xml(cell)}</Dial>` : vm);
    }
    if (hook === 'missed') {
      if (['completed', 'answered'].includes(p.DialCallStatus)) return twiml(res, '<Hangup/>');
      return twiml(res, `<Say voice="Polly.Joanna">Sorry we missed you. Leave a message after the tone and we'll call you back.</Say><Record maxLength="120" playBeep="true" action="${originOf(req)}/api/phone?hook=voicemail" />`);
    }
    if (hook === 'voicemail') {
      const from = phone10(p.From), url = p.RecordingUrl ? `${p.RecordingUrl}.mp3` : '';
      const t = await logMsg(sc, from, { at: Date.now(), dir: 'in', kind: 'voicemail', body: `Voicemail (${p.RecordingDuration || 0}s)`, rec: url });
      const to = u.settings?.notifyEmail || u.email;
      if (to && url) await sendPlainEmail(to, `Voicemail from ${t?.name || pretty(from)}`, `New voicemail (${p.RecordingDuration}s). Listen in your Inbox: ${originOf(req)}/inbox#${from}`, undefined, undefined, 'JStar Pro').catch(() => {});
      return twiml(res, '<Say voice="Polly.Joanna">Thanks. Goodbye.</Say><Hangup/>');
    }
    if (hook === 'bridge') {
      // Click-to-call: the user picked up on their cell; now connect the contact, showing the business number
      const to = e164(req.query.to); if (!to || req.query.s !== bridgeSig(sc, to)) return twiml(res, '<Hangup/>');
      return twiml(res, `<Say voice="Polly.Joanna">Connecting.</Say><Dial callerId="${xml(u.twilio.number)}" timeout="30">${xml(to)}</Dial>`);
    }
    return twiml(res, '');
  }

  // ── Account actions ──
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {}, actor = await getActor(req, b); if (!actor) return res.status(401).json({ error: 'Log in again.' });
  if (actor.owner || !actor.user) return res.status(400).json({ error: 'Log in with your account to use the phone system.' });
  const u = actor.user, sc = actor.scope, origin = originOf(req), T = u.twilio || {};
  if (b.action === 'status') {
    const threads = (await listDocs(`${base(sc)}/sms`).catch(() => [])).sort((a, z) => (z.lastAt || 0) - (a.lastAt || 0)).slice(0, 300).map(({ msgs, ...t }) => t);
    return res.status(200).json({ configured: configured(), number: T.status === 'active' ? T.number : '', pretty: T.status === 'active' ? pretty(T.number) : '', cell: T.cell || phone10(u.phone) || '', usage: await usage(sc), threads, trial: u.plan?.tier === 'trial' });
  }
  if (b.action === 'thread') {
    const d = phone10(b.phone); if (!d) return res.status(400).json({ error: 'Bad number.' });
    const k = `${base(sc)}/sms/${d}`, t = await getDoc(k).catch(() => null) || { phone: d, name: b.name || '', msgs: [] };
    if (t.unread) { t.unread = 0; await putDoc(k, t, { keep: 1 }); }
    return res.status(200).json({ thread: t, optedOut: await isOptedOut(sc, d) });
  }
  if (b.action === 'setup') {
    if (!configured()) return res.status(400).json({ error: 'The phone system isn’t switched on yet. Contact support.' });
    if (u.plan?.tier === 'trial' || !isActive(u)) return res.status(402).json({ error: 'Pick a plan first to get a phone number.' });
    if (u.demo) return res.status(400).json({ error: 'Phone numbers can\u2019t be added to the demo account.' });
    if (T.status === 'active') return res.status(200).json({ number: T.number, pretty: pretty(T.number) });
    try { const t = await getNumber(u, String(b.area || '').replace(/\D/g, '').slice(0, 3), origin); return res.status(200).json({ number: t.number, pretty: pretty(t.number) }); }
    catch (e) { return res.status(400).json({ error: e.message }); }
  }
  if (b.action === 'cell') { const c = phone10(b.cell); if (!c) return res.status(400).json({ error: 'Enter a 10-digit cell number.' }); await saveUser({ ...u, twilio: { ...T, cell: c } }); return res.status(200).json({ cell: c }); }
  if (b.action === 'release') { if (T.status !== 'active') return res.status(400).json({ error: 'No number to release.' }); await releaseNumber(u); return res.status(200).json({ ok: true }); }
  if (T.status !== 'active') return res.status(400).json({ error: 'Get a phone number first.' });

  if (b.action === 'send') {
    const body = String(b.body || '').trim(); if (!body) return res.status(400).json({ error: 'Type a message.' });
    try { const r = await textContact(sc, b.phone, body, { name: b.name, leadId: b.leadId }); if (r.skipped) return res.status(400).json({ error: r.skipped === 'opted out' ? 'They replied STOP, so you can’t text them.' : 'Could not send to that number.' }); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    const t = await getDoc(`${base(sc)}/sms/${phone10(b.phone)}`).catch(() => null);
    return res.status(200).json({ thread: t });
  }
  if (b.action === 'call') {
    const to = e164(b.phone), cell = e164(T.cell || u.phone); if (!to) return res.status(400).json({ error: 'Bad number.' }); if (!cell) return res.status(400).json({ error: 'Add your cell number first.' });
    try {
      await tw('POST', '/Calls.json', { From: T.number, To: cell, Url: `${origin}/api/phone?hook=bridge&to=${encodeURIComponent(to)}&s=${bridgeSig(sc, to)}`, Method: 'POST', Timeout: '25' });
      await logMsg(sc, to, { at: Date.now(), dir: 'out', kind: 'call', body: 'Outgoing call' }, { name: b.name }); await bump(sc, 'calls');
      return res.status(200).json({ ok: true, ringing: pretty(cell) });
    } catch (e) { return res.status(400).json({ error: e.message }); }
  }
  if (b.action === 'bulk') {
    // Bulk text to buyers or leads. Leads only if they agreed to texts on the funnel.
    const body = String(b.body || '').trim(); if (!body) return res.status(400).json({ error: 'Type a message.' });
    let people = [];
    if (b.audience === 'buyers') people = (await listDocs(`${base(sc)}/buyers`).catch(() => [])).filter(x => phone10(x.phone) && !x.unsub && (!b.ids?.length || b.ids.includes(x.id))).map(x => ({ phone: x.phone, name: x.name, first: (x.name || '').split(' ')[0] }));
    else people = (await listDocs(`${base(sc)}/leads`).catch(() => [])).filter(l => phone10(l.lead?.phone) && l.lead?.smsConsent && !['dead'].includes(l.status) && (!b.status?.length || b.status.includes(l.status))).map(l => ({ phone: l.lead.phone, name: [l.lead.firstName, l.lead.lastName].filter(Boolean).join(' '), first: (l.lead.firstName || '').split(' ')[0], leadId: l.id, address: (l.lead.street || '').split(',')[0] }));
    if (b.preview) return res.status(200).json({ count: people.length });
    if (people.length > 500) people = people.slice(0, 500);
    let sent = 0, skipped = 0;
    for (const x of people) {
      const msg = body.replace(/\{first_name\}/g, x.first || 'there').replace(/\{address\}/g, x.address || 'your property');
      try { const r = await textContact(sc, x.phone, msg, { name: x.name, leadId: x.leadId }); r.ok ? sent++ : skipped++; } catch { skipped++; }
    }
    return res.status(200).json({ sent, skipped });
  }
  return res.status(400).json({ error: 'Unknown action.' });
}
