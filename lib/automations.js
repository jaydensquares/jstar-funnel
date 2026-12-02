// Automations: "when this happens, do that". Rules live per account; events come from the rest of the app
// (new lead, lead status change, form submitted, booking, buyer offer, contract signed, deal stage change).
// Steps run in order; a Wait step parks the rest, and the daily job picks it back up.
import crypto from 'node:crypto';
import { getDoc, putDoc, listDocs, deleteDoc } from './db.js';
import { getUserById, bizOf, sendPlainEmail } from './auth.js';
import { isDemoAddress } from './demoaddr.js';

const base = sc => (sc ? `t/${sc}` : 'owner');
const hex = n => crypto.randomBytes(n).toString('hex');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DAY = 864e5, HOUR = 36e5;

export const TRIGGERS = {
  lead_created: 'A new seller lead comes in',
  lead_status: 'A lead’s status changes',
  form_submitted: 'Someone fills out a form',
  booking_created: 'Someone books a time',
  offer_received: 'A buyer makes an offer',
  contract_signed: 'A contract is fully signed',
  deal_status: 'A deal moves to a stage',
};
export const ACTIONS = ['email_contact', 'text_contact', 'notify_me', 'add_campaign', 'set_lead_status', 'wait'];
const LEAD_ST = ['new', 'contacted', 'converted', 'dead'], DEAL_ST = ['lead', 'offer', 'contract', 'assigned', 'closed', 'dead'];

export function cleanRule(r, prev = {}) {
  const t = TRIGGERS[r.trigger?.type] ? r.trigger.type : 'lead_created', f = r.trigger?.filter || {};
  const filter = t === 'lead_created' ? { label: ['', 'HOT', 'WARM', 'COLD'].includes(f.label) ? f.label : '', source: String(f.source || '').slice(0, 60) }
    : t === 'lead_status' ? { status: LEAD_ST.includes(f.status) ? f.status : 'contacted' }
    : t === 'deal_status' ? { status: DEAL_ST.includes(f.status) ? f.status : 'contract' }
    : t === 'form_submitted' ? { formId: /^[a-f0-9]{12}$/.test(f.formId || '') ? f.formId : '' } : {};
  const steps = (Array.isArray(r.steps) ? r.steps : []).slice(0, 12).map(s => {
    const type = ACTIONS.includes(s.type) ? s.type : 'notify_me';
    if (type === 'wait') return { type, amount: Math.max(1, Math.min(90, Math.round(Number(s.amount) || 1))), unit: s.unit === 'hours' ? 'hours' : 'days' };
    if (type === 'email_contact' || type === 'notify_me') return { type, subject: String(s.subject || '').slice(0, 150), body: String(s.body || '').slice(0, 4000), text: type === 'notify_me' ? !!s.text : undefined };
    if (type === 'text_contact') return { type, body: String(s.body || '').slice(0, 600) };
    if (type === 'add_campaign') return { type, campaignId: /^[a-f0-9]{12}$/.test(s.campaignId || '') ? s.campaignId : '' };
    return { type, status: LEAD_ST.includes(s.status) ? s.status : 'contacted' };
  });
  return { id: prev.id || hex(6), createdAt: prev.createdAt || Date.now(), updatedAt: Date.now(), name: String(r.name || '').trim().slice(0, 80) || TRIGGERS[t],
    on: r.on !== false, trigger: { type: t, filter }, steps, stats: prev.stats || { runs: 0, lastAt: null } };
}

const matches = (rule, event, p, ctx) => {
  if (rule.trigger.type !== event) return false;
  const f = rule.trigger.filter || {};
  if (event === 'lead_created') return (!f.label || ctx.label === f.label) && (!f.source || String(p.source || '').toLowerCase().includes(f.source.toLowerCase()));
  if (event === 'lead_status' || event === 'deal_status') return p.status === f.status;
  if (event === 'form_submitted') return !f.formId || p.formId === f.formId;
  return true;
};

