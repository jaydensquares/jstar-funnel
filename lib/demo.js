// Demo account: a separate login filled with realistic sample leads, deals, buyers and offers,
// opened from the admin page to show the app on a call. Resetting puts the sample data back.
// Sample contacts are fictional; nothing is ever emailed to them (see isDemoAddress).
import crypto from 'node:crypto';
import { getDoc, putDoc, deleteTree } from './db.js';
import { getUserById, getUserByEmail, getUserBySlug, createUser, saveUser } from './auth.js';

import { DEMO_EMAIL } from './demoaddr.js';
export { DEMO_EMAIL };
const H = 36e5, D = 24 * H;

const LEADS = [
  { id: 'demolead01', ago: 2 * H, status: 'new', source: 'Meta', f: 'Robert', l: 'Nguyen', street: '2914 Lindenwood Dr', city: 'Garland', zip: '75042', ph: '(972) 555-0110', email: 'robert.nguyen@demo-leads.net', cond: 'Needs a new roof and kitchen', tl: 'ASAP',
    brief: { label: 'HOT', score: 8, value: 285000, repairs: 46000, opening: 142000, mao: 153500, call: 'Worth an offer.' } },
  { id: 'demolead02', ago: 5 * H, status: 'new', source: 'Google Ads', f: 'Marcus', l: 'Bell', street: '6230 Ridgecrest Rd', city: 'Dallas', zip: '75231', ph: '(214) 555-0123', email: 'marcus.bell@demo-leads.net', cond: 'Inherited, been vacant 8 months', tl: 'ASAP',
    brief: { label: 'HOT', score: 9, value: 318000, repairs: 58000, opening: 154000, mao: 164500, call: 'Worth an offer.' } },
  { id: 'demolead03', ago: 26 * H, status: 'contacted', source: 'Google Ads', f: 'Linda', l: 'Garza', street: '1407 Shady Oaks Ln', city: 'Mesquite', zip: '75149', ph: '(972) 555-0111', email: 'linda.garza@demo-leads.net', cond: 'Tenant moving out, dated inside', tl: '1-3 months',
    brief: { label: 'WARM', score: 6, value: 242000, repairs: 35000, opening: 124000, mao: 134000, call: 'Worth an offer.' }, skip: true },
  { id: 'demolead04', ago: 2 * D, status: 'contacted', source: 'Direct', f: 'Teresa', l: 'Lopez', street: '812 Briarwood Dr', city: 'Grand Prairie', zip: '75051', ph: '(469) 555-0147', email: 'teresa.lopez@demo-leads.net', cond: 'Foundation issues, otherwise okay', tl: '3-6 months',
    brief: { label: 'WARM', score: 5, value: 226000, repairs: 41000, opening: 106000, mao: 117000, call: 'Worth an offer if the foundation bid comes in under $15k.' }, skip: true },
  { id: 'demolead05', ago: 3 * D, status: 'new', source: 'Meta', f: 'David', l: 'Kim', street: '3305 Wildwood Ln', city: 'Arlington', zip: '76016', ph: '(817) 555-0162', email: 'david.kim@demo-leads.net', cond: 'Pretty good shape, just want a fast sale', tl: '6+ months',
    brief: { label: 'COLD', score: 3, value: 335000, repairs: 12000, opening: 210000, mao: 222500, call: 'Probably a pass. Light repairs, so a retail listing likely nets them more.' } },
  { id: 'demolead06', ago: 9 * D, status: 'dead', source: 'Meta', f: 'Angela', l: 'Brooks', street: '1519 Pinecrest Dr', city: 'Fort Worth', zip: '76119', ph: '(817) 555-0175', email: 'angela.brooks@demo-leads.net', cond: 'Listed with an agent now', tl: 'ASAP',
    brief: { label: 'WARM', score: 5, value: 198000, repairs: 30000, opening: 98000, mao: 108600, call: 'Worth an offer.' } },
];

