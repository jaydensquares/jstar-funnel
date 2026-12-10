// Stripe events for Amped Recruiting plans (Starter, Pro, Max, Sponsored; monthly). Tagged with metadata.app = 'sb'.
import { getUser, saveUser, refCodeFor, TIERS, REF_CREDIT } from './core.js';
import { stripe } from './stripe.js';
import { sendPlainEmail } from '../auth.js';

const meta = o => o.metadata?.app ? o.metadata : o.subscription_details?.metadata?.app ? o.subscription_details.metadata : o.parent?.subscription_details?.metadata || {};
export const isSbEvent = ev => meta(ev.data?.object || {}).app === 'sb';
const LIVE = ['active', 'trialing', 'past_due'];
const GRACE = 3 * 864e5;
const tierFrom = o => { const t = meta(o).tier || o.items?.data?.find(i => i.price?.recurring)?.price?.metadata?.tier; return TIERS[t] && t !== 'free' ? t : null; };

export async function sbStripeEvent(ev) {
  const o = ev.data.object, m = meta(o), uid = m.sbuid || o.client_reference_id;
  const u = uid && await getUser(uid);
  if (!u) return;
  if (ev.type === 'checkout.session.completed' && o.payment_status === 'paid') {
    const tier = tierFrom(o) || 'starter', first = !u.paidUntil;
    await saveUser({ ...u, tier, setupPaid: u.setupPaid || !!TIERS[tier].setup, stripeSubId: o.subscription, stripeCustomerId: o.customer || u.stripeCustomerId, paidUntil: Math.max(u.paidUntil || 0, Date.now() + 31 * 864e5 + GRACE) });
    const p = TIERS[tier];
    if (first && u.referredBy) await rewardReferrer(u.id).catch(e => console.error('sb ref reward', e.message));
    if (first) sendPlainEmail(u.email, `Your Amped Recruiting ${p.name} plan is active`, `You're in. Amped Recruiting ${p.name} is active: ${p.sports} sport${p.sports > 1 ? 's' : ''}, ${p.daily} coach emails a day${p.ai ? ', AI-written emails' : ''}${p.tracking ? ', profile and film tracking' : ''}.\n\nNext: open the coach list, filter by division, state and position, and send your first emails.\n\nAmped Recruiting`, null, null, 'Amped Recruiting').catch(() => {});
  }
  if (ev.type === 'invoice.paid') {
    const end = Math.max(0, ...(o.lines?.data || []).map(l => l.period?.end || 0)) * 1000;
    if (end) await saveUser({ ...u, paidUntil: Math.max(u.paidUntil || 0, end + GRACE) });
  }
  if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
    const live = ev.type === 'customer.subscription.updated' && LIVE.includes(o.status);
    const end = (o.current_period_end || o.items?.data?.[0]?.current_period_end || 0) * 1000;
    await saveUser({ ...u, tier: tierFrom(o) || u.tier, stripeSubId: o.id, paidUntil: live ? Math.max(end + GRACE, u.paidUntil || 0) : Math.min(u.paidUntil || 0, Date.now()), cancelAt: o.cancel_at ? o.cancel_at * 1000 : null });
  }
}

// Referrals. The friend's $25 off is a one-time Stripe coupon applied at their first checkout.
const REF_COUPON = 'amped_ref25';
export async function refCoupon() {
  try { return (await stripe('GET', `coupons/${REF_COUPON}`)).id; }
  catch (e) {
    if (e.status !== 404) throw e;
    try { return (await stripe('POST', 'coupons', { id: REF_COUPON, name: `Referral: $${REF_CREDIT} off`, amount_off: REF_CREDIT * 100, currency: 'usd', duration: 'once' })).id; }
    catch (e2) { if (e2.code === 'resource_already_exists') return REF_COUPON; throw e2; }
  }
}

// After the friend's first payment, the referrer gets $25 as Stripe customer credit: it comes off their next invoice.
// Idempotency keys make webhook retries safe (one credit per friend).
async function rewardReferrer(friendId) {
  const f = await getUser(friendId);
  if (!f?.referredBy || f.refRewarded) return;
  let r = await getUser(f.referredBy);
  if (!r || r.deleted || r.id === f.id) return;
  if (!r.stripeCustomerId) {
    const cu = await stripe('POST', 'customers', { email: r.email, name: r.name, 'metadata[app]': 'sb', 'metadata[sbuid]': r.id }, { idem: `sb-ref-cus-${r.id}` });
    r = await saveUser({ ...r, stripeCustomerId: cu.id });
  }
  await stripe('POST', `customers/${r.stripeCustomerId}/balance_transactions`, { amount: -REF_CREDIT * 100, currency: 'usd', description: `Referral credit: ${f.name || 'a friend'} joined`, 'metadata[app]': 'sb', 'metadata[friend]': f.id }, { idem: `sb-ref-credit-${f.id}` });
  await saveUser({ ...(await getUser(f.id)), refRewarded: Date.now() });
  r = await refCodeFor(await getUser(r.id));
  await saveUser({ ...r, refCount: (r.refCount || 0) + 1 });
  const first = String(f.name || 'A friend').split(' ')[0];
  sendPlainEmail(r.email, `You earned $${REF_CREDIT} off`, `${first} joined Amped Recruiting with your referral code. $${REF_CREDIT} has been added to your account and comes off your next payment.\n\nKeep sharing your link: https://ampedrecruiting.com/?ref=${r.refCode}\n\nAmped Recruiting`, null, null, 'Amped Recruiting').catch(() => {});
}
