// Phone system on Twilio: each account can get its own local number for texting and calls.
// Texts are logged as threads in the Inbox; replies come back through the webhook in api/phone.js.
// Carrier rules: STOP/START are honored automatically, and an opted-out number is never texted again.
import crypto from 'node:crypto';
import { getDoc, putDoc } from './db.js';
import { getUserById, saveUser } from './auth.js';

const base = sc => (sc ? `t/${sc}` : 'owner');
// Texting and calls are switched off until PHONE_ENABLED=1 is set
export const PHONE_ENABLED = process.env.PHONE_ENABLED === '1';
export const configured = () => PHONE_ENABLED && !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
export const phone10 = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d.length === 10 ? d : ''; };
export const e164 = v => { const d = phone10(v); return d ? '+1' + d : ''; };
export const pretty = v => { const d = phone10(v); return d ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || ''); };
const month = () => new Date().toISOString().slice(0, 7);

export async function tw(method, path, params) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: tok } = process.env;
  if (!sid || !tok) throw new Error('Phone system is not set up yet.');
  const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}${path}${method === 'GET' && params ? '?' + new URLSearchParams(params) : ''}`;
  const r = await fetch(url, { method, headers: { Authorization: 'Basic ' + Buffer.from(`${sid}:${tok}`).toString('base64'), ...(method !== 'GET' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: method !== 'GET' && params ? new URLSearchParams(params) : undefined, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `Phone provider error ${r.status}`);
  return j;
}

// Twilio signs every webhook: HMAC-SHA1(url + sorted params) with the auth token
export function validSignature(req) {
  const tok = process.env.TWILIO_AUTH_TOKEN; if (!tok) return false;
  const url = `https://${req.headers['x-forwarded-host'] || req.headers.host}${req.url}`;
  const p = req.body && typeof req.body === 'object' ? req.body : {};
  const data = url + Object.keys(p).sort().map(k => k + p[k]).join('');
  const want = crypto.createHmac('sha1', tok).update(Buffer.from(data, 'utf-8')).digest('base64'), got = String(req.headers['x-twilio-signature'] || '');
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
export const bridgeSig = (sc, to) => crypto.createHmac('sha256', process.env.SESSION_SECRET || 'x').update(`br:${sc}:${to}`).digest('base64url').slice(0, 24);

export async function usage(sc) { return (await getDoc(`${base(sc)}/phoneuse/${month()}`).catch(() => null)) || { texts: 0, segments: 0, inbound: 0, calls: 0, minutes: 0 }; }
export async function bump(sc, k, n = 1) { const u = await usage(sc); u[k] = (u[k] || 0) + n; await putDoc(`${base(sc)}/phoneuse/${month()}`, u, { keep: 1 }); }

export const isOptedOut = async (sc, to) => !!(await getDoc(`${base(sc)}/smsout/${phone10(to)}`).catch(() => null));

// Add a message to the Inbox thread for that phone number
export async function logMsg(sc, phone, msg, meta = {}) {
  const d = phone10(phone); if (!d) return;
  const k = `${base(sc)}/sms/${d}`, t = (await getDoc(k).catch(() => null)) || { phone: d, name: '', msgs: [], unread: 0 };
  if (meta.name && !t.name) t.name = meta.name; if (meta.leadId && !t.leadId) t.leadId = meta.leadId; if (meta.buyerId && !t.buyerId) t.buyerId = meta.buyerId;
  t.msgs = [...t.msgs, msg].slice(-300); t.lastAt = msg.at; t.last = msg.body?.slice(0, 120) || (msg.kind === 'call' ? 'Call' : '');
  if (msg.dir === 'in') t.unread = (t.unread || 0) + 1;
  await putDoc(k, t, { keep: 1 });
  return t;
}

async function account(sc) {
  if (!sc || !configured()) return null;
  const u = await getUserById(sc);
  return u && !u.disabled && u.twilio?.status === 'active' && u.twilio.number ? u : null;
}

// Text someone from the account's number. Skips quietly when there's no number, or they opted out.
export async function textContact(sc, to, body, meta = {}) {
  const u = await account(sc); if (!u) return { skipped: 'no number' };
  const dest = e164(to); if (!dest || !String(body || '').trim()) return { skipped: 'bad input' };
  if (/^\+1\d{3}5550[01]\d\d$/.test(dest) && !/^\+12145550100$/.test(dest)) return { skipped: 'sample number' };
  if (await isOptedOut(sc, dest)) return { skipped: 'opted out' };
  const origin = `https://${process.env.PUBLIC_HOST || 'getjstarpro.com'}`;
  const m = await tw('POST', '/Messages.json', { From: u.twilio.number, To: dest, Body: String(body).slice(0, 1200), StatusCallback: `${origin}/api/phone?hook=status&sc=${sc}` });
  await logMsg(sc, dest, { at: Date.now(), dir: 'out', body: String(body).slice(0, 1200), sid: m.sid, status: m.status, auto: !!meta.auto }, meta);
  await bump(sc, 'texts'); await bump(sc, 'segments', Number(m.num_segments) || 1);
  return { ok: true, sid: m.sid };
}

// Text the account owner (alerts from automations)
export async function textMe(sc, body) {
  const u = await account(sc); if (!u) return { skipped: 'no number' };
  const cell = e164(u.twilio.cell || u.phone); if (!cell) return { skipped: 'no cell' };
  const m = await tw('POST', '/Messages.json', { From: u.twilio.number, To: cell, Body: String(body).slice(0, 600) });
  await bump(sc, 'texts'); return { ok: true, sid: m.sid };
}

// Buy a local number and point its texts and calls at our webhook
export async function getNumber(u, area, origin) {
  const opts = { SmsEnabled: 'true', VoiceEnabled: 'true', ...(String(area || '').match(/^\d{3}$/) ? { AreaCode: area } : {}) };
  let avail = (await tw('GET', '/AvailablePhoneNumbers/US/Local.json', { ...opts, PageSize: '5' })).available_phone_numbers || [];
  if (!avail.length && opts.AreaCode) avail = (await tw('GET', '/AvailablePhoneNumbers/US/Local.json', { SmsEnabled: 'true', VoiceEnabled: 'true', InRegion: 'TX', PageSize: '5' })).available_phone_numbers || [];
  if (!avail.length) throw new Error('No numbers available in that area code. Try a nearby one.');
  const n = await tw('POST', '/IncomingPhoneNumbers.json', { PhoneNumber: avail[0].phone_number, FriendlyName: `JStar Pro ${u.slug}`.slice(0, 60),
    SmsUrl: `${origin}/api/phone?hook=sms`, SmsMethod: 'POST', VoiceUrl: `${origin}/api/phone?hook=voice`, VoiceMethod: 'POST' });
  await putDoc(`pn/${phone10(n.phone_number)}`, { scope: u.id }, { keep: 1 });
  const saved = await saveUser({ ...u, twilio: { status: 'active', number: n.phone_number, sid: n.sid, cell: u.twilio?.cell || phone10(u.phone) || '', since: Date.now() } });
  return saved.twilio;
}
export async function releaseNumber(u) {
  if (u.twilio?.sid) await tw('DELETE', `/IncomingPhoneNumbers/${u.twilio.sid}.json`).catch(e => console.error('release number', e.message));
  if (u.twilio?.number) await putDoc(`pn/${phone10(u.twilio.number)}`, { scope: null, released: Date.now() }, { keep: 1 });
  return saveUser({ ...u, twilio: { ...(u.twilio || {}), status: 'released', number: '', sid: '' } });
}
