// Amped Recruiting guided walkthrough: spotlights each part of the app, step by step.
// Starts on first login; "Take the tour" replays it.
(function () {
  const STEPS = [
    { tab: 'profile', el: '.tabs', title: 'Welcome to Amped Recruiting', body: 'Quick 60-second tour. Three steps get you recruited: build your profile, email the right coaches, then follow up with the ones who look.' },
    { tab: 'profile', el: '#pf', title: '1. Build your recruiting profile', body: 'This is the page coaches see when they click your email. Name, class, position, measurables, GPA and your high school coach as a reference.' },
    { tab: 'profile', el: '#pf [name=film]', title: 'Film is everything', body: 'Paste a YouTube or Hudl link. Put your best 3 plays in the first 30 seconds. Coaches decide fast.' },
    { tab: 'profile', el: '#check', title: 'Your checklist', body: 'Turns green as you go. Profiles with film, measurables and GPA get opened way more.' },
    { tab: 'profile', el: '#saveP', title: 'Save it', body: 'Saving creates your public profile link. "View public profile" shows exactly what a coach sees.' },
    { tab: 'film', el: '#filmBox', title: 'AI film room', body: 'Upload a clip and get a breakdown like a position coach would give: what\u2019s working, what to fix, drills, and which plays to lead your reel with.' },
    { tab: 'coaches', el: '#ff', title: '2. Find the right coaches', body: 'Every football, basketball, baseball, softball and soccer coach at D1, D2, D3 and NAIA schools. Filter by level, state and position coach, like QB coaches in Texas at D2 and NAIA.' },
    { tab: 'coaches', el: '.tablebox', title: 'Pick your schools', body: 'Check the coaches you want, or "Select all on page". Email the position coach, not a general inbox. Coaches you already emailed are marked.' },
    { tab: 'coaches', el: '#selAll', title: '3. Email them in one click', body: 'Hit "Email selected". "Write it for me" drafts the email from your profile, and each coach gets their own name and school filled in. Replies go straight to your email.' },
    { tab: 'outreach', el: '#ostats', title: '4. See who’s interested', body: 'Opens, profile views and film plays update on their own. Follow up with the coaches who actually watched your film.' },
    { tab: 'outreach', el: '.tablebox', title: 'Track every school', body: 'When a coach replies, set the status: interested, visit or camp, offer, committed. Add notes after calls.' },
    { tab: 'account', el: '#plans', title: 'Pick your plan', body: 'Profile and browsing are free. Starter $50/mo, Pro $99/mo, Max $300/mo. Got a following? Apply to be a sponsored athlete and get Max for the Starter price. That\u2019s it, you\u2019re ready.', last: true },
  ];
  let i = 0, ui = null;
  const css = `
  .tr-mask{position:fixed;inset:0;z-index:90;pointer-events:auto}
  .tr-hole{position:fixed;z-index:91;border-radius:10px;box-shadow:0 0 0 4px var(--lime),0 0 0 9999px rgba(8,18,44,.68);transition:all .25s ease;pointer-events:none}
  .tr-card{position:fixed;z-index:92;width:min(360px,calc(100vw - 24px));background:#fff;border-radius:12px;padding:18px 18px 14px;box-shadow:0 20px 50px rgba(0,0,0,.35);transition:top .25s ease,left .25s ease}
  .tr-card h3{font:800 22px/1.1 var(--disp);text-transform:uppercase;margin:0 0 6px;color:var(--green)}
  .tr-card p{margin:0 0 14px;color:var(--ink2);font-size:14.5px}
  .tr-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}
  .tr-dots{display:flex;gap:4px}.tr-dots i{width:6px;height:6px;border-radius:50%;background:#d5dbe8}.tr-dots i.on{background:var(--lime)}
  .tr-skip{background:none;border:0;color:var(--mute);font:13px var(--body);cursor:pointer;text-decoration:underline}`;
  function build() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    ui = document.createElement('div');
    ui.innerHTML = `<div class="tr-mask"></div><div class="tr-hole"></div><div class="tr-card" role="dialog" aria-live="polite"><h3></h3><p></p><div class="tr-foot"><div class="tr-dots">${STEPS.map(() => '<i></i>').join('')}</div><span style="display:flex;gap:6px;align-items:center"><button class="tr-skip" type="button">Skip</button><button class="btn ghost sm tr-back" type="button">Back</button><button class="btn sm tr-next" type="button">Next</button></span></div></div>`;
    document.body.appendChild(ui);
    ui.querySelector('.tr-next').onclick = () => (STEPS[i].last ? end() : show(i + 1));
    ui.querySelector('.tr-back').onclick = () => show(i - 1);
    ui.querySelector('.tr-skip').onclick = end;
    ui.querySelector('.tr-mask').onclick = () => {};
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    document.addEventListener('keydown', e => { if (!ui || ui.hidden) return; if (e.key === 'Escape') end(); if (e.key === 'ArrowRight') ui.querySelector('.tr-next').click(); if (e.key === 'ArrowLeft' && i > 0) show(i - 1); });
  }
  function target() { const s = STEPS[i]; return document.querySelector(s.el); }
  function place() {
    if (!ui || ui.hidden) return;
    const el = target(), hole = ui.querySelector('.tr-hole'), card = ui.querySelector('.tr-card');
    const vw = innerWidth, vh = innerHeight;
    if (!el || !el.offsetParent) { Object.assign(hole.style, { top: vh / 2 + 'px', left: vw / 2 + 'px', width: '0px', height: '0px' }); Object.assign(card.style, { top: Math.max(12, vh / 2 - 90) + 'px', left: Math.max(12, vw / 2 - 180) + 'px' }); return; }
    const r = el.getBoundingClientRect(), pad = 6;
    const top = Math.max(4, r.top - pad), h = Math.min(r.height + pad * 2, vh - top - 4);
    Object.assign(hole.style, { top: top + 'px', left: Math.max(4, r.left - pad) + 'px', width: Math.min(r.width + pad * 2, vw - 8) + 'px', height: h + 'px' });
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let ct = top + h + 12, cl = Math.min(Math.max(12, r.left), vw - cw - 12);
    if (ct + ch > vh - 12) ct = top - ch - 12;                       // above
    if (ct < 12) { ct = Math.min(vh - ch - 12, Math.max(12, r.top + 12)); cl = r.right + 12 + cw < vw ? r.right + 12 : Math.max(12, r.left - cw - 12); if (cl < 12 || cl + cw > vw) cl = (vw - cw) / 2; } // beside / centered
    Object.assign(card.style, { top: ct + 'px', left: cl + 'px' });
  }
  function show(n) {
    i = Math.max(0, Math.min(STEPS.length - 1, n));
    const s = STEPS[i];
    if (('#' + s.tab) !== location.hash) location.hash = '#' + s.tab;
    ui.hidden = false;
    ui.querySelector('h3').textContent = s.title; ui.querySelector('p').textContent = s.body;
    ui.querySelector('.tr-back').hidden = i === 0;
    ui.querySelector('.tr-next').textContent = s.last ? 'Done' : i === 0 ? 'Show me' : 'Next';
    ui.querySelectorAll('.tr-dots i').forEach((d, k) => d.classList.toggle('on', k === i));
    setTimeout(() => { const el = target(); if (el) { const r = el.getBoundingClientRect(); if (r.top < 70 || r.bottom > innerHeight - 40) el.scrollIntoView({ block: r.height > innerHeight * .6 ? 'start' : 'center' }); } place(); setTimeout(place, 350); }, 120);
  }
  function end() { if (ui) ui.hidden = true; try { localStorage.setItem('sbTourDone', '1'); } catch {} if (location.hash !== '#profile') location.hash = '#profile'; }
  window.startTour = () => { if (!ui) build(); show(0); };
  window.maybeTour = () => { let done = null; try { done = localStorage.getItem('sbTourDone'); } catch {} if (!done) setTimeout(window.startTour, 500); };
})();
