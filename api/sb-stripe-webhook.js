// Amped Recruiting's own Stripe webhook: https://ampedrecruiting.com/api/sb-stripe-webhook
// Receives events from Amped's own Stripe account only (signed with AMPED_STRIPE_WEBHOOK_SECRET).
// Separate from JStar Pro's /api/stripe-webhook. Events: checkout.session.completed, invoice.paid,
// customer.subscription.updated, customer.subscription.deleted
import crypto from 'node:crypto';
import { sbStripeEvent } from '../lib/sb/billing.js';

export const config = { api: { bodyParser: false } };

async function rawBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  if (chunks.length) return Buffer.concat(chunks).toString('utf8');
  return typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
}

function verify(payload, header, secret, toleranceSec = 300) {
  const parts = String(header || '').split(',');
  const t = parts.find(p => p.startsWith('t='))?.slice(2);
  const v1s = parts.filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  if (!t || !v1s.length || Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const want = Buffer.from(crypto.createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex'));
  return v1s.some(v => { const got = Buffer.from(v); return got.length === want.length && crypto.timingSafeEqual(got, want); });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const secret = process.env.AMPED_STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).end();
  const payload = await rawBody(req);
  if (!verify(payload, req.headers['stripe-signature'], secret)) return res.status(400).json({ error: 'Bad signature' });
  try { await sbStripeEvent(JSON.parse(payload)); }
  catch (e) { console.error('amped webhook', e); return res.status(500).end(); }
  return res.status(200).json({ received: true });
}
