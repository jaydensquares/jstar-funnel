(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const q = new URLSearchParams(location.search), slug = (location.pathname.split('/')[2] || q.get('s') || '').toLowerCase(), cancelKey = q.get('cancel');
  const api = body => fetch('/api/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) })).catch(() => ({ ok: false, j: { error: 'Connection problem. Try again.' } }));
  const fail = m => { $('co').textContent = 'Book a time'; $('err0').hidden = false; $('err0').textContent = m; };
  let P = null, ty = null, day = null, slot = null;
  const fmt = (t, o) => new Date(t).toLocaleString('en-US', o);

  if (cancelKey) {
    api({ action: 'cancelBooking', k: cancelKey }).then(r => {
      if (!r.ok) return fail(r.j.error || 'This link is not valid.');
      const b = r.j.booking; $('co').textContent = 'Your booking';
      const w = esc(fmt(b.start, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
      const ok = $('ok'); ok.hidden = false;
      if (b.status === 'canceled') { ok.innerHTML = `<div class="ic">✓</div><h2>Canceled</h2><p class="muted">Your ${esc(b.typeName)} on ${w} is canceled.</p>`; return; }
      ok.innerHTML = `<h2>Cancel your ${esc(b.typeName)}?</h2><p class="muted">${w}</p><button class="go" id="cx" type="button">Yes, cancel it</button>`;
      $('cx').onclick = async () => { $('cx').disabled = true; const r2 = await api({ action: 'cancelBooking', k: cancelKey, confirm: true }); ok.innerHTML = r2.ok ? `<div class="ic">✓</div><h2>Canceled</h2><p class="muted">Your ${esc(b.typeName)} on ${w} is canceled.</p>` : `<p class="err">${esc(r2.j.error || 'Could not cancel.')}</p>`; };
    });
    return;
  }
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return fail('This booking link is not valid.');

  api({ action: 'page', slug }).then(r => {
    if (!r.ok) return fail(r.j.error || 'This booking page was not found.');
    P = r.j; document.title = `Book a time with ${P.company}`; $('co').textContent = P.company; $('intro').textContent = P.intro || 'Pick a time that works for you.';
    $('flow').hidden = false;
    const tzName = new Intl.DateTimeFormat('en-US', { timeZoneName: 'long' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value;
    $('tzNote').textContent = `Times are in your time zone (${tzName}).`;
    $('tyCard').hidden = P.types.length < 2;
    $('types').innerHTML = P.types.map(t => `<button type="button" class="ty" data-t="${esc(t.id)}"><b>${esc(t.name)}</b><small>${t.min} min${t.where ? ' · ' + esc(t.where) : ''}</small></button>`).join('');
    $('types').querySelectorAll('.ty').forEach(b => b.onclick = () => pickType(b.dataset.t));
    pickType(P.types[0].id);
    const pre = { nm: q.get('name'), ph: q.get('phone'), em: q.get('email'), ad: q.get('address') }; Object.entries(pre).forEach(([k, v]) => { if (v) $(k).value = v; });
  });
  function pickType(id) {
    ty = P.types.find(t => t.id === id); day = null; slot = null; $('form').hidden = true;
    $('types').querySelectorAll('.ty').forEach(b => b.classList.toggle('on', b.dataset.t === id));
    if (!ty.days.length) { $('days').innerHTML = '<p class="muted">No open times right now. Call or text to set one up.</p>'; $('times').innerHTML = ''; return; }
    // Group slots by the booker's own calendar day
    const byDay = new Map(); ty.days.flatMap(d => d.slots).forEach(t => { const k = new Date(t).toDateString(); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(t); });
    ty.byDay = [...byDay.entries()];
    $('days').innerHTML = ty.byDay.map(([k, s], i) => `<button type="button" class="day" data-i="${i}"><small>${esc(fmt(s[0], { weekday: 'short' }))}</small><b>${esc(fmt(s[0], { day: 'numeric' }))}</b><small>${esc(fmt(s[0], { month: 'short' }))}</small></button>`).join('');
    $('days').querySelectorAll('.day').forEach(b => b.onclick = () => pickDay(+b.dataset.i));
    pickDay(0);
  }
  function pickDay(i) {
    day = i; slot = null; $('form').hidden = true;
    $('days').querySelectorAll('.day').forEach(b => b.classList.toggle('on', +b.dataset.i === i));
    $('times').innerHTML = ty.byDay[i][1].map(t => `<button type="button" class="tm" data-t="${t}">${esc(fmt(t, { hour: 'numeric', minute: '2-digit' }))}</button>`).join('');
    $('times').querySelectorAll('.tm').forEach(b => b.onclick = () => {
      slot = +b.dataset.t; $('times').querySelectorAll('.tm').forEach(o => o.classList.toggle('on', o === b));
      $('pick').textContent = `${ty.name}, ${fmt(slot, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
      $('form').hidden = false; $('form').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('nm').focus({ preventScroll: true });
    });
  }
  $('go').onclick = async () => {
    $('err').textContent = ''; $('go').disabled = true;
    const r = await api({ action: 'book', slug, type: ty.id, start: slot, name: $('nm').value, phone: $('ph').value, email: $('em').value, address: $('ad').value, notes: $('nt').value, lead: q.get('lead') || undefined });
    $('go').disabled = false;
    if (!r.ok) { $('err').textContent = r.j.error || 'Could not book. Try again.'; if (/taken/.test(r.j.error || '')) api({ action: 'page', slug }).then(x => { if (x.ok) { P = x.j; pickType(ty.id); } }); return; }
    $('flow').hidden = true; const ok = $('ok'); ok.hidden = false;
    ok.innerHTML = `<div class="ic">✓</div><h2>You're booked</h2><div class="sum"><b>${esc(ty.name)}</b><br>${esc(fmt(slot, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}<br>${esc(r.j.booking.where || '')}</div><p class="muted" style="margin-top:12px">${$('em').value ? 'We emailed you a confirmation with a link to add it to your calendar.' : 'See you then.'}${P.phone ? ` Questions? Call or text ${esc(P.phone)}.` : ''}</p>`;
    scrollTo({ top: 0, behavior: 'smooth' });
  };
})();