const BUYERS = [
  ['Mike Torres', 'Torres Capital', 'mike@torrescapital-demo.com', '(214) 555-0188', 'Dallas, Garland, Mesquite', 120000, 260000, 'flipper'],
  ['Priya Shah', 'Shah Builders', 'priya@shahbuilders-demo.com', '(972) 555-0189', 'Dallas, Richardson, Plano', 150000, 350000, 'builder'],
  ['Ray Delgado', 'Delgado Homes', 'ray@delgadohomes-demo.com', '(469) 555-0141', 'Mesquite, Garland, Rowlett', 100000, 220000, 'flipper'],
  ['Dana Whitfield', 'Whitfield Rentals', 'dana@whitfieldrentals-demo.com', '(817) 555-0142', 'Arlington, Grand Prairie, Fort Worth', 90000, 200000, 'landlord'],
  ['Chris Okafor', 'North Star Property Group', 'chris@northstarpg-demo.com', '(214) 555-0156', 'DFW', 80000, 400000, 'any'],
  ['Jenna Morales', 'Lone Oak Investments', 'jenna@loneoakinv-demo.com', '(972) 555-0173', 'Garland, Mesquite, Balch Springs', 90000, 210000, 'landlord'],
  ['Tyler Brooks', 'Brooks Renovations', 'tyler@brooksreno-demo.com', '(817) 555-0119', 'Fort Worth, Arlington', 110000, 280000, 'flipper'],
  ['Sam Patel', 'Patel Family Holdings', 'sam@patelholdings-demo.com', '(469) 555-0134', 'Dallas, Irving, Carrollton', 150000, 330000, 'landlord'],
];

const OFFERS = [
  { name: 'Ray Delgado', email: 'ray@delgadohomes-demo.com', phone: '4695550141', price: 161500, close: '10 days', pof: 'cash', note: 'Walked it Saturday. Can close in 10 days, POF ready.', status: 'new', ago: 3 * H, kind: 'offer' },
  { name: 'Dana Whitfield', email: '', phone: '8175550142', price: null, close: '', pof: '', when: 'Thursday after 2pm', note: '', status: 'new', ago: 6 * H, kind: 'showing' },
  { name: 'Mike Torres', email: 'mike@torrescapital-demo.com', phone: '2145550188', price: 158000, close: '14 days', pof: 'cash', note: '', status: 'new', ago: 20 * H, kind: 'offer' },
];

// Sample listing photos, made once with the image model and kept in the store
const PHOTOS = {
  front: 'Realistic real estate photo taken on a phone by an investor: front exterior of a dated 1960s single-story brick ranch house in a Dallas suburb, slightly overgrown lawn, faded trim paint, older garage door, mature oak tree, overcast daylight. Natural and unstaged, no people, no text.',
  kitchen: 'Realistic real estate photo taken on a phone by an investor: dated kitchen inside a 1960s ranch house, oak cabinets from the 90s, worn laminate countertops, old white appliances, vinyl floor peeling at the edges, daylight from a window. Unstaged and empty, no people, no text.',
  living: 'Realistic real estate photo taken on a phone by an investor: empty living room in a dated 1960s ranch house, worn beige carpet, wood paneling on one wall, popcorn ceiling, older ceiling fan, sliding glass door to the backyard, daylight. No furniture, no people, no text.',
  after: 'Realistic real estate photo of a freshly renovated kitchen in a 1960s ranch house after a flip: white shaker cabinets, light quartz countertops, stainless steel appliances, warm oak luxury vinyl plank floors, matte black fixtures, bright daylight. Empty, no people, no text.',
};
async function photo(name) {
  const have = await getDoc(`demo/img/${name}`).catch(() => null);
  if (have?.data) return have.data;
  const key = process.env.OPENAI_API_KEY; if (!key) return null;
  try {
    const r = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST', signal: AbortSignal.timeout(40000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-sunburst', prompt: PHOTOS[name], size: '1536x1024', quality: 'medium', output_format: 'jpeg', output_compression: 80, n: 1 }),
    });
    const j = await r.json().catch(() => ({}));
    const b64 = j?.data?.[0]?.b64_json;
    if (!b64) { console.error('demo photo', r.status, JSON.stringify(j).slice(0, 200)); return null; }
    const data = `data:image/jpeg;base64,${b64}`;
    await putDoc(`demo/img/${name}`, { data, at: Date.now() }, { keep: 1 });
    return data;
  } catch (e) { console.error('demo photo', e.message); return null; }
}