// Who the event is about, and a few details for message templates
async function context(sc, event, p) {
  const c = { event };
  const fromLead = async id => { const l = id && await getDoc(`${base(sc)}/leads/${id}`).catch(() => null); if (!l) return; const L = l.lead || {};
    Object.assign(c, { leadId: l.id, name: [L.firstName, L.lastName].filter(Boolean).join(' '), first: (L.firstName || '').split(' ')[0], email: L.email || '', phone: L.phone || '', address: (L.street || L.address || '').split(',')[0], label: l.brief?.label || '', sms: !!L.smsConsent }); };
  const fromDeal = async id => { const d = id && await getDoc(`${base(sc)}/deals/${id}`).catch(() => null); if (!d) return; const s = d.seller || {};
    Object.assign(c, { dealId: d.id, name: s.name || '', first: (s.name || '').split(' ')[0], email: s.email || '', phone: s.phone || '', address: d.address?.street || '' }); };
  if (event === 'lead_created' || event === 'lead_status') await fromLead(p.leadId);
  else if (event === 'deal_status' || event === 'contract_signed') await fromDeal(p.dealId);
  else if (event === 'booking_created') { const b = p.booking || {}; Object.assign(c, { name: b.name, first: (b.name || '').split(' ')[0], email: b.email, phone: b.phone, address: (b.address || '').split(',')[0], when: b.start, sms: true }); }
  else if (event === 'offer_received') { const o = p.offer || {}; Object.assign(c, { name: o.name, first: (o.name || '').split(' ')[0], email: o.email, phone: o.phone, address: p.street || '', price: o.price, dealId: p.dealId, sms: true }); }
  else if (event === 'form_submitted') Object.assign(c, { name: p.fullName || [p.firstName, p.lastName].filter(Boolean).join(' ') || p.name || '', first: (p.firstName || p.fullName || p.name || '').split(' ')[0], email: p.email || '', phone: p.phone || '', address: p.street || p.areas || '', form: p.formName });
  if (p.leadId && !c.leadId) c.leadId = p.leadId;
  return c;
}

