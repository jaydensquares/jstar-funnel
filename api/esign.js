// E-signatures: send a filled-in contract for signature by link. The sender signs when sending,
// the other party opens /sign?k=<key> on any phone, agrees to sign electronically, and draws or types
// a signature. The signed copy keeps the exact contract text, a SHA-256 hash of it and an audit trail.
import crypto from 'node:crypto';
import { getActor, getUserById, bizOf, sendPlainEmail, OWNER_BIZ } from '../lib/auth.js';
import { getDoc, putDoc, listDocs } from '../lib/db.js';
import { getDeal, saveDeal } from '../lib/store.js';
import { runAutomations } from '../lib/automations.js';

export const maxDuration = 30;
const base = sc => (sc ? `t/${sc}` : 'owner');
const ID = /^[a-z0-9]{6,40}$/, KEY = /^[a-f0-9]{32}$/;
const hex = n => crypto.randomBytes(n).toString('hex');
const clip = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const originOf = req => `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
const ipOf = req => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || '';
const DOCS = { psa: 'Purchase Agreement', assign: 'Assignment of Contract', jv: 'JV Agreement', pdf: 'Document' };
const MAX_PDF = 3 * 1024 * 1024;

// The contract body comes from our own contract page, but strip anything active anyway:
// it is shown to people outside the account.
export function cleanHtml(h) {
  return String(h || '').slice(0, 250000)
    .replace(/<(script|style|iframe|object|embed|link|meta|base|form|svg|math)\b[\s\S]*?(<\/\1>|$)/gi, '')
    .replace(/<(script|iframe|object|embed|link|meta|base|form|input|button|textarea|select)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|xlink:href|action)\s*=\s*("|')\s*(javascript|data|vbscript):[^"']*\2/gi, '$1="#"');
}
const okSig = s => typeof s === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 200000;

async function bizFor(sc) {
  if (!sc) { const n = process.env.NOTIFY_EMAIL?.split(',')[0] || ''; return { ...OWNER_BIZ, email: n, notify: n }; }
  const u = await getUserById(sc); if (!u) return null;
  return { ...bizOf(u), notify: u.settings?.notifyEmail || u.email };
}

// What a signer may see: the contract, everyone's name and signature status, and their own role
function view(env, idx) {
  const me = env.parties[idx];
  return {
    title: env.title, html: env.html, pdf: env.doc === 'pdf', signedPdf: !!env.signedPdf, status: env.status, hash: env.hash, createdAt: env.createdAt, completedAt: env.completedAt || null,
    company: env.company, you: { role: me.role, name: me.name, signed: !!me.signedAt },
    parties: env.parties.map(p => ({ role: p.role, name: p.name, signedAt: p.signedAt || null, sig: p.signedAt ? p.sig : null, typed: p.typed || '', email: p.email ? p.email.replace(/^(.).*(@.*)$/, '$1•••$2') : '' })),
    audit: env.status === 'completed' ? env.events.map(e => ({ at: e.at, text: e.text })) : [],
    voided: env.status === 'voided',
  };
}
const summary = env => ({ id: env.id, dealId: env.dealId, doc: env.doc, title: env.title, status: env.status, createdAt: env.createdAt, completedAt: env.completedAt || null,
  parties: env.parties.map(p => ({ role: p.role, name: p.name, email: p.email || '', phone: p.phone || '', signedAt: p.signedAt || null, viewedAt: p.viewedAt || null, key: p.key })) });

async function finishIfDone(env, sc, origin) {
  if (env.status === 'completed' || !env.parties.every(p => p.signedAt)) return false;
  env.status = 'completed'; env.completedAt = Date.now();
  env.events.push({ at: env.completedAt, text: 'All parties signed. Document completed.' });
  if (env.doc === 'pdf') await signedPdf(env).catch(e => console.error('signed pdf', e.message));
  const deal = env.dealId && await getDeal(env.dealId, sc).catch(() => null);
  if (deal) { deal.history = [...(deal.history || []), { at: env.completedAt, text: `${env.title} signed by everyone` }].slice(-50); if (env.doc === 'psa' && deal.status !== 'closed' && ['lead', 'offer'].includes(deal.status)) deal.status = 'contract'; await saveDeal(deal, sc).catch(() => {}); }
  // Everyone gets the link to the signed copy
  const biz = await bizFor(sc);
  for (const p of env.parties) {
    const to = p.email || (p.sender ? biz?.notify : '');
    if (!to) continue;
    const link = `${origin}/sign?k=${p.key}`;
    await sendPlainEmail(to, `Signed: ${env.title}`, `Everyone has signed the ${env.title}.\n\nView or download the signed copy: ${link}`,
      `<p>Everyone has signed the <b>${esc(env.title)}</b>.</p><p><a href="${link}" style="display:inline-block;background:#111;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600">View the signed copy</a></p><p style="color:#666;font-size:13px">Open it and use Print / Save PDF to keep a copy.</p>`,
      undefined, env.company).catch(e => console.error('esign done mail', e.message));
  }
  await runAutomations(sc, 'contract_signed', { dealId: env.dealId, title: env.title, doc: env.doc }).catch(() => {});
  return true;
}


// Uploaded PDFs: the signed copy is the original PDF with a signature + audit page added at the end
async function signedPdf(env) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const src = await getDoc(`esf/${env.id}`); if (!src?.data) return;
  const doc = await PDFDocument.load(Buffer.from(src.data, 'base64'), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([612, 792]), y = 740;
  const line = (t, o = {}) => { const f = o.bold ? bold : font, sz = o.size || 10; for (const part of wrap(String(t), f, sz, 512)) { if (y < 60) { page = doc.addPage([612, 792]); y = 740; } page.drawText(part, { x: 50, y, size: sz, font: f, color: o.color || rgb(0.1, 0.1, 0.1) }); y -= sz + 5; } };
  const wrap = (t, f, sz, w) => { const out = []; let cur = ''; for (const word of t.replace(/[^\x20-\x7E]/g, ' ').split(' ')) { const next = cur ? cur + ' ' + word : word; if (f.widthOfTextAtSize(next, sz) > w && cur) { out.push(cur); cur = word; } else cur = next; } if (cur) out.push(cur); return out; };
  line('Signatures', { bold: true, size: 18 }); y -= 4; line(env.title, { size: 11, color: rgb(0.35, 0.35, 0.35) }); y -= 10;
  line('By signing, each party agrees to the document above and agrees that electronic signatures are binding.'); y -= 16;
  for (const p of env.parties) {
    if (y < 170) { page = doc.addPage([612, 792]); y = 740; }
    if (p.sig) { const img = await doc.embedPng(Buffer.from(p.sig.split(',')[1], 'base64')); const s = Math.min(220 / img.width, 60 / img.height); page.drawImage(img, { x: 50, y: y - 60, width: img.width * s, height: img.height * s }); }
    y -= 66; page.drawLine({ start: { x: 50, y }, end: { x: 330, y }, thickness: 0.8, color: rgb(0.2, 0.2, 0.2) }); y -= 14;
    line(`${p.role}: ${p.typed || p.name}`, { bold: true }); line(`Signed ${new Date(p.signedAt).toUTCString()}${p.ip ? ' from IP ' + p.ip : ''}`, { size: 9, color: rgb(0.4, 0.4, 0.4) }); y -= 14;
  }
  y -= 6; line('Certificate of completion', { bold: true, size: 12 }); line(`Original document SHA-256: ${env.hash}`, { size: 8 }); y -= 4;
  for (const e of env.events) line(`${new Date(e.at).toUTCString()}  ${e.text}`, { size: 8, color: rgb(0.3, 0.3, 0.3) });
  const out = Buffer.from(await doc.save()).toString('base64');
  await putDoc(`esf/${env.id}-signed`, { data: out, at: Date.now() }, { keep: 1 }); env.signedPdf = true;
}

async function invite(env, p, origin, biz) {
  const link = `${origin}/sign?k=${p.key}`;
  if (!p.email) return;
  await sendPlainEmail(p.email, `Please sign: ${env.title}`, `${biz?.signer || env.company} sent you the ${env.title} to sign.\n\nOpen it, read it, and sign on your phone or computer: ${link}`,
    `<p>Hi ${esc(p.name.split(' ')[0] || 'there')},</p><p>${esc(biz?.signer || env.company)} at ${esc(env.company)} sent you the <b>${esc(env.title)}</b> to sign.</p><p><a href="${link}" style="display:inline-block;background:#111;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:600">Review and sign</a></p><p style="color:#666;font-size:13px">Takes about a minute. Works on your phone.</p>`,
    biz?.email || undefined, env.company).catch(e => console.error('esign invite', e.message));
}

export default async function handler(req, res) {
  if (req.method === 'GET' && req.query?.pdf) {
    const k = String(req.query.pdf); if (!KEY.test(k)) return res.status(404).send('Not found');
    const ix = await getDoc(`es/${k}`).catch(() => null), env = ix && await getDoc(`${base(ix.scope)}/esign/${ix.id}`).catch(() => null);
    if (!env || env.doc !== 'pdf' || env.parties[ix.idx]?.key !== k) return res.status(404).send('Not found');
    const f = await getDoc(`esf/${env.id}${req.query.signed && env.signedPdf ? '-signed' : ''}`).catch(() => null); if (!f?.data) return res.status(404).send('Not found');
    const name = (env.title.replace(/[^\w .-]+/g, '').trim() || 'document') + (req.query.signed ? ' (signed)' : '') + '.pdf';
    res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `${req.query.dl ? 'attachment' : 'inline'}; filename="${name}"`); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(Buffer.from(f.data, 'base64'));
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {}, origin = originOf(req);

  // ── Public: the signer's link ──
  if (b.action === 'open' || b.action === 'sign') {
    const k = String(b.k || ''); if (!KEY.test(k)) return res.status(404).json({ error: 'This signing link is not valid.' });
    const ix = await getDoc(`es/${k}`).catch(() => null); if (!ix) return res.status(404).json({ error: 'This signing link is not valid.' });
    const path = `${base(ix.scope)}/esign/${ix.id}`, env = await getDoc(path).catch(() => null);
    if (!env) return res.status(404).json({ error: 'This document is no longer available.' });
    const p = env.parties[ix.idx]; if (!p || p.key !== k) return res.status(404).json({ error: 'This signing link is not valid.' });
    if (b.action === 'open') {
      if (!p.viewedAt && !p.sender) { p.viewedAt = Date.now(); env.events.push({ at: p.viewedAt, text: `Opened by ${p.name} (${p.role}) from IP ${ipOf(req) || 'unknown'}` }); await putDoc(path, env, { keep: 3 }); }
      return res.status(200).json(view(env, ix.idx));
    }
    if (env.status === 'voided') return res.status(409).json({ error: 'The sender canceled this document.' });
    if (p.signedAt) return res.status(200).json(view(env, ix.idx));
    if (b.agree !== true) return res.status(400).json({ error: 'Check the box to agree to sign electronically.' });
    const name = clip(b.name, 120); if (name.length < 2) return res.status(400).json({ error: 'Type your full legal name.' });
    if (!okSig(b.sig)) return res.status(400).json({ error: 'Draw or type your signature.' });
    p.signedAt = Date.now(); p.sig = b.sig; p.typed = name; p.ip = ipOf(req); p.ua = clip(req.headers['user-agent'], 300);
    env.events.push({ at: p.signedAt, text: `Signed by ${name} (${p.role}) from IP ${p.ip || 'unknown'}. Agreed to use electronic records and signatures.` });
    await finishIfDone(env, ix.scope, origin);
    await putDoc(path, env, { keep: 3 });
    if (env.status !== 'completed') { // tell the sender someone signed
      const biz = await bizFor(ix.scope);
      if (biz?.notify) await sendPlainEmail(biz.notify, `${name} signed the ${env.title}`, `${name} (${p.role}) signed the ${env.title}. Waiting on: ${env.parties.filter(x => !x.signedAt).map(x => x.name).join(', ')}.\n\n${origin}/contract?id=${env.dealId}&doc=${env.doc}`, undefined, undefined, 'JStar Pro').catch(() => {});
    }
    return res.status(200).json(view(env, ix.idx));
  }

  // ── Account actions ──
  const actor = await getActor(req, b); if (!actor) return res.status(401).json({ error: 'Log in again.' });
  const sc = actor.scope, col = `${base(sc)}/esign`;

  if (b.action === 'list') {
    const all = (await listDocs(col).catch(() => [])).filter(e => !b.dealId || e.dealId === b.dealId).sort((a, c) => c.createdAt - a.createdAt);
    return res.status(200).json({ items: all.slice(0, 50).map(summary) });
  }

  if (b.action === 'send') {
    const doc = DOCS[b.doc] ? b.doc : 'psa', isPdf = doc === 'pdf';
    const dealId = ID.test(String(b.dealId || '')) ? String(b.dealId) : '';
    if (!isPdf && !dealId) return res.status(400).json({ error: 'Save the deal first.' });
    const deal = dealId ? await getDeal(dealId, sc).catch(() => null) : null; if (!isPdf && !deal) return res.status(404).json({ error: 'Deal not found.' });
    let html, pdfBuf = null, pdfTitle = '';
    if (isPdf) {
      const m = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.pdf || '')); if (!m) return res.status(400).json({ error: 'Upload a PDF.' });
      pdfBuf = Buffer.from(m[1], 'base64'); if (pdfBuf.length > MAX_PDF) return res.status(400).json({ error: 'That PDF is over 3 MB. Try a smaller file.' });
      if (pdfBuf.subarray(0, 5).toString() !== '%PDF-') return res.status(400).json({ error: 'That file isn\u2019t a PDF.' });
      try { const { PDFDocument } = await import('pdf-lib'); await PDFDocument.load(pdfBuf, { ignoreEncryption: true }); } catch { return res.status(400).json({ error: 'That PDF can\u2019t be opened. If it\u2019s password protected, save an unlocked copy.' }); }
      pdfTitle = clip(b.title, 120) || 'Document';
      html = `<h1>${esc(pdfTitle)}</h1><p class="sub">PDF document${deal?.address?.street ? ' · ' + esc(deal.address.street) : ''}</p>`;
    } else { html = cleanHtml(b.html); if (html.length < 200) return res.status(400).json({ error: 'The contract is empty.' }); }
    const biz = actor.biz || {};
    const meName = clip(b.me?.name || biz.signer, 120), meRole = clip(b.me?.role || 'Buyer', 40);
    if (!okSig(b.me?.sig) || meName.length < 2) return res.status(400).json({ error: 'Sign first, then send.' });
    const others = (Array.isArray(b.signers) ? b.signers : []).slice(0, 4).map(s => ({ role: clip(s.role, 40) || 'Signer', name: clip(s.name, 120), email: clip(s.email, 160).toLowerCase(), phone: clip(s.phone, 40) }))
      .filter(s => s.name.length >= 2);
    if (!others.length) return res.status(400).json({ error: 'Add who needs to sign.' });
    if (others.some(s => s.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email))) return res.status(400).json({ error: 'Check the email address.' });
    const id = hex(8), now = Date.now(), ip = ipOf(req);
    const parties = [{ role: meRole, name: meName, sender: true, key: hex(16), signedAt: now, sig: b.me.sig, typed: meName, ip, ua: clip(req.headers['user-agent'], 300) },
      ...others.map(s => ({ ...s, key: hex(16) }))];
    const env = { id, dealId, doc, title: isPdf ? pdfTitle : `${DOCS[doc]}: ${clip(deal.address?.street, 120) || 'Property'}`, company: biz.company || 'JStar Pro',
      html, hash: crypto.createHash('sha256').update(isPdf ? pdfBuf : html).digest('hex'), status: 'sent', createdAt: now, parties,
      events: [{ at: now, text: `Created and signed by ${meName} (${meRole}) from IP ${ip || 'unknown'}. Document SHA-256 ${''}` }] };
    env.events[0].text += env.hash;
    env.events.push({ at: now, text: `Sent to ${others.map(s => `${s.name} (${s.role}${s.email ? `, ${s.email}` : ''})`).join(', ')}` });
    await Promise.all(parties.map((p, idx) => putDoc(`es/${p.key}`, { scope: sc, id, idx }, { keep: 1 })));
    if (isPdf) await putDoc(`esf/${id}`, { data: pdfBuf.toString('base64'), at: now }, { keep: 1 });
    await putDoc(`${col}/${id}`, env, { keep: 3 });
    if (deal) { deal.history = [...(deal.history || []), { at: now, text: `${isPdf ? pdfTitle : DOCS[doc]} sent for signature to ${others.map(s => s.name).join(', ')}` }].slice(-50); await saveDeal(deal, sc).catch(() => {}); }
    for (const p of parties.slice(1)) await invite(env, p, origin, biz);
    return res.status(200).json({ item: summary(env), links: parties.slice(1).map(p => ({ name: p.name, phone: p.phone, url: `${origin}/sign?k=${p.key}` })) });
  }

  const id = String(b.id || ''); if (!/^[a-f0-9]{16}$/.test(id)) return res.status(400).json({ error: 'Bad id.' });
  const env = await getDoc(`${col}/${id}`).catch(() => null); if (!env) return res.status(404).json({ error: 'Not found.' });
  if (b.action === 'remind') {
    if (env.status !== 'sent') return res.status(409).json({ error: 'Nothing left to sign.' });
    const biz = actor.biz || {}; let n = 0;
    for (const p of env.parties) if (!p.signedAt && p.email) { await invite(env, p, origin, biz); n++; }
    env.events.push({ at: Date.now(), text: `Reminder sent to ${n} signer${n === 1 ? '' : 's'}` }); await putDoc(`${col}/${id}`, env, { keep: 3 });
    return res.status(200).json({ ok: true, sent: n });
  }
  if (b.action === 'void') {
    if (env.status !== 'sent') return res.status(409).json({ error: 'Only unsigned documents can be canceled.' });
    env.status = 'voided'; env.events.push({ at: Date.now(), text: 'Canceled by the sender' }); await putDoc(`${col}/${id}`, env, { keep: 3 });
    return res.status(200).json({ item: summary(env) });
  }
  return res.status(400).json({ error: 'Unknown action.' });
}