const hex = n => crypto.randomBytes(n).toString('hex');
const digits = s => String(s).replace(/\D/g, '');

function skipFor(l, now) {
  return { at: now - l.ago + H, hit: true, persons: [
    { name: `${l.f} ${l.l}`, age: 58, deceased: false, owner: true, litigator: false, mailing: `${l.street}, ${l.city}, TX ${l.zip}`,
      phones: [{ number: digits(l.ph), type: 'Mobile', carrier: 'T-Mobile', dnc: false, rank: 1 }, { number: '2145550187', type: 'Mobile', carrier: 'Verizon', dnc: false, rank: 2 }, { number: '9725550143', type: 'Landline', carrier: 'AT&T', dnc: true, rank: 3 }],
      emails: [l.email] },
  ] };
}

// Wipe the demo account's data and write the sample set, with dates relative to now
export async function seedDemo(u) {
  const now = Date.now(), T = `t/${u.id}`;
  // Old buyer page links stop working once their data is wiped
  for (const id of ['demodeal01', 'demodeal02', 'demodeal03']) {
    const pg = await getDoc(`${T}/dpage/${id}`).catch(() => null);
    if (pg?.token) { await deleteTree(`dp/${pg.token}`).catch(() => {}); await deleteTree(`dpimg/${pg.token}`).catch(() => {}); }
  }
  await deleteTree(T);

  const writes = [];
  for (const l of LEADS) {
    const at = now - l.ago;
    writes.push(putDoc(`${T}/leads/${l.id}`, {
      id: l.id, createdAt: at, updatedAt: at, status: l.status, source: l.source,
      lead: { firstName: l.f, lastName: l.l, street: l.street, city: l.city, state: 'TX', zip: l.zip, address: `${l.street}, ${l.city}, TX ${l.zip}`, phone: l.ph, email: l.email, condition: l.cond, timeline: l.tl, smsConsent: true },
      brief: { ...l.brief, confidence: 'medium', comps: [], reasons: [] },
      activity: l.status === 'contacted' ? [{ at: at + 2 * H, kind: 'call', outcome: 'talked', note: 'Motivated. Wants an offer this week.' }] : [],
      ...(l.status === 'contacted' ? { lastContactAt: at + 2 * H } : {}),
      ...(l.skip ? { skip: skipFor(l, now) } : {}),
    }));
  }
  BUYERS.forEach(([name, company, email, phone, areas, minPrice, maxPrice, type], i) => {
    const id = `demobuyer0${i + 1}`, at = now - (20 - i) * D;
    writes.push(putDoc(`${T}/buyers/${id}`, { id, createdAt: at, updatedAt: at, name, company, email, phone, areas, minPrice, maxPrice, type, notes: '', unsub: false, lastSent: i < 6 ? now - D : null }));
  });

  // Deal 1: under contract and being sold, buyer page live with offers
  const d1at = now - 4 * D;
  writes.push(putDoc(`${T}/deals/demodeal01`, {
    id: 'demodeal01', createdAt: d1at, updatedAt: now - 3 * H, status: 'contract',
    address: { street: '3618 Sandhurst Dr', city: 'Mesquite', state: 'TX', zip: '75150', county: 'Dallas' }, propertyType: 'Single family',
    seller: { name: 'Gloria Reyes' }, buyer: {}, title: { company: 'Lone Star Title' },
    numbers: { contractPrice: 142000, assignmentFee: 23000, arv: 289000, repairs: 52000, earnest: 1000, sqft: 1520, beds: 3, baths: 2 },
    terms: { contractDate: new Date(d1at).toISOString().slice(0, 10), closingDate: new Date(now + 17 * D).toISOString().slice(0, 10) },
    checklist: { contract: true, title: true }, signoff: null,
    history: [{ at: d1at, text: 'Deal created' }, { at: now - D, text: 'Sent to 6 buyers at $165,000' }, { at: now - 20 * H, text: 'Offer from Mike Torres: $158,000' }, { at: now - 6 * H, text: 'Showing request from Dana Whitfield' }, { at: now - 3 * H, text: 'Offer from Ray Delgado: $161,500' }],
    blasts: [{ at: now - D, sent: 6, price: 165000 }],
  }));
  // Deal 2: offer out to the seller
  writes.push(putDoc(`${T}/deals/demodeal02`, {
    id: 'demodeal02', createdAt: now - 2 * D, updatedAt: now - D, status: 'contract',
    address: { street: '2208 Valley Glen Dr', city: 'Arlington', state: 'TX', zip: '76013', county: 'Tarrant' }, propertyType: 'Single family',
    seller: { name: 'Frank Hollis' }, buyer: {}, title: {},
    numbers: { contractPrice: 128000, assignmentFee: 20000, arv: 251000, repairs: 44000, earnest: 1000, sqft: 1380, beds: 3, baths: 2 },
    terms: { contractDate: new Date(now - D).toISOString().slice(0, 10), closingDate: new Date(now + 24 * D).toISOString().slice(0, 10) }, checklist: { contract: true }, signoff: null, history: [{ at: now - 2 * D, text: 'Deal created' }, { at: now - D, text: 'Under contract at $128,000' }], blasts: [],
  }));
  // Deal 3: assigned and closed
  writes.push(putDoc(`${T}/deals/demodeal03`, {
    id: 'demodeal03', createdAt: now - 26 * D, updatedAt: now - 5 * D, status: 'closed',
    address: { street: '917 Cedar Bend Dr', city: 'Garland', state: 'TX', zip: '75040', county: 'Dallas' }, propertyType: 'Single family',
    seller: { name: 'Harold Jenkins' }, buyer: { name: 'Torres Capital' }, title: { company: 'Lone Star Title' },
    numbers: { contractPrice: 151000, assignmentFee: 18500, arv: 274000, repairs: 39000, earnest: 1000, sqft: 1460, beds: 3, baths: 2 },
    terms: { contractDate: new Date(now - 26 * D).toISOString().slice(0, 10), closingDate: new Date(now - 5 * D).toISOString().slice(0, 10) },
    checklist: { contract: true, title: true, assigned: true, closed: true }, signoff: null,
    history: [{ at: now - 26 * D, text: 'Deal created' }, { at: now - 20 * D, text: 'Assigned to Torres Capital' }, { at: now - 5 * D, text: 'Closed. $18,500 assignment fee' }], blasts: [{ at: now - 23 * D, sent: 8, price: 169500 }],
  }));
  await Promise.all(writes);

  // Buyer page for deal 1, with photos (one labeled as an AI after-repair concept) and offers
  const token = hex(7);
  const imgs = await Promise.all(['front', 'kitchen', 'living', 'after'].map(photo));
  const ids = [], ai = [];
  await Promise.all(imgs.map(async (data, i) => {
    if (!data) return;
    const id = hex(5); ids[i] = id; if (i === 3) ai.push(id);
    await putDoc(`dpimg/${token}/${id}`, { data, at: now }, { keep: 1 });
  }));
  await putDoc(`dp/${token}`, { scope: u.id, dealId: 'demodeal01' }, { keep: 1 });
  await putDoc(`${T}/dpage/demodeal01`, {
    token, on: true, photos: ids.filter(Boolean), ai, createdAt: d1at, price: 165000, showing: 'Lockbox. Call or text for the code.',
    headline: 'Cosmetic flip in Mesquite, 3/2 with a big backyard',
    desc: 'Roof is 2019 and HVAC was replaced in 2021. Needs paint, flooring, a kitchen refresh and light landscaping.\n\nThree flips within half a mile sold for $280k to $295k in the last 6 months.',
    beds: 3, baths: 2, sqft: 1520, yearBuilt: 1964, lot: '0.21 ac', occupancy: 'vacant', hideNumber: false,
    closeBy: new Date(now + 17 * D).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), emd: 5000, updatedAt: now,
  }, { keep: 2 });
  await putDoc(`${T}/doffers/demodeal01`, { items: OFFERS.map(o => ({ id: hex(5), at: now - o.ago, kind: o.kind, name: o.name, email: o.email, phone: o.phone, price: o.price, close: o.close, pof: o.pof, when: o.when || '', note: o.note, status: o.status })) });
  await seedOutreach(u, T, now);
  return { leads: LEADS.length, buyers: BUYERS.length, deals: 3, photos: ids.filter(Boolean).length };
}