function fill(t, c, biz, tz) {
  const when = c.when ? new Date(c.when).toLocaleString('en-US', { timeZone: tz || 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return String(t || '').replace(/\{(first_name|name|address|company|my_name|my_phone|booking_time|offer_price|form)\}/g, (_, k) => ({
    first_name: c.first || 'there', name: c.name || c.first || 'there', address: c.address || 'the property', company: biz.company, my_name: (biz.signer || '').split(' ')[0] || biz.company, my_phone: biz.phone || '',
    booking_time: when, offer_price: c.price ? '$' + Number(c.price).toLocaleString() : '', form: c.form || '' })[k] ?? '');
}

async function runSteps(sc, rule, ctx, from) {
  const u = sc ? await getUserById(sc) : null; if (sc && (!u || u.disabled)) return;
  const biz = u ? bizOf(u) : { company: 'JStar Acquisitions', signer: 'Jayden Squares', phone: '(832) 833-0125', email: '' };
  const me = u ? (u.settings?.notifyEmail || u.email) : process.env.NOTIFY_EMAIL?.split(',')[0];
  const origin = `https://${process.env.PUBLIC_HOST || 'getjstarpro.com'}`;
  for (let i = from; i < rule.steps.length; i++) {
    const s = rule.steps[i];
    try {
      if (s.type === 'wait') {
        const at = Date.now() + s.amount * (s.unit === 'hours' ? HOUR : DAY);
        const qid = hex(6); await putDoc(`${base(sc)}/autoq/${qid}`, { id: qid, ruleId: rule.id, ctx, next: i + 1, at }, { keep: 1 });
        return;
      }
      if (s.type === 'email_contact' && ctx.email && !isDemoAddress(ctx.email)) {
        const { isUnsub, unsubToken } = await import('./campaigns.js');
        if (await isUnsub(sc, ctx.email)) continue;
        const body = fill(s.body, ctx, biz), unsub = `${origin}/api/campaigns?u=${unsubToken(sc, ctx.email)}`, addr = [biz.company, u?.settings?.address].filter(Boolean).join(' · ');
        await sendPlainEmail(ctx.email, fill(s.subject, ctx, biz), `${body}\n\n—\n${addr}\nUnsubscribe: ${unsub}`,
          `<div style="font:15px/1.6 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#282828;max-width:560px">${esc(body).replace(/\n/g, '<br>')}<p style="margin-top:28px;font-size:12px;color:#8a8a8a">${esc(addr)}<br><a href="${unsub}" style="color:#8a8a8a">Unsubscribe</a></p></div>`, me || undefined, biz.company);
      }
      if (s.type === 'text_contact' && ctx.phone) { const { textContact } = await import('./phone.js'); await textContact(sc, ctx.phone, fill(s.body, ctx, biz), { leadId: ctx.leadId, name: ctx.name }); }
      if (s.type === 'notify_me') {
        const subj = fill(s.subject || `${rule.name}: ${ctx.name || 'update'}`, ctx, biz), body = fill(s.body || '', ctx, biz);
        const facts = [ctx.name, ctx.phone, ctx.email, ctx.address].filter(Boolean).join('\n');
        if (me) await sendPlainEmail(me, subj, `${body}\n\n${facts}`.trim(), undefined, undefined, 'JStar Pro');
        if (s.text) { const { textMe } = await import('./phone.js'); await textMe(sc, `${subj}${body ? '\n' + body : ''}\n${facts}`.slice(0, 600)); }
      }
      if (s.type === 'add_campaign' && s.campaignId && ctx.email) {
        const { enroll, sendDueFor } = await import('./campaigns.js');
        const c = await getDoc(`${base(sc)}/campaigns/${s.campaignId}`).catch(() => null);
        if (c && c.status === 'active' && await enroll(sc, c, [{ kind: ctx.leadId ? 'lead' : 'contact', id: ctx.leadId || '', email: ctx.email.toLowerCase(), first: ctx.first, name: ctx.name, address: ctx.address }])) {
          c.stats = { ...c.stats, enrolled: (c.stats.enrolled || 0) + 1 }; await putDoc(`${base(sc)}/campaigns/${c.id}`, c, { keep: 2 }); await sendDueFor(sc, c, origin, 20);
        }
      }
      if (s.type === 'set_lead_status' && ctx.leadId) {
        const k = `${base(sc)}/leads/${ctx.leadId}`, l = await getDoc(k).catch(() => null);
        if (l && l.status !== s.status) await putDoc(k, { ...l, status: s.status, updatedAt: Date.now() });
      }
    } catch (e) { console.error('automation step', rule.id, s.type, e.message); }
  }
}

// Fire an event. Returns how many rules ran.
export async function runAutomations(sc, event, payload = {}) {
  const rules = (await listDocs(`${base(sc)}/autos`).catch(() => [])).filter(r => r.on && r.trigger?.type === event);
  if (!rules.length) return 0;
  const ctx = await context(sc, event, payload); let n = 0;
  for (const r of rules) {
    if (!matches(r, event, payload, ctx)) continue;
    n++; await runSteps(sc, r, ctx, 0);
    r.stats = { runs: (r.stats?.runs || 0) + 1, lastAt: Date.now() }; await putDoc(`${base(sc)}/autos/${r.id}`, r, { keep: 2 }).catch(() => {});
  }
  return n;
}

// Daily job: continue runs that were waiting
export async function runDueAutomations(scopes) {
  const out = [];
  for (const sc of scopes) {
    const due = (await listDocs(`${base(sc)}/autoq`).catch(() => [])).filter(q => q.at <= Date.now() + 2 * HOUR);
    for (const q of due) {
      const key = `${base(sc)}/autoq/${q.id || ''}`;
      try {
        const rule = await getDoc(`${base(sc)}/autos/${q.ruleId}`).catch(() => null);
        await deleteDoc(key).catch(() => {});
        if (rule?.on) { await runSteps(sc, rule, q.ctx, q.next); out.push({ sc, rule: q.ruleId }); }
      } catch (e) { console.error('automation resume', e.message); }
    }
  }
  return out;
}
