// Forms & surveys: build a form, share its link (/form/<id>), and collect responses.
// A seller form can create leads, a buyer form adds to your buyers list, or it just collects answers.
import crypto from 'node:crypto';
import { getActor, getUserById, sendPlainEmail } from '../lib/auth.js';
import { getDoc, putDoc, listDocs, deleteDoc, deleteTree, newId } from '../lib/db.js';
import { runAutomations } from '../lib/automations.js';
import { cleanBuyer } from './buyers.js';
import leadHandler from './lead.js';

export const maxDuration = 30;
const base = sc => (sc ? `t/${sc}` : 'owner');
const hex = n => crypto.randomBytes(n).toString('hex');
const clip = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FID = /^[a-f0-9]{12}$/;
const TYPES = ['text', 'long', 'email', 'phone', 'number', 'select', 'multi', 'yesno', 'date'];
export const MAPS = {
  seller: ['firstName', 'lastName', 'fullName', 'phone', 'email', 'street', 'city', 'state', 'zip', 'timeline', 'condition', 'asking', 'notes'],
  buyer: ['name', 'company', 'email', 'phone', 'areas', 'minPrice', 'maxPrice', 'notes'],
  none: [],
};

function cleanForm(f, prev = {}) {
  const purpose = MAPS[f.purpose] ? f.purpose : 'none';
  const fields = (Array.isArray(f.fields) ? f.fields : []).slice(0, 40).map(x => ({
    id: /^[a-z0-9]{4,12}$/.test(x.id) ? x.id : hex(3),
    label: clip(x.label, 160) || 'Question', type: TYPES.includes(x.type) ? x.type : 'text', required: !!x.required,
    help: clip(x.help, 200), options: ['select', 'multi'].includes(x.type) ? (Array.isArray(x.options) ? x.options : String(x.options || '').split('\n')).map(o => clip(o, 80)).filter(Boolean).slice(0, 30) : [],
    map: MAPS[purpose].includes(x.map) ? x.map : '',
  }));
  return {
    id: prev.id || hex(6), createdAt: prev.createdAt || Date.now(), updatedAt: Date.now(),
    name: clip(f.name, 80) || 'Untitled form', title: clip(f.title, 120), intro: clip(f.intro, 600), purpose, fields,
    thanks: clip(f.thanks, 400) || 'Thanks! We got your answers.', redirect: /^https:\/\/[^\s"'<>]{3,300}$/.test(f.redirect || '') ? f.redirect : '',
    notify: f.notify !== false, on: f.on !== false, responses: prev.responses || 0, lastAt: prev.lastAt || null,
  };
}
const fpath = (sc, id) => `${base(sc)}/forms/${id}`;

// Turn answers into lead / buyer fields using each question's "saves to" setting
function mapped(form, answers) {
  const o = {};
  for (const f of form.fields) if (f.map && answers[f.id] != null && answers[f.id] !== '') o[f.map] = Array.isArray(answers[f.id]) ? answers[f.id].join(', ') : String(answers[f.id]);
  if (o.fullName && !o.firstName) { const [a, ...r] = o.fullName.trim().split(/\s+/); o.firstName = a; o.lastName = o.lastName || r.join(' '); }
  return o;
}

async function makeLead(sc, u, form, m, answers) {
  const notes = form.fields.filter(f => !f.map || f.map === 'notes').map(f => `${f.label}: ${Array.isArray(answers[f.id]) ? answers[f.id].join(', ') : answers[f.id] ?? ''}`).filter(l => !/: $/.test(l)).join('\n');
  // Full address + phone: run it through the normal funnel pipeline (comps, offer range, score, email)
  if (u?.slug && m.street && m.city && m.state && m.zip && m.firstName && String(m.phone || '').replace(/\D/g, '').length >= 10) {
    let out = null; const res = { status: c => ({ json: j => { out = { c, j }; return res; } }), setHeader() {} };
    await leadHandler({ method: 'POST', headers: {}, body: { tenant: u.slug, street: m.street, city: m.city, state: m.state, zip: m.zip, firstName: m.firstName, lastName: m.lastName || '', phone: m.phone, email: m.email || '', timeline: m.timeline || '', condition: /good|great|fair|poor|bad/i.test(m.condition || '') ? m.condition.toLowerCase() : 'moderate', asking: m.asking || '', reasonDetail: notes, tracking: { utm_source: 'form', utm_campaign: form.name } } }, res).catch(e => console.error('form lead', e.message));
    if (out?.c === 200) return true;
  }
  const id = newId(), now = Date.now();
  await putDoc(`${base(sc)}/leads/${id}`, { id, createdAt: now, updatedAt: now, status: 'new', source: `Form: ${form.name}`,
    lead: { firstName: m.firstName || m.fullName || 'Unknown', lastName: m.lastName || '', phone: m.phone || '', email: m.email || '', street: m.street || '', city: m.city || '', state: (m.state || '').toUpperCase(), zip: m.zip || '',
      address: [m.street, m.city, [m.state, m.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '), timeline: m.timeline || '', condition: m.condition || '', reasonDetail: notes, submittedAt: new Date().toISOString() },
    brief: null, summary: notes.slice(0, 300) });
  await runAutomations(sc, 'lead_created', { leadId: id, source: `Form: ${form.name}` }).catch(() => {});
  return true;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {};

  // ── Public form ──
  if (b.action === 'public' || b.action === 'submit') {
    const id = String(b.id || ''); if (!FID.test(id)) return res.status(404).json({ error: 'This form was not found.' });
    const ix = await getDoc(`fm/${id}`).catch(() => null), form = ix && await getDoc(fpath(ix.scope, id)).catch(() => null);
    const u = ix?.scope ? await getUserById(ix.scope) : null;
    if (!form || !form.on || (ix.scope && (!u || u.disabled))) return res.status(404).json({ error: 'This form is closed.' });
    const company = u ? (u.company || u.name) : 'JStar Acquisitions';
    if (b.action === 'public') return res.status(200).json({ company, title: form.title || form.name, intro: form.intro, fields: form.fields.map(({ map, ...f }) => f), thanks: form.thanks, redirect: form.redirect });
    if (b.website) return res.status(200).json({ ok: true, thanks: form.thanks }); // bot trap
    const answers = {}, errs = [];
    for (const f of form.fields) {
      let v = b.answers?.[f.id];
      if (f.type === 'multi') v = (Array.isArray(v) ? v : []).map(x => clip(x, 80)).filter(x => f.options.includes(x));
      else if (f.type === 'select') v = f.options.includes(v) ? v : '';
      else if (f.type === 'yesno') v = v === 'Yes' || v === 'No' ? v : '';
      else v = clip(v, f.type === 'long' ? 3000 : 300);
      if (f.type === 'email' && v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) errs.push(`Check “${f.label}”.`);
      if (f.required && (!v || (Array.isArray(v) && !v.length))) errs.push(`“${f.label}” is required.`);
      answers[f.id] = v;
    }
    if (errs.length) return res.status(400).json({ error: errs[0] });
    const rid = hex(6), now = Date.now();
    await putDoc(`${base(ix.scope)}/fresp/${id}/${rid}`, { id: rid, at: now, answers }, { keep: 1 });
    form.responses = (form.responses || 0) + 1; form.lastAt = now; await putDoc(fpath(ix.scope, id), form, { keep: 2 });
    const m = mapped(form, answers);
    try {
      if (form.purpose === 'seller') await makeLead(ix.scope, u, form, m, answers);
      if (form.purpose === 'buyer' && (m.name || m.email || m.phone)) {
        const notes = form.fields.filter(f => !f.map || f.map === 'notes').map(f => `${f.label}: ${Array.isArray(answers[f.id]) ? answers[f.id].join(', ') : answers[f.id] ?? ''}`).filter(l => !/: $/.test(l)).join('\n');
        const d = cleanBuyer({ ...m, name: m.name || m.email || m.phone, notes });
        await putDoc(`${base(ix.scope)}/buyers/${d.id}`, d);
      }
    } catch (e) { console.error('form route', e.message); }
    if (form.notify && form.purpose !== 'seller') { // seller leads already email you from the lead pipeline
      const to = u ? (u.settings?.notifyEmail || u.email) : process.env.NOTIFY_EMAIL?.split(',')[0];
      const rows = form.fields.map(f => [f.label, Array.isArray(answers[f.id]) ? answers[f.id].join(', ') : answers[f.id]]).filter(([, v]) => v);
      if (to) await sendPlainEmail(to, `New response: ${form.name}`, rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
        `<p><b>New response to ${esc(form.name)}</b></p><table cellpadding="6" style="border-collapse:collapse;font:14px sans-serif">${rows.map(([k, v]) => `<tr><td style="color:#666;vertical-align:top">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>`, m.email || undefined, 'JStar Pro').catch(() => {});
    }
    await runAutomations(ix.scope, 'form_submitted', { formId: id, formName: form.name, ...m }).catch(() => {});
    return res.status(200).json({ ok: true, thanks: form.thanks, redirect: form.redirect });
  }

  // ── Account ──
  const actor = await getActor(req, b); if (!actor) return res.status(401).json({ error: 'Log in again.' });
  const sc = actor.scope;
  if (b.action === 'list') {
    const forms = (await listDocs(`${base(sc)}/forms`).catch(() => [])).sort((a, z) => z.updatedAt - a.updatedAt);
    return res.status(200).json({ forms });
  }
  if (b.action === 'save') {
    const prev = b.form?.id && FID.test(b.form.id) ? await getDoc(fpath(sc, b.form.id)).catch(() => null) : null;
    if (!prev) { const n = (await listDocs(`${base(sc)}/forms`).catch(() => [])).length; if (n >= 50) return res.status(400).json({ error: 'You can have up to 50 forms.' }); }
    const f = cleanForm(b.form || {}, prev || {});
    if (!f.fields.length) return res.status(400).json({ error: 'Add at least one question.' });
    await putDoc(fpath(sc, f.id), f, { keep: 2 });
    if (!prev) await putDoc(`fm/${f.id}`, { scope: sc }, { keep: 1 });
    return res.status(200).json({ form: f });
  }
  const id = String(b.id || ''); if (!FID.test(id)) return res.status(400).json({ error: 'Bad id.' });
  if (b.action === 'responses') {
    const form = await getDoc(fpath(sc, id)).catch(() => null); if (!form) return res.status(404).json({ error: 'Not found.' });
    const items = (await listDocs(`${base(sc)}/fresp/${id}`).catch(() => [])).sort((a, z) => z.at - a.at).slice(0, 500);
    return res.status(200).json({ form, items });
  }
  if (b.action === 'delete') {
    await deleteDoc(fpath(sc, id)).catch(() => {}); await deleteTree(`${base(sc)}/fresp/${id}`).catch(() => {}); await deleteTree(`fm/${id}`).catch(() => {});
    return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ error: 'Unknown action.' });
}