// Calendar, forms, a campaign draft and automations, so those pages aren't empty on a call
async function seedOutreach(u, T, now) {
  const { cleanSettings, DEFAULTS, wallToUtc, localDate } = await import('./cal.js');
  const s = cleanSettings({ ...DEFAULTS, on: true, intro: 'Pick a time to walk the property. About 30 minutes, no obligation.' });
  await putDoc(`${T}/cal/settings`, s, { keep: 2 });
  const day = n => { let t = now + n * D; while ([0].includes(new Date(localDate(t, s.tz) + 'T12:00:00Z').getUTCDay())) t += D; return localDate(t, s.tz); };
  const bks = [
    { n: 1, at: '10:00', type: s.types[0], name: 'Linda Garza', phone: '(972) 555-0111', email: 'linda.garza@demo-leads.net', address: '1407 Shady Oaks Ln, Mesquite, TX 75149', notes: 'Tenant moves out the 15th', by: 'booker' },
    { n: 1, at: '14:30', type: s.types[1], name: 'Marcus Bell', phone: '(214) 555-0123', email: 'marcus.bell@demo-leads.net', address: '', notes: '', by: 'booker' },
    { n: 2, at: '11:00', type: s.types[0], name: 'Robert Nguyen', phone: '(972) 555-0110', email: 'robert.nguyen@demo-leads.net', address: '2914 Lindenwood Dr, Garland, TX 75042', notes: '', by: 'owner' },
  ];
  for (const b of bks) {
    const id = crypto.randomBytes(6).toString('hex'), start = wallToUtc(day(b.n), b.at, s.tz);
    await putDoc(`${T}/bookings/${id}`, { id, key: crypto.randomBytes(16).toString('hex'), typeId: b.type.id, typeName: b.type.name, min: b.type.min, where: b.address || b.type.where, start, end: start + b.type.min * 6e4, status: 'booked', createdAt: now - 5 * H, by: b.by, name: b.name, email: b.email, phone: b.phone, address: b.address, notes: b.notes }, { keep: 2 });
  }
  const f = (label, type, map, required = true, options = []) => ({ id: crypto.randomBytes(3).toString('hex'), label, type, map, required, options, help: '' });
  const forms = [
    { name: 'Seller lead form', purpose: 'seller', title: 'Get a cash offer for your house', intro: 'Tell us about the property. We usually reply within a few hours.', responses: 4, fields: [f('First name', 'text', 'firstName'), f('Phone', 'phone', 'phone'), f('Email', 'email', 'email', false), f('Property street address', 'text', 'street'), f('City', 'text', 'city'), f('State', 'text', 'state'), f('ZIP', 'text', 'zip'), f('When do you want to sell?', 'select', 'timeline', false, ['ASAP', '1-3 months', '3-6 months', 'Just curious'])], thanks: "Thanks! We're reviewing your property and will reach out shortly." },
    { name: 'Cash buyer sign-up', purpose: 'buyer', title: 'Get our off-market deals first', intro: 'Tell us what you buy.', responses: 9, fields: [f('Name', 'text', 'name'), f('Email', 'email', 'email'), f('Phone', 'phone', 'phone'), f('Areas you buy in', 'text', 'areas'), f('Max price', 'number', 'maxPrice', false), f('What do you buy?', 'multi', '', false, ['Flips', 'Rentals', 'New builds', 'Land'])], thanks: "You're on the list." },
  ];
  for (const x of forms) { const id = crypto.randomBytes(6).toString('hex'); await putDoc(`${T}/forms/${id}`, { id, createdAt: now - 10 * D, updatedAt: now - 2 * D, ...x, redirect: '', notify: true, on: true, lastAt: now - D }, { keep: 2 }); await putDoc(`fm/${id}`, { scope: u.id }, { keep: 1 }); }
  const cid = crypto.randomBytes(6).toString('hex');
  await putDoc(`${T}/campaigns/${cid}`, { id: cid, createdAt: now - 3 * D, updatedAt: now - 3 * D, name: 'Seller nurture', audience: 'leads', filter: { status: ['new', 'contacted'], label: [] }, status: 'draft', stats: { enrolled: 0, sent: 0, unsub: 0, done: 0 }, startedAt: null,
    steps: [{ day: 0, subject: 'Still thinking about selling {address}?', body: "Hi {first_name},\n\nThis is {my_name} with {company}. You reached out about selling {address}. If you'd like a cash offer with no repairs and a closing date you pick, just reply here or call me at {my_phone}.\n\n{my_name}" },
      { day: 4, subject: 'A quick question about {address}', body: "Hi {first_name},\n\nWhat would make selling easier for you right now: a fast close, more time to move, or not dealing with repairs?\n\n{my_name}" },
      { day: 10, subject: 'How our cash offers work', body: "Hi {first_name},\n\nWe look at the house, give you a written cash offer, and you pick the closing date. No repairs, no commissions.\n\n{my_name}" }] }, { keep: 2 });
  const rules = [
    { name: 'Email new leads right away', trigger: { type: 'lead_created', filter: {} }, steps: [{ type: 'email_contact', subject: 'Got your info about {address}', body: "Hi {first_name},\n\nThis is {my_name} with {company}. I got your info about {address} and I'm looking at it now. When's a good time for a quick call? You can reach me at {my_phone}.\n\n{my_name}" }], runs: 14 },
    { name: 'Hot lead alert', trigger: { type: 'lead_created', filter: { label: 'HOT' } }, steps: [{ type: 'notify_me', subject: 'HOT lead: {name}', body: '{address}. Call them now.' }], runs: 5 },
    { name: 'Offer alert', trigger: { type: 'offer_received', filter: {} }, steps: [{ type: 'notify_me', subject: 'New offer: {offer_price} from {name}', body: 'On {address}.' }], runs: 2 },
  ];
  for (const r of rules) { const id = crypto.randomBytes(6).toString('hex'); await putDoc(`${T}/autos/${id}`, { id, createdAt: now - 7 * D, updatedAt: now - 7 * D, name: r.name, on: true, trigger: r.trigger, steps: r.steps, stats: { runs: r.runs, lastAt: now - 3 * H } }, { keep: 2 }); }
}

// The demo login: created the first time, kept on the Team plan, and never counted as a customer
export async function demoUser(notify) {
  let u = null; const ix = await getDoc('idx/demo').catch(() => null);
  if (ix?.uid) u = await getUserById(ix.uid);
  if (!u) u = await getUserByEmail(DEMO_EMAIL);
  let fresh = false;
  if (!u) {
    let slug = 'lone-star-home-buyers'; for (let i = 2; await getUserBySlug(slug); i++) slug = `lone-star-home-buyers-${i}`;
    u = await createUser({ name: 'Jayden Squares', email: DEMO_EMAIL, password: hex(24), company: 'Lone Star Home Buyers', slug, phone: '(214) 555-0100', role: 'both' });
    fresh = true;
  }
  u = await saveUser({ ...u, demo: true, disabled: false, operator: false,
    plan: { ...(u.plan || {}), tier: 'team', comp: true, trialEnd: null },
    settings: { ...(u.settings || {}), role: 'both', notifyEmail: notify || u.settings?.notifyEmail || DEMO_EMAIL, address: u.settings?.address || '1234 Elm St, Suite 200, Dallas, TX 75201' } });
  await putDoc('idx/demo', { uid: u.id, at: Date.now() });
  return { u, fresh };
}
