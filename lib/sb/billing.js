// Stripe events for Amped Recruiting plans (Starter, Pro, Max, Sponsored; monthly). Tagged with metadata.app = 'sb'.
import { getUser, saveUser, TIERS } from './core.js';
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
