(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const id = (location.pathname.split('/')[2] || new URLSearchParams(location.search).get('id') || '').toLowerCase();
  const api = body => fetch('/api/forms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) })).catch(() => ({ ok: false, j: { error: 'Connection problem. Try again.' } }));
  const fail = m => { $('co').textContent = ''; $('err0').hidden = false; $('err0').textContent = m; };
  let F = null;
  if (!/^[a-f0-9]{12}$/.test(id)) return fail('This form link is not valid.');
  api({ action: 'public', id }).then(r => {
    if (!r.ok) return fail(r.j.error || 'This form was not found.');
    F = r.j; document.title = F.title; $('co').textContent = F.company; $('ttl').textContent = F.title; $('intro').textContent = F.intro || ''; $('intro').hidden = !F.intro;
    $('qs').innerHTML = F.fields.map(f => {
      const nm = `q_${f.id}`, req = f.required ? ' <span class="req">*</span>' : '', lab = `<b>${esc(f.label)}${req}</b>${f.help ? `<small class="help">${esc(f.help)}</small>` : ''}`;
      if (f.type === 'long') return `<div class="q">${lab.replace('<b>', `<b id="l_${f.id}">`)}<textarea id="${nm}" aria-labelledby="l_${f.id}"></textarea></div>`;
      if (f.type === 'select') return `<div class="q"><label for="${nm}" style="margin:0 0 6px">${lab}</label><select id="${nm}"><option value="">Choose…</option>${f.options.map(o => `<option>${esc(o)}</option>`).join('')}</select></div>`;
      if (f.type === 'multi') return `<div class="q" role="group" aria-label="${esc(f.label)}">${lab}<div class="opts">${f.options.map(o => `<label class="opt2"><input type="checkbox" name="${nm}" value="${esc(o)}"> ${esc(o)}</label>`).join('')}</div></div>`;
      if (f.type === 'yesno') return `<div class="q" role="radiogroup" aria-label="${esc(f.label)}">${lab}<div class="yn">${['Yes', 'No'].map(o => `<label class="opt2"><input type="radio" name="${nm}" value="${o}"> ${o}</label>`).join('')}</div></div>`;
      const t = { email: 'email', phone: 'tel', number: 'text', date: 'date' }[f.type] || 'text', extra = f.type === 'number' ? ' inputmode="decimal"' : f.type === 'phone' ? ' autocomplete="tel"' : f.type === 'email' ? ' autocomplete="email"' : '';
      return `<div class="q"><label for="${nm}" style="margin:0 0 6px">${lab}</label><input id="${nm}" type="${t}"${extra}></div>`;
    }).join('');
    $('fc').hidden = false;
  });
  $('go').onclick = async () => {
    const answers = {};
    for (const f of F.fields) {
      const nm = `q_${f.id}`;
      answers[f.id] = f.type === 'multi' ? [...document.querySelectorAll(`[name=${nm}]:checked`)].map(x => x.value) : f.type === 'yesno' ? (document.querySelector(`[name=${nm}]:checked`)?.value || '') : ($(nm)?.value || '').trim();
      const v = answers[f.id];
      if (f.required && (!v || (Array.isArray(v) && !v.length))) { $('err').textContent = `Please answer “${f.label}”.`; return; }
    }
    $('err').textContent = ''; $('go').disabled = true; $('go').textContent = 'Sending…';
    const r = await api({ action: 'submit', id, answers, website: $('website').value });
    $('go').disabled = false; $('go').textContent = 'Submit';
    if (!r.ok) { $('err').textContent = r.j.error || 'Could not send. Try again.'; return; }
    if (r.j.redirect) { location.href = r.j.redirect; return; }
    $('fc').hidden = true; const ok = $('ok'); ok.hidden = false; ok.innerHTML = `<div class="ic">✓</div><h2>${esc(r.j.thanks)}</h2>`; scrollTo({ top: 0 });
  };
})();
