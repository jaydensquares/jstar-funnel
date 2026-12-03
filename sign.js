(() => {
  const $ = s => document.getElementById(s);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const when = t => t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : '';
  const k = new URLSearchParams(location.search).get('k') || '';
  const api = body => fetch('/api/esign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k, ...body }) }).then(async r => ({ ok: r.ok, j: await r.json().catch(() => ({})) }));
  let pad;
  $('print').onclick = () => window.print();

  function show(v) {
    $('load').hidden = true;
    document.title = v.title; $('co').textContent = v.company; $('ttl').textContent = v.title;
    $('doc').innerHTML = v.html; $('doc').hidden = false;
    if (v.pdf) {
      const src = `/api/esign?pdf=${k}`, done = v.status === 'completed' && v.signedPdf;
      $('doc').insertAdjacentHTML('beforeend', `<p style="font:14px/1.5 var(--sans);margin:14px 0"><a href="${src}" target="_blank" rel="noopener" style="font-weight:700">Open the PDF</a> to read every page${done ? ` · <a href="${src}&signed=1&dl=1" style="font-weight:700">Download the signed PDF</a>` : ''}</p>
        <iframe src="${src}" title="${esc(v.title)}" style="width:100%;height:70vh;border:1px solid #ddd;border-radius:8px;background:#f6f6f6"></iframe>`);
    }
    // Signature page: every party, signed or waiting
    $('sigpage').innerHTML = `<h1>Signatures</h1><p class="sub">${esc(v.title)}</p>
      <p>By signing below, each party agrees to the document above, including any disclosures and initial lines in it, and agrees that electronic signatures are binding.</p>
      <div class="sigs">${v.parties.map(p => `<div class="s"><div class="ink">${p.sig ? `<img src="${esc(p.sig)}" alt="Signature of ${esc(p.typed || p.name)}">` : '<span class="wait">Waiting to sign</span>'}</div>
        <div><b>${esc(p.role)}:</b> ${esc(p.typed || p.name)}</div><div style="color:#666">${p.signedAt ? 'Signed ' + esc(when(p.signedAt)) : ''}</div></div>`).join('')}</div>
      ${v.status === 'completed' ? `<div class="cert" style="margin-top:34px"><h2 style="font:700 14px var(--sans)">Certificate of completion</h2>
        <table><tr><td>Document</td><td>${esc(v.title)}</td></tr><tr><td>Completed</td><td>${esc(when(v.completedAt))}</td></tr><tr><td>SHA-256</td><td><code>${esc(v.hash)}</code></td></tr>
        ${v.audit.map(e => `<tr><td>${esc(when(e.at))}</td><td>${esc(e.text)}</td></tr>`).join('')}</table></div>` : ''}`;
    $('sigpage').hidden = false;
    const m = $('msg'); m.hidden = false; m.className = 'msg';
    if (v.voided) { m.textContent = 'The sender canceled this document. Nothing needs to be signed.'; $('signbox').hidden = true; return; }
    if (v.status === 'completed') { m.className = 'msg ok'; m.textContent = 'Signed by everyone. Use Print / Save PDF to keep a copy.'; $('print').hidden = false; $('signbox').hidden = true; return; }
    if (v.you.signed) { m.className = 'msg ok'; m.textContent = `You signed. Waiting on ${v.parties.filter(p => !p.signedAt).map(p => p.name).join(', ')}. You'll get an email with the signed copy.`; $('print').hidden = false; $('signbox').hidden = true; return; }
    m.textContent = `Read the document, then sign at the bottom as ${v.you.role}.`;
    $('signLead').textContent = `Signing as ${v.you.role}: ${v.you.name}`;
    $('signbox').hidden = false;
    if (!pad) { $('nm').value = v.you.name; pad = SigPad($('pad'), { name: v.you.name, onClearName: () => {} }); $('nm').oninput = () => pad.setName($('nm').value); }
  }

  $('go').onclick = async () => {
    const name = $('nm').value.trim(), sig = pad?.get();
    $('err').textContent = '';
    if (name.length < 2) return $('err').textContent = 'Type your full legal name.';
    if (!sig) return $('err').textContent = 'Draw your signature, or tap Type to use your name.';
    if (!$('ok').checked) return $('err').textContent = 'Check the box to agree to sign electronically.';
    $('go').disabled = true; $('go').textContent = 'Signing…';
    const r = await api({ action: 'sign', name, sig, agree: true });
    $('go').disabled = false; $('go').textContent = 'Sign';
    if (!r.ok) return $('err').textContent = r.j.error || 'Could not sign. Try again.';
    show(r.j); scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!/^[a-f0-9]{32}$/.test(k)) { $('load').textContent = 'This signing link is not valid. Ask the sender for a new one.'; return; }
  api({ action: 'open' }).then(r => r.ok ? show(r.j) : ($('load').textContent = r.j.error || 'Could not load the document.')).catch(() => $('load').textContent = 'Network error. Refresh to try again.');
})();
