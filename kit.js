// JStar Pro dashboard kit: shell upgrades (brand mark, top bar, command palette, usage meter)
// and visual components (score rings, sparklines, offer ladder with a live offer slider, equity, comps chart,
// loading steps, count-ups, toasts, confetti). Exposed as window.JK for the pages.
(() => {
  const K = window.JK = {};
  const esc = K.esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const $$ = K.money = n => (n || n === 0) && isFinite(n) ? (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString() : '—';
  K.k = n => (n || n === 0) ? (n < 0 ? '-$' : '$') + (Math.abs(n) >= 1e6 ? (Math.abs(n) / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M' : Math.abs(n) >= 1000 ? Math.round(Math.abs(n) / 1000) + 'k' : Math.abs(Math.round(n))) : '—';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const I = K.icon = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    msg: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5.5A8 8 0 1 1 21 12z"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5.5 5h13L21 13v6H3v-6z"/>',
    fire: '<path d="M12 22c4 0 7-3 7-7 0-3-2-5-3-7-1 2-2 3-4 3 0-3-1-6-4-9 0 4-3 6-3 11 0 5 3 9 7 9z"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    pie: '<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
    deal: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.5 7V4.5h7V7"/><path d="M3 12.5h18"/>',
    money: '<path d="M12 2v20"/><path d="M17 6.5c-1-1.5-3-2.5-5-2.5-3 0-5 1.5-5 4s2.5 3.2 5 4 5 1.5 5 4-2 4-5 4c-2.5 0-4.5-1-5.5-2.5"/>',
    check: '<path d="M4 12l5 5L20 6"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    funnel: '<path d="M3 5h18l-7 8v6l-4-2v-4z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
    rows: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
    star: '<path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z"/>',
  };
  const svg = K.svg = (n, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${I[n] || ''}</svg>`;

  // ── Small visuals ──
  const PAL = ['#5e5e5e', '#606060', '#2f6b55', '#8a5a44', '#7c6a2e', '#111111', '#6b5478']; // muted, solid
  const hash = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  K.initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
  K.avatar = (name, cls = '') => { const a = PAL[hash(name) % PAL.length]; return `<span class="av ${cls}" style="background:${a}">${esc(K.initials(name))}</span>`; };
  const LCOL = { HOT: '#f04438', WARM: '#f79009', COLD: '#a5a5a5' };
  K.labelColor = l => LCOL[l] || '#a5a5a5';

  // Progress ring; frac 0..1. The arc animates in when K.animate(root) runs.
  K.ring = (frac, { size = 40, stroke = 4, color = '#111111', track = 'var(--line2)', text = '', cls = '', grad } = {}) => {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(1, frac || 0)));
    const gid = grad ? 'g' + Math.random().toString(36).slice(2, 8) : '';
    return `<span class="ring ${cls}" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}">${grad ? `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${grad[0]}"/><stop offset="1" stop-color="${grad[1]}"/></linearGradient></defs>` : ''}
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${grad ? `url(#${gid})` : color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${reduce ? off : c}" data-off="${off}"/></svg><b>${text}</b></span>`;
  };
  K.scoreRing = (score, label, size = 40) => score == null ? '<span class="note">n/a</span>'
    : K.ring(Math.min(1, score / 12), { size, stroke: size > 60 ? 8 : 4, color: K.labelColor(label), text: score, cls: size > 60 ? 'lg' : '' });

  K.spark = (vals, { w = 96, h = 30, color = '#111111' } = {}) => {
    if (!vals?.length) return '';
    const mx = Math.max(1, ...vals), st = w / Math.max(1, vals.length - 1);
    const pts = vals.map((v, i) => [i * st, h - 3 - (v / mx) * (h - 6)]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const id = 's' + Math.random().toString(36).slice(2, 8);
    return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L${w} ${h} L0 ${h}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  };

  K.donut = (parts, { size = 120, stroke = 16, center = '' } = {}) => {
    const tot = parts.reduce((s, p) => s + p.v, 0) || 1, r = (size - stroke) / 2, c = 2 * Math.PI * r; let acc = 0;
    return `<span class="ring" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--line2)" stroke-width="${stroke}"/>` +
      parts.map(p => { const len = c * p.v / tot, s = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${p.c}" stroke-width="${stroke}" stroke-dasharray="${Math.max(0, len - 2)} ${c}" stroke-dashoffset="${-acc}"/>`; acc += len; return s; }).join('') +
      `</svg><b>${center}</b></span>`;
  };

  // Count numbers up from 0: <b data-count="123" data-fmt="money|int">
  K.animate = (root = document) => {
    requestAnimationFrame(() => setTimeout(() => root.querySelectorAll('circle[data-off]').forEach(c => { c.style.strokeDashoffset = c.dataset.off; }), 30));
    root.querySelectorAll('[data-count]').forEach(el => {
      const to = +el.dataset.count, fmt = el.dataset.fmt === 'money' ? $$ : el.dataset.fmt === 'k' ? K.k : n => Math.round(n).toLocaleString();
      if (reduce || !isFinite(to)) { el.textContent = fmt(to); return; }
      const t0 = performance.now(), dur = 900;
      const step = t => { const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  };

  K.toast = msg => {
    let box = document.querySelector('.toasts'); if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<i></i>${esc(msg)}`; box.appendChild(t);
    setTimeout(() => { t.style.transition = 'opacity .3s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateY(8px)'; setTimeout(() => t.remove(), 320); }, 2600);
  };

  K.confetti = () => {
    if (reduce) return;
    const cv = document.createElement('canvas'), dpr = devicePixelRatio || 1; cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4000';
    document.body.appendChild(cv); const W = cv.width = innerWidth * dpr, H = cv.height = innerHeight * dpr, x = cv.getContext('2d');
    const C = ['#111111', '#ffc93c', '#12b76a', '#f04438', '#7a5af8', '#36bffa'];
    const ps = Array.from({ length: 160 }, () => ({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .35, vx: (Math.random() - .5) * 26 * dpr, vy: (-Math.random() * 22 - 8) * dpr, r: (4 + Math.random() * 5) * dpr, c: C[Math.random() * C.length | 0], a: Math.random() * 6, va: (Math.random() - .5) * .4 }));
    let f = 0; const tick = () => { x.clearRect(0, 0, W, H); ps.forEach(p => { p.vy += .9 * dpr; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.a += p.va; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); x.restore(); }); if (++f < 140) requestAnimationFrame(tick); else cv.remove(); };
    tick();
  };

  // Step-by-step loading card. Steps advance on a timer and hold on the last one until done().
  K.steps = (host, title, sub, list, every = 1500) => {
    host.innerHTML = `<div class="steps" role="status"><h3>${esc(title)}</h3><p>${esc(sub)}</p><ol>${list.map(s => `<li><i></i>${esc(s)}</li>`).join('')}</ol><div class="bar"><i></i></div></div>`;
    host.hidden = false;
    const lis = [...host.querySelectorAll('li')], bar = host.querySelector('.bar i'); let i = 0;
    const set = n => { lis.forEach((li, k) => { li.className = k < n ? 'done' : k === n ? 'on' : ''; }); bar.style.width = Math.min(95, (n + .5) / lis.length * 100) + '%'; };
    set(0); const t = setInterval(() => { if (i < lis.length - 1) set(++i); }, every);
    return { done() { clearInterval(t); set(lis.length); bar.style.width = '100%'; }, stop() { clearInterval(t); host.innerHTML = ''; host.hidden = true; } };
  };

  // Hover tooltips for any element with data-tip (HTML allowed, already escaped by caller)
  let tip;
  document.addEventListener('mouseover', e => { const el = e.target.closest?.('[data-tip]'); if (!el) return; tip ||= Object.assign(document.createElement('div'), { className: 'tip' }); tip.innerHTML = el.dataset.tip; document.body.appendChild(tip); });
  document.addEventListener('mousemove', e => { if (!tip?.isConnected) return; if (!e.target.closest?.('[data-tip]')) { tip.remove(); return; } tip.style.left = Math.min(innerWidth - 250, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });

  // ── Deal snapshot: hero, offer ladder + live slider, equity, comps ──
  K.snapshot = (b, { title = 'Your offer', sub = '' } = {}) => {
    if (!b || (!b.mao && !b.value)) return '';
    const m = b.mortgage || null, out = [];
    const reasons = (b.reasons || []).map(r => `<span class="${/over MAO|above your max|Payoff/i.test(r) ? 'bad' : /Pre-foreclosure|auction|High equity|Free & clear|ASAP|≤ MAO/i.test(r) ? 'good' : ''}">${esc(r)}</span>`).join('');
    out.push(`<section class="snapcard hero"><div class="hgrid">
      <div style="position:relative">${K.ring(Math.min(1, (b.score || 0) / 12), { size: 112, stroke: 10, track: 'rgba(255,255,255,.12)', grad: b.label === 'HOT' ? ['#ffb020', '#ff4d2e'] : b.label === 'WARM' ? ['#ffe08a', '#f79009'] : ['#d6d6d6', '#a1a1a1'], text: b.score ?? '–', cls: 'lg' })}<small style="position:absolute;left:0;right:0;bottom:22px;text-align:center;font-size:11px;font-weight:700;letter-spacing:.08em;color:#dcdcdc">${esc(b.label || '')}</small></div>
      <div><div class="lbl">${esc(title)}</div>
        <div class="big">${b.mao ? `<span data-count="${b.opening || b.mao}" data-fmt="money">$0</span> <small>to</small> <span data-count="${b.mao}" data-fmt="money">$0</span>` : '<small>No offer: thin comps or missing square feet</small>'}</div>
        <div class="nums">${[['ARV', b.value], ['Repairs', b.repairs], ['Asking', b.asking], ['Owed', m && !m.freeClear ? m.balance : null]].filter(x => x[1] != null).map(([k, v]) => `<div><b data-count="${v}" data-fmt="money">$0</b><span>${k}</span></div>`).join('')}</div>
        ${sub ? `<div style="margin-top:10px;font-size:13.5px;color:#dcdcdc">${esc(sub)}</div>` : ''}
      </div></div>${reasons ? `<div class="reasons">${reasons}</div>` : ''}</section>`);

    if (b.mao && b.value) {
      const fee = b.fee || 10000, buyer = b.buyerPrice || b.mao + fee, owed = m && !m.freeClear ? m.balance : null;
      const marks = [['Owed', owed, '#f04438', 'Estimated mortgage payoff'], ['Asking', b.asking, '#f79009', 'What the seller asked for'], ['Opening', b.opening, '#32d583', 'Where to start the conversation'], ['Max offer', b.mao, '#0e9f6e', 'Highest you should sign at'], ['Buyer price', buyer, '#111111', 'What a cash buyer pays you'], ['ARV', b.value, '#767676', 'Value after repairs']].filter(x => x[1]);
      const lo = Math.min(...marks.map(x => x[1])) * .85, hi = Math.max(...marks.map(x => x[1])) * 1.03, pos = v => ((v - lo) / (hi - lo) * 100).toFixed(2) + '%';
      const smin = Math.round((b.opening || b.mao) * .85 / 500) * 500, smax = Math.round(Math.max(buyer, b.mao * 1.05) / 500) * 500;
      out.push(`<section class="snapcard" data-ladder='${esc(JSON.stringify({ buyer, owed, asking: b.asking || null, value: b.value, mao: b.mao, fee }))}'>
        <h2>${svg('trend', 'hic')} Offer ladder <span class="tag">Drag to test an offer</span></h2>
        <div class="ladder"><div class="track">
          <span class="zone buy" style="left:${pos(b.opening || b.mao)};width:calc(${pos(b.mao)} - ${pos(b.opening || b.mao)})" data-tip="<b>Your buy zone</b><br>Opening to max offer"></span>
          <span class="zone fee" style="left:${pos(b.mao)};width:calc(${pos(buyer)} - ${pos(b.mao)})" data-tip="<b>Your spread</b><br>What a cash buyer pays above your contract"></span>
          ${marks.map(([l, v, c, t]) => `<span class="tk" style="left:${pos(v)};background:${c}" data-tip="<b>${l} ${$$(v)}</b><br>${t}"></span>`).join('')}
        </div><div class="lgd">${marks.map(([l, v, c]) => `<span><i style="background:${c}"></i>${l} <b>${K.k(v)}</b></span>`).join('')}</div></div>
        <div class="slider"><div class="lbl"><span>If you sign at</span><b class="so">$0</b></div>
          <input type="range" min="${smin}" max="${smax}" step="500" value="${b.opening || b.mao}" aria-label="Test an offer">
          <div class="out"><div class="o1"><b>$0</b><span>Your assignment fee</span></div><div class="o2"><b>$0</b><span>${owed ? 'Seller keeps after payoff' : 'Seller gets'}</span></div><div class="o3"><b>$0</b><span>${b.asking ? 'Versus their asking' : 'Percent of ARV'}</span></div></div>
        </div></section>`);
    }

    const side = [];
    if (m) {
      const val = b.value || 0, owed = m.freeClear ? 0 : (m.balance || 0), eq = Math.max(0, val - owed);
      const flags = [m.preForeclosure && '<span class="flag red">Pre-foreclosure</span>', m.auction && '<span class="flag red">Auction scheduled</span>', m.freeClear && '<span class="flag green">Free &amp; clear</span>', m.underwater && '<span class="flag red">Payoff above your max</span>', !m.freeClear && m.equityPct >= 40 && '<span class="flag green">High equity</span>'].filter(Boolean).join(' ');
      side.push(`<section class="snapcard"><h2>${svg('pie', 'hic')} Mortgage &amp; equity <span class="tag">public records, estimated</span></h2>
        <div class="eqrow">${K.donut([{ v: owed, c: '#f04438' }, { v: eq, c: '#12b76a' }], { size: 110, stroke: 14, center: m.equityPct != null ? m.equityPct + '%' : (m.freeClear ? '100%' : '–') })}
          <div class="kv"><div><span>Owed (est.)</span><b>${m.freeClear ? '$0' : $$(m.balance)}</b></div><div><span>Equity</span><b>${$$(m.equity ?? eq)}</b></div><div><span>Open loans</span><b>${m.loans ?? 0}</b></div></div></div>
        ${flags ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:14px">${flags}</div>` : ''}</section>`);
    }
    if (b.comps?.length && b.sqft) side.push(`<section class="snapcard"><h2>${svg('pin', 'hic')} Comps <span class="tag">${b.comps.length} nearby · hover a dot</span></h2>${K.compsChart(b)}</section>`);
    if (side.length) out.push(`<div style="display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">${side.join('')}</div>`);
    if (b.comps?.length) out.push(K.compsBoard(b));
    return `<div class="snap rise">${out.join('')}</div>`;
  };

  // Comps map + list with Zillow and Street View links
  const zLink = a => `https://www.zillow.com/homes/${encodeURIComponent(String(a).replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-'))}_rb/`;
  const svLink = c => c.lat != null ? `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${c.lat},${c.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.fa || c.a)}`;
  K.compsBoard = b => {
    const cs = b.comps, pts = cs.filter(c => c.lat != null && c.lng != null);
    const mapData = pts.length ? esc(JSON.stringify({ s: b.loc, addr: b.addr, value: b.value, c: pts.map(c => ({ lat: c.lat, lng: c.lng, a: c.a, price: c.price, sqft: c.sqft, ppsf: c.ppsf || (c.price && c.sqft ? Math.round(c.price / c.sqft) : null), sold: c.sold, bd: c.bd, ba: c.ba, mi: c.mi, z: zLink(c.fa || c.a), sv: svLink(c) })) })) : '';
    const rows = cs.map((c, i) => `<tr><td><span class="cdot${c.sold ? '' : ' act'}">${i + 1}</span></td><td><b>${esc(c.a)}</b><small>${[c.bd != null ? c.bd + ' bd' : '', c.ba != null ? c.ba + ' ba' : '', c.sqft ? c.sqft.toLocaleString() + ' sf' : '', c.yr ? 'built ' + c.yr : ''].filter(Boolean).join(' · ')}</small></td>
      <td class="num"><b>${$$(c.price)}</b><small>${c.ppsf || (c.price && c.sqft) ? '$' + (c.ppsf || Math.round(c.price / c.sqft)) + '/sf' : ''}</small></td><td class="num"><span class="cst${c.sold ? '' : ' act'}">${c.sold ? 'Sold' : 'Listed'}</span><small>${[c.mi != null ? c.mi + ' mi' : '', c.dt ? new Date(c.dt + 'T12:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' · ')}</small></td>
      <td class="lnk"><a href="${zLink(c.fa || c.a)}" target="_blank" rel="noopener">Zillow</a><a href="${svLink(c)}" target="_blank" rel="noopener">Street View</a></td></tr>`).join('');
    return `<section class="snapcard compsb"><h2>${svg('pin', 'hic')} Comps map <span class="tag">${cs.length} comps · tap a pin or a row</span></h2>
      ${mapData ? `<div class="cmap" data-cmap="${mapData}"></div><div class="cleg"><span><i style="background:#ffc93c"></i>This house</span><span><i style="background:#12b76a"></i>Sold</span><span><i style="background:#f79009"></i>Listed</span></div>` : ''}
      <div class="ctw"><table class="ctab"><tbody>${rows}</tbody></table></div></section>`;
  };
  let leafletP = null;
  const leaflet = () => leafletP ||= new Promise((ok, no) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/vendor/leaflet/leaflet.css'; document.head.appendChild(l);
    const sc = document.createElement('script'); sc.src = '/vendor/leaflet/leaflet.js'; sc.onload = () => ok(window.L); sc.onerror = no; document.head.appendChild(sc);
  });
  // Street map tiles: OpenStreetMap (no key needed). Dark mode inverts the tiles so the map matches the theme.
  K.tiles = (L, map) => {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    if (dark) map.getContainer().classList.add('jk-darkmap');
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
  };
  K.mountCompsMap = async el => {
    if (!el || el._m) return; const d = JSON.parse(el.dataset.cmap); el._m = 1;
    const L = await leaflet().catch(() => null); if (!L) { el.remove(); return; }
    const map = L.map(el, { scrollWheelZoom: false, attributionControl: true, zoomControl: true });
    K.tiles(L, map);
    const pin = (col, label, big) => L.divIcon({ className: '', html: `<div class="cpin${big ? ' big' : ''}" style="--c:${col}">${label}</div>`, iconSize: big ? [34, 34] : [26, 26], iconAnchor: big ? [17, 17] : [13, 13] });
    const all = [];
    d.c.forEach((c, i) => { all.push([c.lat, c.lng]);
      L.marker([c.lat, c.lng], { icon: pin(c.sold ? '#12b76a' : '#f79009', i + 1) }).addTo(map).bindPopup(`<div class="cpop"><b>${esc(c.a)}</b><div class="pp">${$$(c.price)}${c.ppsf ? ` <span>$${c.ppsf}/sf</span>` : ''}</div><div class="ps">${[c.bd != null ? c.bd + ' bd' : '', c.ba != null ? c.ba + ' ba' : '', c.sqft ? c.sqft.toLocaleString() + ' sf' : '', c.mi != null ? c.mi + ' mi away' : ''].filter(Boolean).join(' · ')} · ${c.sold ? 'Sold' : 'Listed'}</div><div class="pl"><a href="${c.z}" target="_blank" rel="noopener">Zillow &rarr;</a><a href="${c.sv}" target="_blank" rel="noopener">Street View &rarr;</a></div></div>`); });
    if (d.s) { all.push([d.s.lat, d.s.lng]); L.marker([d.s.lat, d.s.lng], { icon: pin('#ffc93c', '&#9733;', true), zIndexOffset: 1000 }).addTo(map).bindPopup(`<div class="cpop"><b>This house</b><div class="ps">${esc(d.addr || '')}</div>${d.value ? `<div class="pp">ARV ${$$(d.value)}</div>` : ''}</div>`); }
    map.fitBounds(all, { padding: [30, 30], maxZoom: 16 });
    const rows = el.parentNode.querySelectorAll('.ctab tr'); const ms = []; map.eachLayer(l => { if (l instanceof L.Marker) ms.push(l); });
    rows.forEach((r, i) => r.addEventListener('click', e => { if (e.target.closest('a')) return; const m = ms[i]; if (m) { map.setView(m.getLatLng(), Math.max(map.getZoom(), 16), { animate: true }); m.openPopup(); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }));
  };

  K.compsChart = b => {
    const W = 400, H = 240, P = { l: 46, r: 10, t: 14, b: 30 };
    const cs = b.comps.filter(c => c.price && c.sqft); if (!cs.length) return '';
    const xs = [...cs.map(c => c.sqft), b.sqft], ys = [...cs.map(c => c.price), b.value || 0].filter(Boolean);
    const x0 = Math.min(...xs) * .92, x1 = Math.max(...xs) * 1.06, y0 = Math.min(...ys) * .9, y1 = Math.max(...ys) * 1.06;
    const X = v => P.l + (v - x0) / (x1 - x0) * (W - P.l - P.r), Y = v => H - P.b - (v - y0) / (y1 - y0) * (H - P.t - P.b);
    const ticks = n => Array.from({ length: n }, (_, i) => y0 + (y1 - y0) * i / (n - 1));
    return `<svg class="chart" viewBox="0 0 ${W} ${H}">
      ${ticks(4).map(v => `<line class="ax" x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke-dasharray="3 4"/><text x="${P.l - 8}" y="${Y(v) + 4}" text-anchor="end">${K.k(v)}</text>`).join('')}
      <text x="${W - P.r}" y="${H - 6}" text-anchor="end">square feet →</text>
      ${b.value ? `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(b.value)}" y2="${Y(b.value)}" stroke="#111111" stroke-width="1.5" stroke-dasharray="6 5"/><text x="${W - P.r}" y="${Y(b.value) - 6}" text-anchor="end" style="fill:#111111;font-weight:700">ARV ${K.k(b.value)}</text>` : ''}
      <line x1="${X(b.sqft)}" x2="${X(b.sqft)}" y1="${P.t}" y2="${H - P.b}" stroke="#7a5af8" stroke-width="1.5" stroke-dasharray="4 4"/><text x="${X(b.sqft) + (X(b.sqft) > W * .6 ? -5 : 5)}" y="${P.t + 10}" text-anchor="${X(b.sqft) > W * .6 ? 'end' : 'start'}" style="fill:#7a5af8;font-weight:700">This house ${b.sqft.toLocaleString()} sf</text>
      ${cs.map(c => `<circle class="pt" cx="${X(c.sqft)}" cy="${Y(c.price)}" r="6" fill="${c.sold ? '#12b76a' : '#f79009'}" fill-opacity=".85" stroke="#fff" stroke-width="2" data-tip="<b>${esc(c.a)}</b><br>${$$(c.price)} · ${c.sqft.toLocaleString()} sf · $${c.ppsf || Math.round(c.price / c.sqft)}/sf<br>${c.mi != null ? c.mi + ' mi · ' : ''}${c.sold ? 'Sold' : 'Listed'}"/>`).join('')}
      <circle cx="${P.l + 4}" cy="${H - 10}" r="4" fill="#12b76a"/><text x="${P.l + 12}" y="${H - 6}">Sold</text><circle cx="${P.l + 52}" cy="${H - 10}" r="4" fill="#f79009"/><text x="${P.l + 60}" y="${H - 6}">Listed</text>
    </svg>`;
  };

  K.mountSnapshot = root => {
    if (!root) return;
    K.animate(root);
    root.querySelectorAll('[data-cmap]').forEach(el => K.mountCompsMap(el));
    root.querySelectorAll('[data-ladder]').forEach(card => {
      const d = JSON.parse(card.dataset.ladder), r = card.querySelector('input[type=range]');
      const upd = () => {
        const v = +r.value, p = (v - r.min) / (r.max - r.min) * 100; r.style.setProperty('--p', p + '%');
        card.querySelector('.so').textContent = $$(v);
        const fee = d.buyer - v, seller = d.owed ? v - d.owed : v;
        const o = (cls, val, good) => { const el = card.querySelector('.' + cls); el.className = cls + (good == null ? '' : good ? ' good' : ' bad'); el.querySelector('b').textContent = val; };
        o('o1', $$(fee), fee >= 5000);
        o('o2', $$(seller), d.owed ? seller > 0 : null);
        if (d.asking) { const diff = v - d.asking; o('o3', (diff > 0 ? '+' : '') + $$(diff), diff <= 0); }
        else o('o3', Math.round(v / d.value * 100) + '%', v / d.value <= .7);
      };
      r.addEventListener('input', upd); upd();
    });
  };

  // ── Shell: brand mark, top bar, command palette, usage meter ──
  const PAGES = [
    ['Leads', '/app#leads', 'inbox', 'Your funnel leads'], ['Deals', '/underwriting', 'deal', 'Pipeline, underwriting, contracts'], ['Buyers', '/app#buyers', 'user', 'Your cash buyers list'],
    ['Run an address', '/operator', 'search', 'Comps, ARV, repairs, offer, mortgage'], ['Batch', '/batch', 'list', 'Up to 10 addresses at once'],
    ['Photo estimate', '/photos', 'camera', 'Repair budget from photos'], ['Owner lists', '/list', 'pin', 'Pull, save and stack owner lists'], ['Driving for dollars', '/drive', 'camera', 'Snap a house, see the owner, run the numbers'],
    ['Funnel & business', '/app#funnel', 'funnel', 'Your funnel link and details'], ['Plan & account', '/app#account', 'user', 'Billing, usage, password'],
  ];
  const NAV_HTML = "<a class=\"acct-only\" href=\"/app#leads\" data-t=\"leads\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3 13h5l2 3h4l2-3h5\"/><path d=\"M5.5 5h13L21 13v6H3v-6z\"/></svg>Leads</a><a href=\"/underwriting\" data-p=\"deals\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"7\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M8.5 7V4.5h7V7\"/><path d=\"M3 12.5h18\"/></svg>Deals</a><a href=\"/documents\" data-p=\"documents\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M9 17c1.5-2 2.5-2 3.5 0s2-2 3.5-1\"/></svg>Documents</a><span class=\"sh\">Outreach</span><a href=\"/campaigns\" data-p=\"campaigns\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3 6h18v12H3z\"/><path d=\"M3 7l9 6 9-6\"/></svg>Campaigns</a><a href=\"/automations\" data-p=\"automations\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M13 2 4 14h7l-1 8 9-12h-7z\"/></svg>Automations</a><a href=\"/calendar\" data-p=\"calendar\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 5h16v15H4z\"/><path d=\"M4 10h16M9 3v4M15 3v4\"/></svg>Calendar</a><a href=\"/forms\" data-p=\"forms\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M9 12h7M9 16h7M9 8h3\"/></svg>Forms</a><span class=\"sh\">Sell</span><a href=\"/dispo\" data-p=\"dispo\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3 12h13\"/><path d=\"M12 6l6 6-6 6\"/><path d=\"M21 5v14\"/></svg>Dispo desk</a><a class=\"acct-only\" href=\"/app#buyers\" data-t=\"buyers\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"9\" cy=\"8\" r=\"3.5\"/><path d=\"M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5\"/><path d=\"M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.5c1.6.8 2.6 2.6 3 5.5\"/></svg>Buyers</a><span class=\"sh\">Find &amp; analyze</span><a href=\"/operator\" data-p=\"run\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"M20 20l-4-4\"/></svg>Run an address</a><a href=\"/batch\" data-p=\"batch\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M9 6h12M9 12h12M9 18h12\"/><path d=\"M4 6h.01M4 12h.01M4 18h.01\"/></svg>Batch</a><a href=\"/photos\" data-p=\"photos\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 8h3l2-3h6l2 3h3v11H4z\"/><circle cx=\"12\" cy=\"13\" r=\"3.5\"/></svg>Photo estimate</a><a href=\"/list\" data-p=\"lists\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.5\"/></svg>Owner lists</a><a href=\"/drive\" data-p=\"drive\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M5 17h14M6 17l1.5-5h9L18 17\"/><path d=\"M7.5 12l1.5-4h6l1.5 4\"/><circle cx=\"8\" cy=\"18.5\" r=\"1.5\"/><circle cx=\"16\" cy=\"18.5\" r=\"1.5\"/></svg>Driving for dollars</a><a href=\"/offers\" data-p=\"offers\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M21 3L10 14\"/><path d=\"M21 3l-7 18-4-7-7-4z\"/></svg>Agent offers</a><span class=\"sh acct-only\">Funnel</span><a class=\"acct-only\" href=\"/app#funnel\" data-t=\"funnel\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3 5h18l-7 8v6l-4-2v-4z\"/></svg>Funnel &amp; business</a><a class=\"acct-only\" href=\"/app#ads\" data-t=\"ads\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"8\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/></svg>Ad tracking</a><a class=\"acct-only\" href=\"/app#domain\" data-t=\"domain\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18\"/></svg>Domain</a>";
  const FOOT_HTML = "<a href=\"/app#affiliate\" data-t=\"affiliate\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2v20M17 6.5c0-1.9-2.2-3.5-5-3.5s-5 1.6-5 3.5S9.2 10 12 10.5s5 1.6 5 3.5-2.2 3.5-5 3.5-5-1.6-5-3.5\"/></svg>Earn 30%</a><a class=\"acct-only\" href=\"/app#account\" data-t=\"account\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6\"/></svg>Plan &amp; account</a><a class=\"acct-only\" href=\"/support\" data-p=\"support\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01\"/></svg>Support</a>";
  let me = null, leadCache = null;
  try { K.role = localStorage.getItem('jkRole') || ''; } catch { K.role = ''; }
  // Each role sees the same app with its own words and only the tools it uses
  const RN = { realtor: { '/underwriting': 'Transactions', '/app#buyers': 'Clients', 'Deals': 'Deals' } };
  const HIDE = { realtor: ['/dispo', '/offers'], acq: ['/dispo'], dispo: [] };
  function applyRole() {
    const R = K.role || 'wholesaler'; document.body.dataset.role = R;
    const relabel = (el, t) => { const n = [...el.childNodes].reverse().find(x => x.nodeType === 3 && x.textContent.trim()); if (n) n.textContent = t; else { const sp = el.querySelector('span'); if (sp) sp.textContent = t; } };
    document.querySelectorAll('.side nav a, .side .foot a, .tabbar a').forEach(a => {
      const h = a.getAttribute('href'); if (!a.dataset.l0) a.dataset.l0 = (a.querySelector('span') || a).textContent.trim();
      const want = (RN[R] || {})[h], label = want ? (a.closest('.tabbar') && want === 'Transactions' ? 'Deals' : want) : a.dataset.l0;
      if ((a.querySelector('span') || a).textContent.trim() !== label) relabel(a, label);
      if ((HIDE[R] || []).includes(h)) a.style.display = 'none'; else if (a.style.display === 'none') a.style.display = '';
    });
    document.querySelectorAll('.side .sh').forEach(h => { if (!h.dataset.l0) h.dataset.l0 = h.textContent; h.textContent = R === 'realtor' && h.dataset.l0 === 'Sell' ? 'Clients' : h.dataset.l0; });
  }
  K.applyRole = applyRole;
  const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
  K.greet = greet;

  function shell() {
    const side = document.querySelector('.side'), main = document.querySelector('main.page');
    if (!side || !main) return;
    // One sidebar for every page (app.html is the source; tool pages used to carry their own, slightly different copies)
    if (!location.pathname.startsWith('/app')) {
      const nv = side.querySelector('nav.snav'), ft = side.querySelector('.foot.snav'), here = location.pathname.replace(/\.html$/, '').replace(/^\//, '');
      const key = { underwriting: 'deals', operator: 'run', batch: 'batch', photos: 'photos', list: 'lists', drive: 'drive', offers: 'offers', dispo: 'dispo', inbox: 'inbox', campaigns: 'campaigns', automations: 'automations', calendar: 'calendar', forms: 'forms', documents: 'documents' }[here];
      if (nv) nv.innerHTML = NAV_HTML; if (ft) ft.innerHTML = FOOT_HTML;
      side.querySelectorAll(`a[data-p="${key}"]`).forEach(a => a.classList.add('on'));
    }
    K.side = side; tabbar(side); applyRole();
    const bb = side.querySelector('.brandbox');
    // Phones: the nav is a sideways strip, so bring the current page into view
    const navTo = () => { const nav = side.querySelector('nav.snav'), on = nav?.querySelector('a.on'); if (nav && on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft - 24); };
    requestAnimationFrame(navTo); document.fonts?.ready.then(() => setTimeout(navTo, 50)); window.addEventListener('load', () => setTimeout(navTo, 50), { once: true });
    if (bb && !bb.querySelector('.mark')) {
      bb.insertAdjacentHTML('afterbegin', '<span class="mark"><svg viewBox="12 2 76 98" aria-hidden="true"><polygon points="50,4 60,43 50,53" fill="#ffc93c"/><polygon points="50,4 50,53 40,43" fill="#c48f00"/><polygon points="88,53 60,63 50,53" fill="#ffc93c"/><polygon points="88,53 50,53 60,43" fill="#c48f00"/><polygon points="50,98 40,63 50,53" fill="#ffc93c"/><polygon points="50,98 50,53 60,63" fill="#c48f00"/><polygon points="12,53 40,43 50,53" fill="#ffc93c"/><polygon points="12,53 50,53 40,63" fill="#c48f00"/></svg></span>');
      const logo = bb.querySelector('.logo'), ws = bb.querySelector('.ws'); const box = document.createElement('div'); box.className = 'bt'; bb.appendChild(box); if (logo) box.appendChild(logo); if (ws) box.appendChild(ws);
    }
    if (!main.querySelector('.topbar')) {
      main.insertAdjacentHTML('afterbegin', `<div class="topbar"><button class="cmd" type="button" id="jkCmd">${svg('search')}<span>Search leads or type an address to run…</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button><span class="sp"></span>
        <a class="btn quick" href="/operator">${svg('bolt')} Run an address</a>
        <div style="position:relative"><button class="ava" type="button" id="jkAva" aria-label="Account menu">${svg('user')}</button></div></div>`);
      document.getElementById('jkCmd').onclick = palette;
      document.getElementById('jkAva').onclick = e => { e.stopPropagation(); menu(); };
    }
  }

  // Phones: a bottom tab bar (Leads, Deals, Run, Buyers, More) replaces the two sideways strips of links
  function tabbar(side) {
    if (document.querySelector('.tabbar')) return;
    const path = location.pathname.replace(/\.html$/, ''), hash = location.hash.replace('#', '').split('/')[0] || 'leads';
    const isOn = k => (k === 'leads' && path === '/app' && hash === 'leads') || (k === 'buyers' && path === '/app' && hash === 'buyers') || (k === 'deals' && path === '/underwriting') || (k === 'run' && path === '/operator') || (k === 'dispo' && path === '/dispo');
    const T = K.role === 'dispo' ? [['dispo', 'Dispo', '/dispo', 'money', ''], ['buyers', 'Buyers', '/app#buyers', 'user', 'acct-only'], ['run', 'Run', '/operator', 'search', ''], ['deals', 'Deals', '/underwriting', 'deal', '']] : [['leads', 'Leads', '/app#leads', 'inbox', 'acct-only'], ['deals', 'Deals', '/underwriting', 'deal', ''], ['run', 'Run', '/operator', 'search', ''], ['buyers', 'Buyers', '/app#buyers', 'user', 'acct-only']];
    document.body.insertAdjacentHTML('beforeend', `<nav class="tabbar" aria-label="Main">${T.map(([k, n, h, ic, c]) => `<a href="${h}" data-k="${k}" class="${c} ${isOn(k) ? 'on' : ''}${k === 'run' ? ' run' : ''}">${svg(ic)}<span>${n}</span></a>`).join('')}<button type="button" id="jkMore">${svg('rows')}<span>More</span></button></nav>`);
    const upd = () => { const hh = location.hash.replace('#', '').split('/')[0] || 'leads'; document.querySelectorAll('.tabbar a').forEach(a => { const k = a.dataset.k; a.classList.toggle('on', (k === 'leads' && path === '/app' && hh === 'leads') || (k === 'buyers' && path === '/app' && hh === 'buyers') || (k === 'deals' && path === '/underwriting') || (k === 'run' && path === '/operator') || (k === 'dispo' && path === '/dispo')); }); };
    window.addEventListener('hashchange', upd);
    document.getElementById('jkMore').onclick = () => {
      if (document.querySelector('.moresheet')) return;
      const links = [...side.querySelectorAll('nav.snav a, .foot.snav a')].filter(a => !a.hidden && getComputedStyle(a).display !== 'none' && !T.map(t => t[2]).includes(a.getAttribute('href')));
      const back = document.createElement('div'); back.className = 'moresheet';
      back.innerHTML = `<div class="ms" role="dialog" aria-label="More"><div class="grab"></div>${links.map(a => `<a href="${a.getAttribute('href')}">${a.querySelector('svg')?.outerHTML || ''}<span>${a.textContent.trim()}</span></a>`).join('')}<a href="/app?tour=1#leads">${svg('star')}<span>Take the tour</span></a></div>`;
      document.body.appendChild(back); requestAnimationFrame(() => back.classList.add('in'));
      const close = () => { back.classList.remove('in'); setTimeout(() => back.remove(), 200); };
      back.addEventListener('click', e => { if (e.target === back || e.target.closest('a')) close(); });
      document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
    };
  }
  function menu() {
    const host = document.getElementById('jkAva').parentElement, ex = host.querySelector('.menu'); if (ex) { ex.remove(); return; }
    host.insertAdjacentHTML('beforeend', `<div class="menu">${me ? `<div class="mwho"><b>${esc(me.user.name)}</b>${esc(me.user.email)}</div>` : ''}<a href="/app#account">Plan &amp; account</a><a href="/app#funnel">Funnel &amp; business</a><a href="/app?tour=1#leads" id="jkTour">Take the tour</a><a href="/support">Support</a>${me ? '<button type="button" id="jkOut">Log out</button>' : ''}</div>`);
    const tr = document.getElementById('jkTour'), rp = document.getElementById('replayTour'); if (tr && rp) tr.onclick = e => { e.preventDefault(); host.querySelector('.menu')?.remove(); rp.click(); };
    const out = document.getElementById('jkOut'); if (out) out.onclick = async () => { await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"logout"}' }).catch(() => {}); location.href = '/login'; };
    setTimeout(() => document.addEventListener('click', function off(e) { if (!e.target.closest('.menu')) { host.querySelector('.menu')?.remove(); document.removeEventListener('click', off); } }), 0);
  }
  function meterbox(u) {
    const foot = document.querySelector('.side .foot'); if (!foot || !u?.limits || document.querySelector('.meterbox')) return;
    if (u.operator) { foot.insertAdjacentHTML('beforebegin', `<a class="meterbox" href="/app#account"><span class="ring" style="width:38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#ffd666,#ffb020);color:#0a0a0a;font:800 18px var(--body)">∞</span><div><b>Operator</b><small>Unlimited · ${(u.runs || 0).toLocaleString()} analyses this month</small></div></a>`); return; }
    const lim = u.limits.runs || 0, used = u.runs || 0, extra = u.credits?.runs || 0, left = Math.max(0, lim - used) + extra;
    foot.insertAdjacentHTML('beforebegin', `<a class="meterbox" href="/app#account">${K.ring(lim ? Math.max(0, lim - used) / lim : 0, { size: 38, stroke: 4, track: 'rgba(255,255,255,.12)', grad: ['#ffd666', '#ffb020'] })}<div><b>${left.toLocaleString()} analyses left</b><small>${used.toLocaleString()} of ${lim.toLocaleString()} used this month</small></div></a>`);
    K.animate(document.querySelector('.meterbox'));
  }

  // Skip trace card: owner phones (ranked, DNC/litigator flagged), emails and mailing address.
  // opts: { target: { leadId } | { dealId }, skip, pin, onDone(skip, usage) }
  const fmtPh = d => d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d;
  K.skipCard = function (el, opts) {
    el.classList.add('skcard');
    const draw = (skip, busy, err) => {
      const head = `<h2>${svg('phone', 'hic')} Owner contact <span class="tag">skip trace</span></h2>`;
      if (!skip) { el.innerHTML = `${head}<p class="note">Get the owner's cell numbers, emails and mailing address. Uses 1 skip trace. No match is free.</p>
        <button class="btn" type="button" data-sk ${busy ? 'disabled' : ''}>${busy ? '<span class="spin"></span> Tracing…' : svg('search') + ' Skip trace owner'}</button>${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}`; }
      else if (!skip.hit) { el.innerHTML = `${head}<p class="note">No match for this address, so it didn't use a skip trace. Check the street and ZIP, then try again.</p>
        <button class="btn ghost" type="button" data-sk data-again ${busy ? 'disabled' : ''}>${busy ? 'Tracing…' : 'Try again'}</button>${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}`; }
      else {
        const anyDnc = skip.persons.some(p => p.phones.some(x => x.dnc)), anyLit = skip.persons.some(p => p.litigator);
        el.innerHTML = head + skip.persons.map(p => `<div class="skp"><div class="skn"><b>${esc(p.name || 'Owner')}</b>${p.age ? `<small>${p.age}</small>` : ''}${p.owner ? '<span class="skb ok">Owner</span>' : ''}${p.deceased ? '<span class="skb warn">Deceased</span>' : ''}${p.litigator ? '<span class="skb bad">TCPA litigator</span>' : ''}</div>
          ${p.phones.map((x, i) => `<div class="skph${x.dnc ? ' dnc' : ''}"><div><b>${fmtPh(x.number)}</b><small>${esc([x.type, x.carrier].filter(Boolean).join(' · '))}${i === 0 ? ' · best' : ''}</small></div>${x.dnc ? '<span class="skb bad">DNC</span>' : ''}<a href="tel:${x.number}" title="Call">${svg('phone')}</a><a class="tx" href="sms:${x.number}" title="Text">${svg('msg')}</a></div>`).join('') || '<p class="note">No phones found.</p>'}
          ${p.emails.map(e => `<a class="skem" href="mailto:${esc(e)}">${esc(e)}</a>`).join('')}
          ${p.mailing ? `<div class="skm">${svg('pin')}<span>Mails to ${esc(p.mailing)}</span></div>` : ''}</div>`).join('')
          + (anyDnc || anyLit ? `<p class="note sknote">${anyLit ? '<b>Litigator:</b> this owner has sued over calls or texts before. Don\'t cold call or text them. ' : ''}${anyDnc ? '<b>DNC:</b> the number is on a Do Not Call list. Don\'t cold call or text it unless the owner gave you consent.' : ''}</p>` : '')
          + `<p class="note skfoot">Traced ${new Date(skip.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · <button type="button" class="link" data-sk data-again>Run again</button> (uses 1 more)</p>${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}`;
      }
      el.querySelectorAll('[data-sk]').forEach(b => b.onclick = () => go(!!b.dataset.again));
    };
    const go = async again => {
      draw(opts.skip, true);
      const r = await fetch('/api/skip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...opts.target, again, pin: opts.pin }) })
        .then(async x => ({ ok: x.ok, j: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, j: { error: 'Network error. Try again.' } }));
      if (!r.ok) { draw(opts.skip, false, r.j.error || 'Could not skip trace.'); return; }
      opts.skip = r.j.skip; draw(opts.skip);
      K.toast(r.j.skip.hit ? `Found ${r.j.skip.persons.reduce((n, p) => n + p.phones.length, 0)} phone numbers` : 'No match. That one was free.');
      opts.onDone?.(r.j.skip, r.j.usage);
    };
    draw(opts.skip);
  };

  // ⌘K palette: pages, leads, and "run this address"
  function palette() {
    if (document.querySelector('.ck-back')) return;
    const back = document.createElement('div'); back.className = 'ck-back';
    back.innerHTML = `<div class="ck" role="dialog" aria-label="Search"><input type="text" placeholder="Search leads, jump to a page, or type an address…" autocomplete="off" spellcheck="false"><ul></ul><div class="foot"><span>↑↓ to move</span><span>Enter to open</span><span>Esc to close</span></div></div>`;
    document.body.appendChild(back);
    const inp = back.querySelector('input'), ul = back.querySelector('ul'); let items = [], sel = 0;
    const close = () => back.remove();
    back.addEventListener('mousedown', e => { if (e.target === back) close(); });
    const render = () => {
      const q = inp.value.trim(), ql = q.toLowerCase(); items = []; let html = '';
      if (/^\d+\s+\S+/.test(q)) { items.push({ href: '/operator?a=' + encodeURIComponent(q) }); html += `<li class="sec">Run numbers</li><li data-i="0"><span class="ic">${svg('bolt')}</span><div>Run “${esc(q)}”<small>Comps, ARV, repairs, offer and mortgage</small></div><span class="go">Enter</span></li>`; }
      const ls = (leadCache || []).filter(l => { const L = l.lead || {}; return ql && [L.firstName, L.lastName, L.street, L.city, L.zip].join(' ').toLowerCase().includes(ql); }).slice(0, 6);
      if (ls.length) { html += '<li class="sec">Leads</li>'; ls.forEach(l => { const L = l.lead || {}, nm = [L.firstName, L.lastName].filter(Boolean).join(' ') || 'Seller'; items.push({ href: '/app#leads/' + l.id }); html += `<li data-i="${items.length - 1}">${K.avatar(nm)}<div>${esc(nm)}<small>${esc(L.street || '')}${L.city ? ', ' + esc(L.city) : ''}${l.brief?.mao ? ' · up to ' + K.k(l.brief.mao) : ''}</small></div>${l.brief?.label ? `<span class="pill ${l.brief.label}" style="margin-left:auto">${l.brief.label[0] + l.brief.label.slice(1).toLowerCase()}</span>` : ''}</li>`; }); }
      const ps = PAGES.filter(p => !ql || (p[0] + ' ' + p[3]).toLowerCase().includes(ql));
      if (ps.length) { html += '<li class="sec">Go to</li>'; ps.forEach(p => { items.push({ href: p[1] }); html += `<li data-i="${items.length - 1}"><span class="ic">${svg(p[2])}</span><div>${esc(p[0])}<small>${esc(p[3])}</small></div></li>`; }); }
      ul.innerHTML = html || '<li class="sec">No matches. Type a street address to run it.</li>';
      sel = Math.min(sel, items.length - 1); mark();
    };
    const mark = () => ul.querySelectorAll('li[data-i]').forEach(li => li.classList.toggle('on', +li.dataset.i === sel));
    const go = i => { const it = items[i]; if (!it) return; close(); if (it.href.startsWith(location.pathname + '#') || (location.pathname === '/app' && it.href.startsWith('/app#'))) location.hash = it.href.split('#')[1]; else location.href = it.href; };
    ul.addEventListener('mousemove', e => { const li = e.target.closest('li[data-i]'); if (li) { sel = +li.dataset.i; mark(); } });
    ul.addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) go(+li.dataset.i); });
    inp.addEventListener('input', () => { sel = 0; render(); });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); go(sel); }
    });
    render(); inp.focus();
    if (!leadCache && me) fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"list"}' }).then(r => r.ok ? r.json() : null).then(j => { leadCache = j?.leads || []; if (back.isConnected) render(); }).catch(() => {});
  }
  K.setLeads = l => { leadCache = l; };
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette(); } });

  const start = () => {
    shell();
    fetch('/api/auth?action=me&usage=1', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).then(j => {
      if (!j?.user) return;
      const role = j.user.settings?.role || 'wholesaler';
      if (role !== K.role) { K.role = role; try { localStorage.setItem('jkRole', role); } catch {} document.querySelector('.tabbar')?.remove(); if (K.side) tabbar(K.side); applyRole(); }
      if (j.plan?.tier === 'trial') return;
      me = j;
      const a = document.getElementById('jkAva'); if (a) { a.textContent = K.initials(j.user.name); }
      // Logged in: show the account links (Leads, Buyers, Funnel...) even when this page was opened with the owner PIN
      document.body.classList.add('acct'); const ws = document.getElementById('ws'); if (ws && /^(Owner)?$/.test(ws.textContent.trim())) ws.textContent = j.user.company || j.user.name;
      meterbox(j.usage);
    }).catch(() => {});
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
  // JStar AI assistant on every app page
  if (!document.querySelector('script[src^="/agent-ui.js"]')) { const sc = document.createElement('script'); sc.src = '/agent-ui.js?v=1'; sc.defer = true; document.head.appendChild(sc); }
})();
