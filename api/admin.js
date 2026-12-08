// Owner dashboard: every account, its plan, usage and leads. PIN only.
import { pinMatches } from '../lib/pin.js';
import { getDoc, putDoc, deleteDoc, deleteTree, listDocs, countDocs } from '../lib/db.js';
import { getUserById, getUserByEmail, getUserBySlug, saveUser, resetToken, sha, createUser, sessionCookie, OWNER_BIZ } from '../lib/auth.js';
import crypto from 'node:crypto';
import { PLANS, DOMAIN_ADDON_PRICE, tierOf, inTrial } from '../lib/plan.js';
import { stripe } from '../lib/stripe.js';
import { listSubs, arrFrom } from '../lib/arr.js';
import { meterKey, allowances } from '../lib/meter.js';
import { accountCost, vendorSpend, unitCosts, KINDS } from '../lib/costs.js';
import { getAff, saveAff, totals, payOut, publicAff } from '../lib/affiliate.js';
import { demoUser, seedDemo } from '../lib/demo.js';

export const maxDuration = 60;
const ID = /^[a-z0-9]{6,32}$/;
const month = () => new Date().toISOString().slice(0, 7).replace('-', '');
const slow = () => new Promise(r => setTimeout(r, 800));

function row(u, usage, leads) {
  const tier = tierOf(u);
  const paying = !!u.stripeSubId && tier !== 'trial';
  const mrr = (paying ? PLANS[tier].price : 0) + (u.plan?.domainSubId && u.plan?.customDomain ? DOMAIN_ADDON_PRICE : 0);
  return {
    inTrial: inTrial(u), listsUnlocked: (u.plan?.trialUnlocked || []).includes('listCalls'),
    id: u.id, name: u.name, email: u.email, company: u.company || '', slug: u.slug, phone: u.phone || '',
    createdAt: u.createdAt, disabled: !!u.disabled, tier, comp: !!u.plan?.comp, paying, operator: !!u.operator,
    domainAddon: !!u.plan?.customDomain, domain: u.domain ? { name: u.domain.name, status: u.domain.status } : null,
    usage: Object.fromEntries(KINDS.map(k => [k, usage?.[k] || 0])), limits: PLANS[tier].limits,
    leads, mrr,
    cost: accountCost(usage || {}, mrr, u),
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  if (!pinMatches(b.pin)) { await slow(); return res.status(401).json({ error: 'Wrong PIN.' }); }

  try {
    if (b.action === 'list') {
      const users = (await listDocs('users')).filter(u => !u.demo); // the demo login isn't a customer
      const m = month();
      const rows = await Promise.all(users.map(async u => row(u,
        await getDoc(`t/${u.id}/usage/${m}`).catch(() => null),
        await countDocs(`t/${u.id}/leads`).catch(() => 0))));
      rows.sort((a, z) => (z.createdAt || 0) - (a.createdAt || 0));
      const totals = {
        accounts: rows.length,
        paying: rows.filter(r => r.paying).length,
        trial: rows.filter(r => r.tier === 'trial').length,
        comp: rows.filter(r => r.comp).length,
        mrr: rows.reduce((s, r) => s + r.mrr, 0),
        runs: rows.reduce((s, r) => s + r.usage.runs, 0),
        photos: rows.reduce((s, r) => s + r.usage.photos, 0),
        leads: rows.reduce((s, r) => s + r.leads, 0),
      };
      const sum = k => Math.round(rows.reduce((s, r) => s + r.cost[k], 0) * 100) / 100;
      totals.cost = sum('cost'); totals.dataCost = sum('data'); totals.stripe = sum('stripe'); totals.affiliate = sum('affiliate');
      totals.profit = Math.round((totals.mrr - totals.cost) * 100) / 100;
      totals.margin = totals.mrr > 0 ? Math.round(totals.profit / totals.mrr * 100) : null;
      const prev = new Date(); prev.setUTCDate(1); prev.setUTCMonth(prev.getUTCMonth() - 1);
      const [cur, last] = await Promise.all([getDoc(meterKey(m)).catch(() => null), getDoc(meterKey(prev.toISOString().slice(0, 7).replace('-', ''))).catch(() => null)]);
      const support = (await listDocs('support').catch(() => [])).sort((a, z) => z.at - a.at).slice(0, 10);
      return res.status(200).json({ rows, totals, month: m, data: { cur: cur || {}, last: last || {}, allow: allowances() }, vendor: { cur: vendorSpend(cur || {}), last: vendorSpend(last || {}) }, units: unitCosts(), support });
    }

    if (b.action === 'arr') {
      // ARR from Stripe; comped and manual Agency plans aren't in Stripe so they're listed separately
      try {
        const r = arrFrom(await listSubs());
        const users = await listDocs('users').catch(() => []);
        const manual = users.filter(u => !u.stripeSubId && u.plan?.tier && !['trial'].includes(u.plan.tier) && !u.operator && !u.demo).length;
        return res.status(200).json({ ...r, manual });
      } catch (e) {
        console.error('admin arr', e.message);
        return res.status(200).json({ error: /permission|restricted|rak_/i.test(e.message) ? 'Your Stripe key can\'t read subscriptions. In Stripe, give the restricted key Subscriptions: Read.' : 'Couldn\'t load Stripe data: ' + e.message });
      }
    }

    // Affiliates: who's owed what, mark payouts sent, void a refunded line, ban
    if (b.action === 'affiliates') {
      const all = await listDocs('aff').catch(() => []);
      const list = all.map(a => ({ uid: a.uid, name: a.name, email: a.email, company: a.company, ...publicAff(a), payouts: (a.payouts || []).slice(0, 5) }))
        .sort((x, y) => y.totals.payable - x.totals.payable || y.totals.lifetime - x.totals.lifetime);
      const sum = k => Math.round(list.reduce((s, a) => s + a.totals[k], 0) * 100) / 100;
      return res.status(200).json({ affiliates: list, sums: { pending: sum('pending'), payable: sum('payable'), paid: sum('paid') } });
    }
    if (b.action === 'affPaid' || b.action === 'affVoid' || b.action === 'affBan' || b.action === 'affUnban') {
      const a = ID.test(String(b.id || '')) ? await getAff(b.id) : null;
      if (!a) return res.status(404).json({ error: 'Affiliate not found.' });
      if (b.action === 'affPaid') {
        const r = payOut(a, { ref: String(b.ref || '').slice(0, 80) });
        if (!r.amount) return res.status(400).json({ error: 'Nothing is ready to pay yet.' });
        await saveAff(r.a); return res.status(200).json({ ok: true, amount: r.amount });
      }
      if (b.action === 'affVoid') {
        await saveAff({ ...a, ledger: (a.ledger || []).map(l => l.id === b.line && l.status !== 'paid' ? { ...l, status: 'void' } : l) }); return res.status(200).json({ ok: true });
      }
      await saveAff({ ...a, status: b.action === 'affBan' ? 'banned' : 'active' }); return res.status(200).json({ ok: true });
    }
    if (b.action === 'enterApp') {
      // Sign the owner into the full app as the operator account (every paid tool, no limits).
      // If there's no operator account yet, use the account on NOTIFY_EMAIL, or create one.
      let op = null; const ix = await getDoc('idx/operator').catch(() => null);
      if (ix?.uid) op = await getUserById(ix.uid);
      if (!op) {
        const email = String(process.env.NOTIFY_EMAIL || '').split(/[,\s]+/).find(e => e.includes('@'))?.toLowerCase();
        if (email) op = await getUserByEmail(email);
        if (!op) {
          let slug = 'jstar-acquisitions'; for (let i = 2; await getUserBySlug(slug); i++) slug = `jstar-acquisitions-${i}`;
          op = await createUser({ name: OWNER_BIZ.signer, email: email || 'owner@getjstarpro.com', password: crypto.randomBytes(24).toString('base64url'), company: OWNER_BIZ.company, slug, phone: OWNER_BIZ.phone });
        }
        await putDoc('idx/operator', { uid: op.id, at: Date.now() });
      }
      if (!op.operator || op.disabled) op = await saveUser({ ...op, operator: true, disabled: false });
      res.setHeader('Set-Cookie', sessionCookie(op.id, op.sessVer || 0));
      return res.status(200).json({ ok: true, url: '/app#leads', email: op.email });
    }

    if (b.action === 'scoutbound') { // one-click sign-in to Scoutbound with full access
      const { ownerLink } = await import('./sb.js');
      return res.status(200).json({ ok: true, url: ownerLink() });
    }
    if (b.action === 'demo' || b.action === 'demoReset') {
      // Demo mode: sign this browser into the demo account (sample data), or put its sample data back
      const notify = String(process.env.NOTIFY_EMAIL || '').split(/[,\s]+/).find(e => e.includes('@'))?.toLowerCase();
      const { u, fresh } = await demoUser(notify);
      const seeded = (fresh || b.action === 'demoReset' || !(await countDocs(`t/${u.id}/leads`).catch(() => 0))) ? await seedDemo(u) : null;
      if (b.action === 'demo') res.setHeader('Set-Cookie', sessionCookie(u.id, u.sessVer || 0));
      return res.status(200).json({ ok: true, url: '/app#leads', seeded });
    }

    if (!ID.test(String(b.id || ''))) return res.status(400).json({ error: 'Bad account id.' });
    const u = await getUserById(b.id);
    if (!u) return res.status(404).json({ error: 'Account not found.' });

    if (b.action === 'unlockLists' || b.action === 'lockLists') {
      // Give a trial account its plan's full monthly owner lists now, instead of the trial cap
      const set = new Set(u.plan?.trialUnlocked || []);
      b.action === 'unlockLists' ? set.add('listCalls') : set.delete('listCalls');
      await saveUser({ ...u, plan: { ...(u.plan || {}), trialUnlocked: [...set] } });
      return res.status(200).json({ ok: true, listCalls: PLANS[tierOf(u)].limits.listCalls });
    }
    if (b.action === 'plan') {
      if (!PLANS[b.tier]) return res.status(400).json({ error: 'Bad plan.' });
      // A manual (comp) plan. A Stripe subscription change later will overwrite it.
      const saved = await saveUser({ ...u, plan: { ...(u.plan || {}), tier: b.tier, comp: b.tier !== 'trial' && !u.stripeSubId } });
      return res.status(200).json({ ok: true, tier: tierOf(saved) });
    }
    if (b.action === 'operator' || b.action === 'unoperator') {
      // One operator account: every paid feature, no limits, and your own funnel's leads land in its inbox
      const on = b.action === 'operator';
      if (on) {
        const prev = await getDoc('idx/operator').catch(() => null);
        if (prev?.uid && prev.uid !== u.id) { const p = await getUserById(prev.uid); if (p) await saveUser({ ...p, operator: false }); }
        await putDoc('idx/operator', { uid: u.id, at: Date.now() });
      } else await deleteDoc('idx/operator');
      await saveUser({ ...u, operator: on });
      return res.status(200).json({ ok: true });
    }
    if (b.action === 'disable' || b.action === 'enable') {
      // Disabling also signs them out everywhere
      await saveUser({ ...u, disabled: b.action === 'disable', sessVer: (u.sessVer || 0) + (b.action === 'disable' ? 1 : 0) });
      return res.status(200).json({ ok: true });
    }
    if (b.action === 'delete') {
      // Permanent: the account, its leads, deals, buyers and settings. Paying or operator accounts can't be deleted here.
      if (u.operator) return res.status(400).json({ error: 'Turn off operator first.' });
      if (u.stripeSubId && tierOf(u) !== 'trial' && !u.plan?.comp) return res.status(400).json({ error: 'They have an active subscription. Cancel it in Stripe first.' });
      const own = async k => { const ix = await getDoc(k).catch(() => null); if (ix?.uid === u.id) await deleteDoc(k); };
      await own(`idx/email/${sha(String(u.email || '').toLowerCase())}`);
      if (u.slug) await own(`idx/slug/${u.slug}`);
      if (u.domain?.name) { await own(`idx/host/${u.domain.name}`); await own(`idx/host/www.${u.domain.name}`); }
      if (u.stripeSubId) await own(`idx/stripe-sub/${u.stripeSubId}`);
      const n = await deleteTree(`t/${u.id}`);
      await deleteDoc(`users/${u.id}`);
      return res.status(200).json({ ok: true, removed: n });
    }
    if (b.action === 'email') {
      // Fix a typo'd sign-up email: moves the login index, updates the account and the Stripe customer
      const email = String(b.email || '').trim().toLowerCase();
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/.test(email)) return res.status(400).json({ error: 'That email doesn\'t look right.' });
      const taken = await getUserByEmail(email).catch(() => null);
      if (taken && taken.id !== u.id) return res.status(400).json({ error: 'Another account already uses that email.' });
      const oldKey = `idx/email/${sha(String(u.email || '').toLowerCase())}`;
      await putDoc(`idx/email/${sha(email)}`, { uid: u.id });
      const prev = await getDoc(oldKey).catch(() => null); if (prev?.uid === u.id && String(u.email || '').toLowerCase() !== email) await deleteDoc(oldKey);
      await saveUser({ ...u, email, ...(u.settings?.notifyEmail === u.email ? { settings: { ...u.settings, notifyEmail: email } } : {}) });
      let stripeNote = '';
      if (u.stripeCustomerId) await stripe('POST', `customers/${u.stripeCustomerId}`, { email }).catch(e => { stripeNote = ' Stripe customer email wasn\'t updated; change it in Stripe.'; console.error('admin email stripe', e.message); });
      return res.status(200).json({ ok: true, email, note: stripeNote });
    }
    if (b.action === 'resetLink') {
      if (u.disabled) return res.status(400).json({ error: 'Enable the account first.' });
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'getjstarpro.com');
      return res.status(200).json({ link: `https://${host}/reset?t=${encodeURIComponent(resetToken(u, 24 * 3600))}`, expires: '24 hours' });
    }
    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error('admin', e);
    return res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
}
