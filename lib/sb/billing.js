// Stripe events for Amped Recruiting plans (Starter, Pro, Max, Sponsored; monthly). Tagged with metadata.app = 'sb'.
import { getUser, saveUser, refCodeFor, TIERS, REF_CREDIT, TRIAL_DAILY } from './core.js';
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
  if (ev.type === 'checkout.session.completed' && ['paid', 'no_payment_required'].includes(o.payment_status)) {
    const tier = tierFrom(o) || 'starter', first = !u.paidUntil;
    const trial = o.payment_status === 'no_payment_required' && Number(m.trial) > 0 ? Number(m.trial) : 0;
    if (trial) {
      const trialEnd = Date.now() + trial * 864e5;
      await saveUser({ ...u, tier, trialUsed: true, trialEnd, stripeSubId: o.subscription, stripeCustomerId: o.customer || u.stripeCustomerId, paidUntil: Math.max(u.paidUntil || 0, trialEnd + GRACE) });
      // Referred friend on a trial: their $25 goes on as account credit, used by the first real bill
      if (u.referredBy && o.customer) await stripe('POST', `customers/${o.customer}/balance_transactions`, { amount: -REF_CREDIT * 100, currency: 'usd', description: 'Referral discount', 'metadata[app]': 'sb' }, { idem: `sb-ref-friend-${u.id}` }).catch(e => console.error('sb ref friend credit', e.message));
      const p = TIERS[tier];
      sendPlainEmail(u.email, `Your ${trial}-day Amped Recruiting ${p.name} trial has started`, `You're in. Your free ${trial}-day trial of Amped Recruiting ${p.name} is active: ${p.sports} sport${p.sports > 1 ? 's' : ''}, ${p.daily} coach emails a day, AI-written emails and full tracking. During the trial you can email ${TRIAL_DAILY} coaches a day; your full ${p.daily} a day starts when it ends.\n\nYour card is charged $${p.price}${u.referredBy ? ` (minus your $${REF_CREDIT} referral discount)` : ''} on ${new Date(trialEnd).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} unless you cancel before then. Cancel any time from your Account page.\n\nAmped Recruiting`, null, null, 'Amped Recruiting').catch(() => {});
      return;
    }
    await saveUser({ ...u, tier, setupPaid: u.setupPaid || !!TIERS[tier].setup, stripeSubId: o.subscription, stripeCustomerId: o.customer || u.stripeCustomerId, paidUntil: Math.max(u.paidUntil || 0, Date.now() + 31 * 864e5 + GRACE) });
    const p = TIERS[tier];
    if (first && u.referredBy) await rewardReferrer(u.id).catch(e => console.error('sb ref reward', e.message));
    if (first) sendPlainEmail(u.email, `Your Amped Recruiting ${p.name} plan is active`, `You're in. Amped Recruiting ${p.name} is active: ${p.sports} sport${p.sports > 1 ? 's' : ''}, ${p.daily} coach emails a day${p.ai ? ', AI-written emails' : ''}${p.tracking ? ', profile and film tracking' : ''}.\n\nNext: open the coach list, filter by division, state and position, and send your first emails.\n\nAmped Recruiting`, null, null, 'Amped Recruiting').catch(() => {});
  }
  if (ev.type === 'invoice.created') await applyRefCredit(u, o);
  if (ev.type === 'invoice.paid') {
    if (u.referredBy && !u.refRewarded && (o.amount_paid || 0) > 0) await rewardReferrer(u.id).catch(e => console.error('sb ref reward', e.message));
    const end = Math.max(0, ...(o.lines?.data || []).map(l => l.period?.end || 0)) * 1000;
    if (end) await saveUser({ ...u, paidUntil: Math.max(u.paidUntil || 0, end + GRACE) });
  }
  if (ev.type === 'customer.subscription.updated' || ev.type === 'customer.subscription.deleted') {
    const live = ev.type === 'customer.subscription.updated' && LIVE.includes(o.status);
    const end = (o.current_period_end || o.items?.data?.[0]?.current_period_end || 0) * 1000;
    await saveUser({ ...u, tier: tierFrom(o) || u.tier, stripeSubId: o.id, paidUntil: live ? Math.max(end + GRACE, u.paidUntil || 0) : Math.min(u.paidUntil || 0, Date.now()), cancelAt: o.cancel_at ? o.cancel_at * 1000 : null, trialEnd: o.status === 'trialing' && o.trial_end ? o.trial_end * 1000 : null });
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

// After the friend's first payment, the referrer earns $25 into a credit bank on their Amped account.
// The bank is not Stripe balance: applyRefCredit moves at most REF_CAP of each monthly bill into Stripe.
// refFriends makes this safe on webhook retries (one credit per friend).
async function rewardReferrer(friendId) {
  const f = await getUser(friendId);
  if (!f?.referredBy || f.refRewarded) return;
  let r = await getUser(f.referredBy);
  if (!r || r.deleted || r.id === f.id) return;
  if (!(r.refFriends || []).includes(f.id)) {
    r = await refCodeFor(r);
    r = await saveUser({ ...r, refFriends: [...(r.refFriends || []), f.id], refCount: (r.refCount || 0) + 1, refBank: (r.refBank || 0) + REF_CREDIT * 100 });
    const first = String(f.name || 'A friend').split(' ')[0];
    sendPlainEmail(r.email, `You earned $${REF_CREDIT} off`, `${first} joined Amped Recruiting with your referral code. $${REF_CREDIT} has been added to your referral credit.\n\nCredit comes off your monthly bill automatically, up to half of each bill. Anything left over carries to the next month.\n\nKeep sharing your link: https://ampedrecruiting.com/?ref=${r.refCode}\n\nAmped Recruiting`, null, null, 'Amped Recruiting').catch(() => {});
  }
  await saveUser({ ...(await getUser(f.id)), refRewarded: Date.now() });
}

// On each renewal bill (still a draft), move banked credit into Stripe, capped at REF_CAP of the bill.
// Stripe applies customer credit when the draft is finalized. Idempotent per invoice.
export const REF_CAP = 0.5;
async function applyRefCredit(u, inv) {
  if (inv.billing_reason !== 'subscription_cycle' || inv.status !== 'draft' || !(u.refBank > 0)) return;
  if ((u.refInvoices || []).includes(inv.id) || !inv.customer || inv.customer !== u.stripeCustomerId) return;
  const amt = Math.min(u.refBank, Math.floor((inv.total || 0) * REF_CAP));
  if (amt <= 0) return;
  await stripe('POST', `customers/${inv.customer}/balance_transactions`, { amount: -amt, currency: inv.currency || 'usd', description: 'Referral credit', 'metadata[app]': 'sb', 'metadata[invoice]': inv.id }, { idem: `sb-ref-apply-${inv.id}` });
  await saveUser({ ...u, refBank: u.refBank - amt, refInvoices: [...(u.refInvoices || []), inv.id].slice(-24) });
}
