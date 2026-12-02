import { analyzeLead } from '../lib/pipeline.js';
import { isActive } from '../lib/plan.js';
import { lookupLinks } from '../lib/rentcast.js';
import { sendWebhook, sendEmail, sendSms, sendPush, sendMetaCAPI, dealSheetHtml, smsText } from '../lib/notify.js';
import { getUserBySlug, bizOf } from '../lib/auth.js';
import { putDoc, getDoc, newId } from '../lib/db.js';
import { runAutomations } from '../lib/automations.js';
import { useQuota } from '../lib/usage.js';
import { brief, leadSource } from '../lib/brief.js';

// Two RentCast calls + email can take a few seconds
export const maxDuration = 30;

const num = v => {
  const n = Number(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};

const TYPE_LABEL = {
  single_family: 'Single family', townhouse: 'Townhouse', condo: 'Condo',
  multi_family: 'Multi-family (2–4)', manufactured: 'Mobile/manufactured',
};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

  // Bot honeypot — pretend success
  if (b.website) return res.status(200).json({ ok: true });

  // A user's funnel (b.tenant = their username) → their account, not the owner's
  let tenant = null;
  if (b.tenant) {
    tenant = await getUserBySlug(String(b.tenant).toLowerCase()).catch(() => null);
    if (!isActive(tenant)) return res.status(404).json({ error: 'This form isn\'t active' });
  }

  const required = ['street', 'city', 'state', 'zip', 'firstName', 'phone'];
  const missing = required.filter(k => !String(b[k] || '').trim());
  if (missing.length) return res.status(400).json({ error: `Missing: ${missing.join(', ')}` });
  if (String(b.phone).replace(/\D/g, '').length < 10) return res.status(400).json({ error: 'Invalid phone' });

  const lead = {
    address: `${b.street.trim()}, ${b.city.trim()}, ${String(b.state || '').trim().toUpperCase()} ${b.zip.trim()}`,
    street: b.street, city: b.city, state: String(b.state || '').trim().toUpperCase(), zip: b.zip,
    propertyType: b.propertyType || 'single_family',
    propertyTypeLabel: TYPE_LABEL[b.propertyType] || 'Single family',
    bedrooms: num(b.bedrooms), bathrooms: num(b.bathrooms),
    sqft: num(b.sqft), yearBuilt: num(b.yearBuilt),
    condition: b.condition || 'moderate',
    issues: Array.isArray(b.issues) ? b.issues : [],
    occupancy: b.occupancy || '', timeline: b.timeline || '', reason: b.reason || '',
    owed: b.owed || '', asking: b.asking || '',
    reasonDetail: String(b.reasonDetail || '').trim().slice(0, 1000),
    currentRent: b.occupancy === 'tenant' ? num(b.currentRent) : null,
    leaseEnd: b.occupancy === 'tenant' ? (b.leaseEnd || '') : '',
    tenantPaying: b.occupancy === 'tenant' ? (b.tenantPaying || '') : '',
    firstName: b.firstName.trim(), lastName: (b.lastName || '').trim(),
    phone: b.phone.trim(), email: (b.email || '').trim(),
    smsConsent: !!b.smsConsent, consentText: b.consentText || '',
    tracking: b.tracking || {},
    submittedAt: new Date().toISOString(),
  };

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || undefined;
  const userAgent = req.headers['user-agent'];
  const eventId = b.eventId || `lead_${Date.now()}`;

  // Comps → ARV → repairs → 3 strategies → score
  let payload;
  try {
    const over = tenant ? await useQuota({ scope: tenant.id, user: tenant }, 'runs') : null;
    if (over) throw new Error('Monthly analysis limit reached. Run it manually next month or upgrade.');
    payload = await analyzeLead(lead);
  } catch (e) {
    console.error('analysis failed', e);
    payload = { lead, error: e.message, valuation: { notes: [`Analysis failed: ${e.message}`] }, offers: [], comps: [], score: { score: 0, label: 'REVIEW', reasons: [] }, links: lookupLinks(lead.address) };
  }

  if (tenant) {
    payload.biz = bizOf(tenant);
    const id = newId(), source = leadSource(lead.tracking);
    let html = '';
    try { html = dealSheetHtml(payload, { app: true }); } catch (e) { console.error('sheet', e); }
    try {
      await putDoc(`t/${tenant.id}/leads/${id}`, {
        id, createdAt: Date.now(), status: 'new', source, lead, brief: payload.error ? null : brief(payload),
        summary: payload.error ? `Analysis failed: ${payload.error}` : smsText(payload), html,
      });
    } catch (e) { console.error('save tenant lead', e); return res.status(500).json({ error: 'Could not save. Please call us.' }); }
    await runAutomations(tenant.id, 'lead_created', { leadId: id, source }).catch(e => console.error('automations', e.message));
    const s = tenant.settings || {};
    const r = await Promise.allSettled([
      sendEmail(payload, { to: s.notifyEmail || tenant.email }),
      s.metaPixelId && s.metaCapiToken ? sendMetaCAPI({ lead, eventId, ip, userAgent, sourceUrl: b.pageUrl, pixelId: s.metaPixelId, capiToken: s.metaCapiToken }) : null,
    ]);
    r.forEach((x, i) => x.status === 'rejected' && console.error(['tenant email', 'tenant capi'][i], x.reason));
    return res.status(200).json({ ok: true });
  }

  // Your own funnel (no tenant): also save it to the operator account's inbox, if one is set
  try {
    const op = await getDoc('idx/operator').catch(() => null);
    if (op?.uid) {
      const id = newId(); let html = '';
      try { html = dealSheetHtml(payload, { app: true }); } catch {}
      await putDoc(`t/${op.uid}/leads/${id}`, { id, createdAt: Date.now(), status: 'new', source: leadSource(lead.tracking), lead,
        brief: payload.error ? null : brief(payload), summary: payload.error ? `Analysis failed: ${payload.error}` : smsText(payload), html });
    }
  } catch (e) { console.error('save operator lead', e); }

  // Fan out notifications; never fail the seller's submit because of them
  const results = await Promise.allSettled([
    sendWebhook(payload),
    sendEmail(payload),
    sendSms(payload),
    sendPush(payload),
    sendMetaCAPI({ lead, eventId, ip, userAgent, sourceUrl: b.pageUrl }),
  ]);
  results.forEach((r, i) => r.status === 'rejected' && console.error(['webhook', 'email', 'sms', 'push', 'capi'][i], r.reason));

  // Seller only sees a thank-you — offers stay on your side
  return res.status(200).json({ ok: true });
}
