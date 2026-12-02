// Automations API: list / save / toggle / delete rules, plus what the builder needs (forms, campaigns)
import { getActor } from '../lib/auth.js';
import { getDoc, putDoc, listDocs, deleteDoc } from '../lib/db.js';
import { cleanRule, TRIGGERS } from '../lib/automations.js';

const base = sc => (sc ? `t/${sc}` : 'owner');
const ID = /^[a-f0-9]{12}$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const b = req.body || {}, actor = await getActor(req, b); if (!actor) return res.status(401).json({ error: 'Log in again.' });
  const sc = actor.scope, col = `${base(sc)}/autos`;
  if (b.action === 'list') {
    const [rules, forms, campaigns, waiting] = await Promise.all([listDocs(col).catch(() => []), listDocs(`${base(sc)}/forms`).catch(() => []), listDocs(`${base(sc)}/campaigns`).catch(() => []), listDocs(`${base(sc)}/autoq`).catch(() => [])]);
    return res.status(200).json({ rules: rules.sort((a, z) => z.updatedAt - a.updatedAt), triggers: TRIGGERS,
      forms: forms.map(f => ({ id: f.id, name: f.name })), campaigns: campaigns.map(c => ({ id: c.id, name: c.name, status: c.status, audience: c.audience })),
      waiting: waiting.reduce((m, q) => ({ ...m, [q.ruleId]: (m[q.ruleId] || 0) + 1 }), {}),
      phone: actor.user?.twilio?.status === 'active' });
  }
  if (b.action === 'save') {
    const prev = b.rule?.id && ID.test(b.rule.id) ? await getDoc(`${col}/${b.rule.id}`).catch(() => null) : null;
    if (!prev && (await listDocs(col).catch(() => [])).length >= 50) return res.status(400).json({ error: 'You can have up to 50 automations.' });
    const r = cleanRule(b.rule || {}, prev || {});
    if (!r.steps.filter(s => s.type !== 'wait').length) return res.status(400).json({ error: 'Add at least one action.' });
    for (const s of r.steps) {
      if ((s.type === 'email_contact') && (!s.subject || !s.body)) return res.status(400).json({ error: 'Each email needs a subject and a message.' });
      if (s.type === 'text_contact' && !s.body) return res.status(400).json({ error: 'Each text needs a message.' });
      if (s.type === 'add_campaign' && !s.campaignId) return res.status(400).json({ error: 'Pick a campaign.' });
    }
    await putDoc(`${col}/${r.id}`, r, { keep: 2 });
    return res.status(200).json({ rule: r });
  }
  const id = String(b.id || ''); if (!ID.test(id)) return res.status(400).json({ error: 'Bad id.' });
  if (b.action === 'toggle') { const r = await getDoc(`${col}/${id}`).catch(() => null); if (!r) return res.status(404).json({ error: 'Not found.' }); r.on = !!b.on; await putDoc(`${col}/${id}`, r, { keep: 2 }); return res.status(200).json({ rule: r }); }
  if (b.action === 'delete') {
    await deleteDoc(`${col}/${id}`).catch(() => {});
    for (const q of (await listDocs(`${base(sc)}/autoq`).catch(() => [])).filter(q => q.ruleId === id)) await deleteDoc(`${base(sc)}/autoq/${q.id}`).catch(() => {});
    return res.status(200).json({ ok: true });
  }
  return res.status(400).json({ error: 'Unknown action.' });
}
