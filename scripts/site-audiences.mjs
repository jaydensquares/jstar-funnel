// "Who it's for" pages: one sign-up page per kind of real estate professional. Built into /for/<slug>.html.
// Same plans and pricing for everyone; the role picks the app's home screen, labels and tools.

export const AUDIENCES = {
  wholesalers: {
    role: 'wholesaler', name: 'Wholesalers', short: 'Find, lock up and assign deals',
    title: 'Software for Real Estate Wholesalers', desc: 'Seller funnel, owner lists, skip tracing, comps and max offers, contracts with e-signatures and buyer blasts in one login. Built for real estate wholesalers.',
    h1: 'Run your whole wholesaling business <em>from one login.</em>',
    lead: 'Get seller leads, know your max offer in about 10 seconds, lock it up with an e-signed contract and send it to every buyer it fits. No more paying for five tools that don\'t talk to each other.',
    visual: { type: 'browser', src: '/media/site/lead.jpg', alt: 'A seller lead in JStar Pro with an offer range, ARV and repairs' },
    points: [
      ['Leads that come in scored', 'Your own seller funnel. Every lead gets comps, ARV, repairs, mortgage and a max offer before you call.', 'seller-funnel'],
      ['Lists and skip tracing', 'Pull absentee, high-equity and inherited owners by ZIP, stack them, and skip trace the ones you want.', 'owner-lists'],
      ['Offers in bulk', 'Send cash offers to hundreds of listing agents at once from your own email address.', 'agent-offers'],
      ['Contracts, signed same day', 'Purchase, assignment and JV agreements filled in from the deal. Sellers sign on their phone.', 'e-signatures'],
      ['Sell to your buyers', 'Buyer deal page with AI after-repair photos, blasts by email and text, every offer in one place.', 'dispo-desk'],
      ['Follow-up that runs itself', 'Email campaigns, automations and JStar AI writing your offers and follow-ups.', 'automations'],
    ],
    how: [['Sign up as a wholesaler', 'Add your business name and phone.'], ['Share your funnel', 'Leads land scored with comps and a max offer.'], ['Lock it up and sell it', 'Contracts, e-signatures and buyer blasts.']],
  },
  acquisitions: {
    role: 'acq', name: 'Acquisition agents', short: 'Talk to sellers and get contracts signed',
    title: 'Software for Wholesale Acquisition Agents', desc: 'Every seller lead scored with comps and a max offer, skip tracing, offer scripts from JStar AI, and contracts the seller e-signs on their phone. Built for acquisition agents.',
    h1: 'Know your number before you dial, <em>and get it signed on the call.</em>',
    lead: 'Every lead shows what the house is worth, what it needs, what the seller owes and where to open. JStar AI writes the offer text, and when they say yes, the contract goes to their phone to sign.',
    visual: { type: 'shot', src: '/media/site/c-sign.jpg', alt: 'A seller signing a purchase agreement on a phone' },
    points: [
      ['Max offer in 10 seconds', 'Comps, ARV, repairs and an offer range on any address, from your phone.', 'deal-analyzer'],
      ['Mortgage and equity', 'See the loan balance, equity and foreclosure filings before you make the offer.', 'deal-analyzer'],
      ['Skip tracing built in', 'Owner cell phones, emails and Do Not Call flags. No match, no charge.', 'skip-tracing'],
      ['Offers written for you', 'JStar AI writes the offer and the follow-up, in your words, by text or email.', 'jstar-ai'],
      ['Contracts signed on the call', 'Filled in from the deal and sent for e-signature in a couple of taps.', 'e-signatures'],
      ['Book the walkthrough', 'Sellers pick a time on your booking page, right after they fill out the funnel.', 'booking-calendar'],
    ],
    how: [['Sign up as an acquisition agent', 'Your home screen is your leads.'], ['Run every lead', 'Comps, mortgage and a max offer in seconds.'], ['Get it signed', 'Send the contract to their phone.']],
  },
  dispo: {
    role: 'dispo', name: 'Disposition agents', short: 'Sell other people\'s deals',
    title: 'Software for Disposition Agents', desc: 'Buyer deal pages with AI after-repair renders, deal blasts by email and text, every offer and showing request in one place, and comps on any address. Built for dispo agents.',
    h1: 'Move more deals <em>without the spreadsheet.</em>',
    lead: 'Add the deal, build a buyer page with photos and AI after-repair renders, blast every buyer it fits and line up the offers side by side. Run comps on any address to check a wholesaler\'s numbers before you take it.',
    visual: { type: 'shot', src: '/media/site/c-dispo.jpg', alt: 'The Dispo desk with a deal under offer and the offers lined up' },
    points: [
      ['Dispo desk', 'Every deal you\'re selling, with price, ARV, buyer profit and status.', 'dispo-desk'],
      ['Buyer deal pages', 'Photos, numbers and potential profit at one link. Buyers make offers or ask for showings.', 'dispo-desk'],
      ['AI after-repair photos', 'Turn any photo into a concept of the finished rehab, labeled for buyers.', 'photo-to-arv'],
      ['Blast by email or text', 'Every buyer the deal fits, in one tap.', 'cash-buyers'],
      ['Your buyers list', 'Buy boxes, areas and price ranges. Buyer sign-up forms add new ones for you.', 'cash-buyers'],
      ['Check the numbers', 'Comps and ARV on any address in about 10 seconds.', 'deal-analyzer'],
    ],
    how: [['Sign up as a dispo agent', 'Your home screen is the Dispo desk.'], ['Add a deal', 'Address and price. Comps fill in the rest.'], ['Blast and take offers', 'Pick the best one.']],
  },
  realtors: {
    role: 'realtor', name: 'Realtors', short: 'Listings, clients and transactions',
    title: 'All-in-One Software for Realtors', desc: 'A home value page for seller leads, owner lists for listing prospecting, CMAs in seconds, a transaction checklist, e-signatures for TREC forms, email campaigns, automations and a booking calendar.',
    h1: 'Win more listings <em>and close them cleaner.</em>',
    lead: 'A home value page that brings in seller leads, owner lists to prospect for listings, a CMA on any address in seconds, and a transaction checklist from contract to close. Upload your TREC forms and get them e-signed on any phone.',
    visual: { type: 'browser', src: '/media/site/realtor.jpg', alt: 'Transactions board for a realtor, from prospect to closed' },
    points: [
      ['Home value page', 'Your own "What\'s my home worth?" page. Every homeowner lands as a lead with an estimated value.', 'seller-funnel'],
      ['Listing prospecting', 'Pull absentee, high-equity, long-time and inherited owners by ZIP, and skip trace them.', 'owner-lists'],
      ['CMA in seconds', 'Sold comps, estimated value, mortgage and equity on any address.', 'deal-analyzer'],
      ['Transaction checklist', 'Option period, appraisal, financing, title, HOA and closing, on every transaction.', 'deal-pipeline'],
      ['E-sign any PDF', 'Upload TREC and TXR forms, listing agreements or addenda and send them for signature.', 'e-signatures'],
      ['Stay in touch', 'Email campaigns, automations, a booking calendar and forms for open houses.', 'email-campaigns'],
    ],
    how: [['Sign up as a realtor', 'The app uses your words: transactions and clients.'], ['Share your home value page', 'Homeowners land as leads with a value.'], ['Work every transaction', 'Checklist, documents and e-signatures.']],
    note: 'No MLS connection yet. Pricing comes from public sales records, so use your MLS for final pricing.',
  },
};
export const AUD_ORDER = ['wholesalers', 'acquisitions', 'dispo', 'realtors'];
