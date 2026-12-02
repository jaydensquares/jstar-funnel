// Calendar & booking: availability settings, open slots in the owner's time zone, bookings.
import crypto from 'node:crypto';
import { getDoc, putDoc, listDocs } from './db.js';

export const base = sc => (sc ? `t/${sc}` : 'owner');
const DAY = 864e5;
export const DEFAULTS = {
  on: false, tz: 'America/Chicago', notice: 2, days: 14, buffer: 15, intro: '',
  hours: { 0: null, 1: ['09:00', '17:00'], 2: ['09:00', '17:00'], 3: ['09:00', '17:00'], 4: ['09:00', '17:00'], 5: ['09:00', '17:00'], 6: ['10:00', '14:00'] },
  types: [
    { id: 'walk', name: 'Property walkthrough', min: 30, where: 'At the property' },
    { id: 'call', name: 'Phone call', min: 15, where: 'Phone call. We call the number you give us.' },
  ],
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const okTz = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };

export function cleanSettings(s = {}) {
  const hours = {};
  for (let d = 0; d < 7; d++) { const h = s.hours?.[d]; hours[d] = Array.isArray(h) && HHMM.test(h[0]) && HHMM.test(h[1]) && h[0] < h[1] ? [h[0], h[1]] : null; }
  const types = (Array.isArray(s.types) ? s.types : []).slice(0, 6).map((t, i) => ({
    id: /^[a-z0-9]{2,16}$/.test(t.id) ? t.id : crypto.randomBytes(4).toString('hex'),
    name: String(t.name || '').trim().slice(0, 60) || `Meeting ${i + 1}`,
    min: [15, 20, 30, 45, 60, 90].includes(Number(t.min)) ? Number(t.min) : 30,
    where: String(t.where || '').trim().slice(0, 200),
  }));
  return {
    on: !!s.on, tz: okTz(s.tz) ? s.tz : DEFAULTS.tz, hours, types: types.length ? types : DEFAULTS.types,
    notice: Math.max(0, Math.min(72, Number(s.notice) || 0)), days: Math.max(1, Math.min(60, Number(s.days) || 14)),
    buffer: [0, 5, 10, 15, 30, 60].includes(Number(s.buffer)) ? Number(s.buffer) : 15, intro: String(s.intro || '').trim().slice(0, 400),
  };
}
export async function getSettings(sc) { return { ...DEFAULTS, ...((await getDoc(`${base(sc)}/cal/settings`).catch(() => null)) || {}) }; }
export const saveSettings = (sc, s) => putDoc(`${base(sc)}/cal/settings`, cleanSettings(s), { keep: 2 });
export const listBookings = async sc => (await listDocs(`${base(sc)}/bookings`).catch(() => [])).sort((a, b) => a.start - b.start);

// Time zone math without a library: wall-clock time in `tz` → UTC ms
function offset(t, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - t;
}
export function wallToUtc(date, hhmm, tz) {
  const [y, m, d] = date.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offset(guess, tz); t = guess - offset(t, tz);
  return t;
}
export const localDate = (t, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const weekday = (date) => new Date(date + 'T12:00:00Z').getUTCDay();

// Open start times for a meeting type over the booking window
export function openSlots(s, type, bookings, now = Date.now()) {
  const busy = bookings.filter(b => b.status === 'booked').map(b => [b.start - s.buffer * 6e4, b.end + s.buffer * 6e4]);
  const step = (type.min >= 30 ? 30 : 15) * 6e4, len = type.min * 6e4, earliest = now + s.notice * 36e5, out = [];
  for (let i = 0; i <= s.days; i++) {
    const date = localDate(now + i * DAY, s.tz), h = s.hours[weekday(date)];
    if (!h) continue;
    const open = wallToUtc(date, h[0], s.tz), close = wallToUtc(date, h[1], s.tz), slots = [];
    for (let t = open; t + len <= close; t += step) if (t >= earliest && !busy.some(([a, z]) => t < z && t + len > a)) slots.push(t);
    if (slots.length) out.push({ date, slots });
  }
  return out;
}
export const gcalLink = (title, start, end, details, where) => {
  const f = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${f(start)}/${f(end)}&details=${encodeURIComponent(details || '')}&location=${encodeURIComponent(where || '')}`;
};
export const fmtWhen = (t, tz) => new Date(t).toLocaleString('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
