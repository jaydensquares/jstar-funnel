// A user's funnel leads: list / get / set status / move to deals / delete
import { getActor } from '../lib/auth.js';
import { runAutomations } from '../lib/automations.js';
import { getDoc, putDoc, deleteDoc, listDocs } from '../lib/db.js';
import { saveDeal } from '../lib/store.js';
import { getUsage } from '../lib/usage.js';
import { appifySheet } from '../lib/notify.js';

export const maxDuration = 30;
const ID = /^[a-z0-9]{6,32}$/;
const STAT = ['new', 'contacted', 'converted', 'dead'];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const actor = await getActor(req, b).catch(() => null);
  if (!actor) return res.status(401).json({ error: 'Log in again.' });
  if (actor.owner) return res.status(200).json({ leads: [], note: 'Owner leads go to your email/GHL.' });
  const col = `t/${actor.scope}/leads`;
  const key = id => `${col}/${id}`;
  try {
    if (b.action === 'list') {
      const leads = (await listDocs(col)).sort((a, z) => z.createdAt - a.createdAt).map(({ html, ...l }) => l);
      return res.status(200).json({ leads, usage: await getUsage(actor.user) });
    }
    if (!ID.test(String(b.id || ''))) return res.status(400).json({ error: 'Bad lead id.' });
    const lead = await getDoc(key(b.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found.' });

    if (b.action === 'get') return res.status(200).json({ lead: lead && { ...lead, html: appifySheet(lead.html) } });
    if (b.action === 'status') {
      if (!STAT.includes(b.status)) return res.status(400).json({ error: 'Bad status.' });
      const saved = await putDoc(key(b.id), { ...lead, status: b.status, updatedAt: Date.now() });
      if (lead.status !== b.status) await runAutomations(actor.scope, 'lead_status', { leadId: b.id, status: b.status }).catch(e => console.error('automations', e.message));
      return res.status(200).json({ lead: saved });
    }
    if (b.action === 'followup') {
      const d = String(b.date || '');
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return res.status(400).json({ error: 'Bad date.' });
      return res.status(200).json({ lead: await putDoc(key(b.id), { ...lead, followUpAt: d || null, updatedAt: Date.now() }) });
    }
    if (b.action === 'log') {
      // Call / text activity on a lead. Moves New → Contacted and can set the next follow-up.
      const OUT = ['no_answer', 'voicemail', 'interested', 'not_now', 'not_interested', 'wrong_number', 'texted'];
      if (!OUT.includes(b.outcome)) return res.status(400).json({ error: 'Pick how it went.' });
      const ev = { at: Date.now(), kind: b.outcome === 'texted' ? 'text' : 'call', outcome: b.outcome, note: String(b.note || '').trim().slice(0, 500), tpl: String(b.tpl || '').slice(0, 40) || undefined };
      const d = String(b.followUp || '');
      const next = { ...lead, activity: [ev, ...(lead.activity || [])].slice(0, 100), lastContactAt: ev.at, updatedAt: Date.now() };
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) next.followUpAt = d;
      if (next.status === 'new') next.status = 'contacted';
      if (['not_interested', 'wrong_number'].includes(b.outcome) && b.markDead) { next.status = 'dead'; next.followUpAt = null; }
      return res.status(200).json({ lead: await putDoc(key(b.id), next) });
    }
    if (b.action === 'convert') {
      if (lead.dealId) return res.status(200).json({ dealId: lead.dealId });
      const L = lead.lead || {}, br = lead.brief || {};
      const deal = await saveDeal({
        status: 'lead', propertyType: L.propertyType,
        address: { street: L.street, city: L.city, state: L.state, zip: L.zip },
        seller: { name: [L.firstName, L.lastName].filter(Boolean).join(' '), phone: L.phone, email: L.email },
        numbers: Object.fromEntries(Object.entries({ arv: br.value, repairs: br.repairs, contractPrice: br.opening, assignmentFee: 10000, buyerCostPct: 10, asking: br.asking }).filter(([, v]) => v != null)),
        analysis: { summary: lead.summary, mao: br.mao, opening: br.opening, call: br.call, confidence: br.confidence, label: br.label },
        notes: [L.reasonDetail && `Seller: "${L.reasonDetail}"`, `Source: ${lead.source}`].filter(Boolean).join('\n'),
        terms: { optionDays: 10, emDays: 3 },
        ...(lead.skip ? { skip: lead.skip } : {}),
        history: [{ at: Date.now(), text: `Created from funnel lead (${lead.source})` }],
      }, actor.scope);
      await putDoc(key(b.id), { ...lead, status: 'converted', dealId: deal.id, updatedAt: Date.now() });
      return res.status(200).json({ dealId: deal.id });
    }
    if (b.action === 'delete') return res.status(200).json({ ok: await deleteDoc(key(b.id)) });
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error('leads', e);
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
}
