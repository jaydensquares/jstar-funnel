// Calendar & booking: public booking page data and bookings, plus the account's settings and appointments
import crypto from 'node:crypto';
import { getActor, getUserBySlug, getUserById, bizOf, sendPlainEmail } from '../lib/auth.js';
import { getDoc, putDoc } from '../lib/db.js';
import { base, getSettings, saveSettings, listBookings, openSlots, gcalLink, fmtWhen, cleanSettings, DEFAULTS } from '../lib/cal.js';
import { runAutomations } from '../lib/automations.js';
import { textContact } from '../lib/phone.js';

export const maxDuration = 20;
const hex = n => crypto.randomBytes(n).toString('hex');
const clip = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const originOf = req => `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function ownerOf(slug) {
  const u = slug && /^[a-z0-9-]{2,60}$/.test(slug) ? await getUserBySlug(slug) : null;
  return u && !u.disabled ? u : null;
}
const pub = b => ({ id: b.id, typeName: b.typeName, start: b.start, end: b.end, where: b.where, status: b.status });

async function book(sc, u, s, type, start, who, origin, by) {
  const now = Date.now(), all = await listBookings(sc);
  if (!by && !openSlots(s, type, all, now).some(d => d.slots.includes(start))) return { error: 'That time was just taken. Pick another.' };
  const id = hex(6), key = hex(16), end = start + type.min * 6e4;
  const b = { id, key, typeId: type.id, typeName: type.name, min: type.min, where: who.address && /property/i.test(type.where) ? who.address : type.where, start, end, status: 'booked', createdAt: now, by: by || 'booker', ...who };
  await putDoc(`${base(sc)}/bookings/${id}`, b, { keep: 2 });
  await putDoc(`bk/${key}`, { scope: sc, id }, { keep: 1 });
  const biz = { ...bizOf(u), notify: u.settings?.notifyEmail || u.email }, when = fmtWhen(start, s.tz);
  const cal = gcalLink(`${type.name}: ${who.name}`, start, end, [who.phone, who.email, who.address, who.notes].filter(Boolean).join('\n'), b.where);
  const cancel = `${origin}/book/${u.slug}?cancel=${key}`;
  if (!by) {
    await sendPlainEmail(biz.notify, `New booking: ${who.name}, ${when}`, `${type.name} with ${who.name}\n${when}\n${[who.phone, who.email, who.address, who.notes].filter(Boolean).join('\n')}\n\nAdd to Google Calendar: ${cal}`,
      `<p><b>${esc(type.name)}</b> with <b>${esc(who.name)}</b></p><p>${esc(when)}</p><p>${[who.phone, who.email, who.address, who.notes].filter(Boolean).map(esc).join('<br>')}</p><p><a href="${cal}">Add to Google Calendar</a> · <a href="${origin}/calendar">Open your calendar</a></p>`, who.email || undefined, 'JStar Pro').catch(() => {});
  }
  if (who.email) {
    const theirCal = gcalLink(`${type.name} with ${biz.company}`, start, end, `${biz.company}${biz.phone ? ' · ' + biz.phone : ''}`, b.where);
    await sendPlainEmail(who.email, `You're booked: ${type.name} with ${biz.company}`, `You're booked.\n\n${type.name} with ${biz.company}\n${when}\n${b.where}\n\nAdd to your calendar: ${theirCal}\nNeed to cancel? ${cancel}`,
      `<p>You're booked.</p><p><b>${esc(type.name)}</b> with ${esc(biz.company)}<br>${esc(when)}<br>${esc(b.where)}</p><p><a href="${theirCal}">Add to your calendar</a></p><p style="color:#666;font-size:13px">Need to cancel? <a href="${cancel}">Cancel this booking</a>${biz.phone ? ` or call ${esc(biz.phone)}` : ''}.</p>`, biz.email || undefined, biz.company).catch(() => {});
  }
  if (who.phone && !by) textContact(sc, who.phone, `You're booked with ${biz.company}: ${type.name}, ${when}. Need to cancel? ${cancel}`).catch(() => {});
  await runAutomations(sc, 'booking_created', { booking: b }).catch(() => {});
  return { booking: b };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {}, origin = originOf(req);

  // ── Public booking page ──
  if (b.action === 'page' || b.action === 'book' || b.action === 'cancelBooking') {
    if (b.action === 'cancelBooking') {
      const k = String(b.k || ''); if (!/^[a-f0-9]{32}$/.test(k)) return res.status(404).json({ error: 'This link is not valid.' });
      const ix = await getDoc(`bk/${k}`).catch(() => null); const path = ix && `${base(ix.scope)}/bookings/${ix.id}`;
      const bk = path && await getDoc(path).catch(() => null); if (!bk || bk.key !== k) return res.status(404).json({ error: 'This booking was not found.' });
      if (b.confirm && bk.status === 'booked') {
        bk.status = 'canceled'; bk.canceledAt = Date.now(); bk.canceledBy = 'booker'; await putDoc(path, bk, { keep: 2 });
        const u = await getUserById(ix.scope), s = await getSettings(ix.scope);
        if (u) await sendPlainEmail(u.settings?.notifyEmail || u.email, `Canceled: ${bk.name}, ${fmtWhen(bk.start, s.tz)}`, `${bk.name} canceled their ${bk.typeName} on ${fmtWhen(bk.start, s.tz)}.`, undefined, undefined, 'JStar Pro').catch(() => {});
      }
      return res.status(200).json({ booking: pub(bk) });
    }
    const u = await ownerOf(String(b.slug || '')); if (!u) return res.status(404).json({ error: 'This booking page was not found.' });
    const s = await getSettings(u.id); if (!s.on) return res.status(404).json({ error: 'Online booking is turned off. Call or text to set a time.' });
    const biz = bizOf(u);
    if (b.action === 'page') {
      const all = await listBookings(u.id);
      return res.status(200).json({ company: biz.company, phone: biz.phone, intro: s.intro, tz: s.tz,
        types: s.types.map(t => ({ id: t.id, name: t.name, min: t.min, where: t.where, days: openSlots(s, t, all) })) });
    }
    const type = s.types.find(t => t.id === b.type); if (!type) return res.status(400).json({ error: 'Pick a meeting type.' });
    const who = { name: clip(b.name, 120), email: clip(b.email, 160).toLowerCase(), phone: clip(b.phone, 40), address: clip(b.address, 200), notes: clip(b.notes, 1000), leadId: /^[a-z0-9]{6,40}$/.test(b.lead || '') ? b.lead : undefined };
    if (who.name.length < 2) return res.status(400).json({ error: 'Add your name.' });
    if (!who.phone && !who.email) return res.status(400).json({ error: 'Add a phone number or email.' });
    if (who.email && !EMAIL.test(who.email)) return res.status(400).json({ error: 'Check your email address.' });
    const r = await book(u.id, u, s, type, Number(b.start), who, origin);
    if (r.error) return res.status(409).json({ error: r.error });
    return res.status(200).json({ booking: pub(r.booking), when: fmtWhen(r.booking.start, s.tz) });
  }

  // ── Account ──
  const actor = await getActor(req, b); if (!actor) return res.status(401).json({ error: 'Log in again.' });
  const sc = actor.scope, u = actor.user;
  if (b.action === 'get') {
    const s = await getSettings(sc), all = await listBookings(sc), now = Date.now();
    return res.status(200).json({ settings: s, link: u ? `${origin}/book/${u.slug}` : null,
      upcoming: all.filter(x => x.end > now - 36e5).slice(0, 200), past: all.filter(x => x.end <= now - 36e5).slice(-50).reverse() });
  }
  if (b.action === 'save') { await saveSettings(sc, { ...(await getSettings(sc)), ...b.settings }); return res.status(200).json({ settings: await getSettings(sc) }); }
  if (b.action === 'add') {
    if (!u) return res.status(400).json({ error: 'Log in with your account to add appointments.' });
    const s = await getSettings(sc), type = s.types.find(t => t.id === b.type) || s.types[0];
    const start = Number(b.start); if (!Number.isFinite(start) || start < Date.now() - 864e5) return res.status(400).json({ error: 'Pick a date and time.' });
    const who = { name: clip(b.name, 120), email: clip(b.email, 160).toLowerCase(), phone: clip(b.phone, 40), address: clip(b.address, 200), notes: clip(b.notes, 1000) };
    if (who.name.length < 2) return res.status(400).json({ error: 'Add a name.' });
    const r = await book(sc, u, s, type, start, who, origin, 'owner');
    return res.status(200).json({ booking: r.booking });
  }
  if (b.action === 'cancel' || b.action === 'done') {
    const id = String(b.id || ''); if (!/^[a-f0-9]{12}$/.test(id)) return res.status(400).json({ error: 'Bad id.' });
    const path = `${base(sc)}/bookings/${id}`, bk = await getDoc(path).catch(() => null); if (!bk) return res.status(404).json({ error: 'Not found.' });
    if (b.action === 'cancel') {
      bk.status = 'canceled'; bk.canceledAt = Date.now(); bk.canceledBy = 'owner';
      if (b.notify && bk.email && u) { const s = await getSettings(sc); await sendPlainEmail(bk.email, `Canceled: ${bk.typeName} with ${u.company || u.name}`, `Your ${bk.typeName} on ${fmtWhen(bk.start, s.tz)} was canceled. Reply or call ${u.phone || ''} to pick a new time.`, undefined, u.email, u.company || u.name).catch(() => {}); }
    } else bk.status = 'done';
    await putDoc(path, bk, { keep: 2 });
    return res.status(200).json({ booking: bk });
  }
  return res.status(400).json({ error: 'Unknown action.' });
}
export { DEFAULTS, cleanSettings };
