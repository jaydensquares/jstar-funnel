// Stripe events for Scoutbound memberships ($1,000/yr). Tagged with metadata.app = 'sb'.
import { getUser, saveUser } from './core.js';
import { sendPlainEmail } from '../auth.js';

const meta = o => o.metadata?.app ? o.metadata : o.subscription_details?.metadata?.app ? o.subscription_details.metadata : o.parent?.subscription_details?.metadata || {};
export const isSbEvent = ev => meta(ev.data?.object || {}).app === 'sb';
const LIVE = ['active', 'trialing', 'past_due'];

export async function sbStripeEvent(ev) {
  const o = ev.data.object, m = meta(o), uid = m.sbuid || o.client_reference_id;
  const u = uid && await getUser(uid);
  if (!u) return;
  if (ev.type === 'checkout.session.completed' && o.payment_status === 'paid') {
    const first = !u.paidUntil;
    await saveUser({ ...u, stripeSubId: o.subscription, stripeCustomerId: o.customer || u.stripeCustomerId, paidUntil: Math.max(u.paidUntil || 0, Date.now() + 366 * 864e5) });
    if (first) sendPlainEmail(u.email, 'Your Scoutbound membership is active', `You're in. Your Scoutbound membership is active for the next 12 months.\n\nNext: open the coach list, filter by division, state and position, and send your first emails.\n\nScoutbound`, null, null, 'Scoutbound').catch(() => {});
  }
  if (ev.type === 'invoice.paid' && o.lines?.data?.[0]?.period?.end) {
    await saveUser({ ...u, paidUntil: Math.max(u.paidUntil || 0, o.lines.data[0].period.end * 1000 + 3 * 864e5) });
  }
  if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
    const live = ev.type === 'customer.subscription.updated' && LIVE.includes(o.status);
    const end = (o.current_period_end || o.items?.data?.[0]?.current_period_end || 0) * 1000;
    await saveUser({ ...u, paidUntil: live ? Math.max(end, u.paidUntil || 0) : Math.min(u.paidUntil || 0, Date.now()), cancelAt: o.cancel_at ? o.cancel_at * 1000 : null });
  }
}
