// Amped Recruiting shared helpers
window.$ = (s, r = document) => r.querySelector(s);
window.$$ = (s, r = document) => [...r.querySelectorAll(s)];
window.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.api = async (a, body = {}) => {
  const r = await fetch('/api/sb', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a, ...body }) });
  const j = await r.json().catch(() => ({ error: 'Network error. Try again.' }));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status });
  return j;
};
window.toast = (m) => { let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); } t.textContent = m; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600); };
window.SPORT = { fb: 'Football', mbb: "Men's basketball", wbb: "Women's basketball", bb: 'Basketball', bsb: 'Baseball', sb: 'Softball', msoc: "Men's soccer", wsoc: "Women's soccer", soc: 'Soccer', wvb: "Women's volleyball" };
