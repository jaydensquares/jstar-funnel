# Builds an app page with the shared head, sidebar and PIN/login gate from dispo.html
import sys, re
def mk(out, title, css, h1, sub, body, script, extra_head=''):
    src = open('dispo.html').read().split('\n')
    head = '\n'.join(src[:11]).replace('<title>Dispo desk | JStar Pro</title>', f'<title>{title} | JStar Pro</title>')
    aside = '\n'.join(src[68:71])  # <aside> … </aside>
    gate = f'''  <section class="card" id="gate">
    <h1>Operator access</h1>
    <p class="sub">Enter your PIN to open {title}.</p>
    <form id="pinForm" autocomplete="off">
      <label class="f" for="pin">PIN</label>
      <input type="password" id="pin" inputmode="numeric" autocomplete="current-password" required>
      <div class="err" id="pinErr" role="alert"></div>
      <button class="btn" id="pinBtn" type="submit">Unlock</button>
    </form>
    <p class="sub" style="margin-top:12px">Have an account? <a href="/login?next=/{out[:-5]}">Log in</a></p>
  </section>'''
    common_js = '''  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const toast = m => window.JK?.toast ? window.JK.toast(m) : null;
  let pin = ''; try { pin = sessionStorage.getItem('opPin') || sessionStorage.getItem('jsPin') || ''; } catch {}
  const call = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin, ...body }) })
    .then(async r => ({ ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) })).catch(() => ({ ok: false, j: { error: 'Connection problem. Try again.' } }));
  $('pinForm').addEventListener('submit', async e => {
    e.preventDefault(); pin = $('pin').value.trim(); $('pinErr').textContent = ''; $('pinBtn').disabled = true;
    const r = await call('/api/analyze', { checkOnly: true }); $('pinBtn').disabled = false;
    if (!r.ok) { $('pinErr').textContent = 'Wrong PIN.'; return; }
    try { sessionStorage.setItem('opPin', pin); } catch {} go();
  });
  const go = () => { $('gate').hidden = true; $('appv').hidden = false; start(); };
'''
    html = f'''{head}
<style>
  .acct-only {{ display:none !important; }} body.acct .acct-only {{ display:inline !important; }} body.acct .owner-only {{ display:none !important; }}
{css}
</style>
{extra_head}
<link rel="stylesheet" href="/ui.css">
<link rel="stylesheet" href="/kit.css">
<script src="/kit.js"></script>
<script src="/acct.js"></script>
</head>
<body class="shell">
{aside}

<main class="wrap page">
  <div class="ph"><div><h1>{h1}</h1><p>{sub}</p></div></div>

{gate}

  <div id="appv" hidden>
{body}
  </div>
</main>
<script>
(() => {{
{common_js}
{script}
  if (pin) go(); else acctUnlock(go);
}})();
</script>
</body>
</html>
'''
    open(out, 'w').write(html)
