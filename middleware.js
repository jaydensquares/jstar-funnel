// Custom domains: when a request comes in on a customer's own domain, show their funnel.
// jstaracquire.com, *.vercel.app and localhost are left alone.
// Amped Recruiting (the recruiting app, formerly Scoutbound) runs on its own domains from the /sb folder.
import { rewrite } from '@vercel/functions';

export const config = { matcher: ['/', '/privacy', '/terms', '/privacy.html', '/terms.html', '/login', '/signup', '/app', '/admin', '/reset', '/pricing', '/bot', '/p/:path*', '/index.html', '/login.html', '/signup.html', '/app.html', '/admin.html'] };

const OWN = /(^|\.)jstaracquire\.com$|\.vercel\.app$|^localhost$|^127\.0\.0\.1$/i;
const PLATFORM = /(^|\.)getjstarpro\.com$/i; // JStar Pro's own domain
const SB = /(^|\.)(ampedrecruiting\.com|getscoutbound\.com|scoutbound\.vercel\.app)$|^scoutbound\.getjstarpro\.com$|^sb\.localhost$/i;
const SB_PAGES = { '': 'index', index: 'index', login: 'login', signup: 'signup', app: 'app', admin: 'admin', reset: 'reset', privacy: 'privacy', terms: 'terms', pricing: 'index', bot: 'bot' };

export default function middleware(request) {
  const url = new URL(request.url);
  const host = (request.headers.get('host') || url.hostname).toLowerCase().replace(/:\d+$/, '');
  if (SB.test(host)) {
    if (/^\/(api|sb|_vercel)\//.test(url.pathname)) return;
    if (url.pathname.startsWith('/p/')) return rewrite(new URL('/sb/profile', request.url));
    const page = SB_PAGES[url.pathname.replace(/^\/|\.html$/g, '')];
    return rewrite(new URL(`/sb/${page || 'index'}`, request.url));
  }
  if (PLATFORM.test(host)) {
    if (url.pathname === '/') return rewrite(new URL('/software', request.url));
    const legal = url.pathname.replace(/^\/|\.html$/g, '');
    if (legal === 'terms' || legal === 'privacy') return rewrite(new URL(`/legal/${legal}`, request.url));
    return;
  }
  if (OWN.test(host)) return; // normal site
  if (!['/', '/privacy', '/terms', '/privacy.html', '/terms.html'].includes(url.pathname)) return;
  const page = url.pathname.replace(/^\//, '').replace(/\.html$/, '');
  const dest = new URL(`/api/funnel?host=${encodeURIComponent(host)}${page ? `&page=${page}` : ''}`, request.url);
  return rewrite(dest);
}
