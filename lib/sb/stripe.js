// Amped Recruiting's own Stripe client (no SDK). Uses Amped's own Stripe account via AMPED_STRIPE_SECRET_KEY,
// kept fully separate from JStar Pro's Stripe setup in lib/stripe.js.

const enc = (obj, prefix = '', out = new URLSearchParams()) => {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === 'object' ? enc(x, `${key}[${i}]`, out) : out.append(`${key}[${i}]`, String(x))));
    else if (typeof v === 'object') enc(v, key, out);
    else out.append(key, String(v));
  }
  return out;
};

export const stripeReady = () => !!process.env.AMPED_STRIPE_SECRET_KEY;

export async function stripe(method, path, params = {}, { idem } = {}) {
  const key = process.env.AMPED_STRIPE_SECRET_KEY;
  if (!key) throw new Error('AMPED_STRIPE_SECRET_KEY not set');
  const qs = enc(params).toString();
  const get = method === 'GET';
  const headers = { Authorization: `Bearer ${key}` };
  if (!get) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (idem && !get) headers['Idempotency-Key'] = idem;
  const r = await fetch(`https://api.stripe.com/v1/${path}${get && qs ? '?' + qs : ''}`, { method, headers, body: get ? undefined : qs });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.message || `Stripe ${r.status}`); e.status = r.status; e.code = j.error?.code; throw e; }
  return j;
}
