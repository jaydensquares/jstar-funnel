// Sample contacts in the demo account use these made-up addresses. Nothing is ever sent to them.
export const DEMO_EMAIL = 'demo@getjstarpro.com';
export const isDemoAddress = e => { const s = String(e || '').trim().toLowerCase(); return s === DEMO_EMAIL || /@[a-z0-9-]+-demo\.com$|@demo-leads\.net$/.test(s); };
