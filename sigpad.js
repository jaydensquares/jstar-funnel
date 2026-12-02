// Signature pad: draw with a finger or mouse, or type a name. SigPad(el, { name }) → { get(), clear(), setName() }
window.SigPad = function (el, opts = {}) {
  el.innerHTML = `<div class="sp-tabs" role="tablist"><button type="button" class="on" data-m="draw">Draw</button><button type="button" data-m="type">Type</button></div>
    <div class="sp-box"><canvas width="1200" height="320" aria-label="Signature area"></canvas><span class="sp-hint">Sign here</span><button type="button" class="sp-clear">Clear</button></div>`;
  if (!document.getElementById('sp-css')) {
    const s = document.createElement('style'); s.id = 'sp-css';
    s.textContent = `.sp-tabs{display:inline-flex;gap:4px;background:#f2f2f2;border-radius:9px;padding:3px;margin-bottom:8px}.sp-tabs button{border:0;background:none;font:600 13px -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#666;padding:7px 14px;border-radius:7px;cursor:pointer}.sp-tabs button.on{background:#fff;color:#111;box-shadow:0 1px 2px rgba(0,0,0,.1)}
      .sp-box{position:relative;border:1.5px dashed #bbb;border-radius:10px;background:#fff;touch-action:none}.sp-box canvas{display:block;width:100%;height:160px;cursor:crosshair}.sp-hint{position:absolute;left:16px;bottom:12px;font:12px -apple-system,sans-serif;color:#aaa;pointer-events:none;border-top:1px solid #ddd;padding-top:4px;right:16px}
      .sp-clear{position:absolute;top:8px;right:8px;border:0;background:#f2f2f2;border-radius:6px;font:600 12px -apple-system,sans-serif;padding:5px 9px;cursor:pointer;color:#333}`;
    document.head.appendChild(s);
  }
  const c = el.querySelector('canvas'), x = c.getContext('2d'), hint = el.querySelector('.sp-hint');
  let mode = 'draw', inked = false, drawing = false, last = null, name = opts.name || '';
  const pen = () => { x.lineWidth = 5; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#0b1f4d'; };
  const clear = () => { x.clearRect(0, 0, c.width, c.height); inked = false; hint.style.opacity = 1; if (mode === 'type') typed(); };
  const pos = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
  function typed() {
    x.clearRect(0, 0, c.width, c.height);
    if (!name.trim()) { inked = false; hint.style.opacity = 1; return; }
    let size = 120; x.fillStyle = '#0b1f4d';
    do { x.font = `italic ${size}px 'Snell Roundhand','Brush Script MT','Segoe Script','URW Chancery L',cursive`; size -= 6; } while (x.measureText(name).width > c.width - 80 && size > 40);
    x.textBaseline = 'middle'; x.fillText(name, 40, c.height / 2); inked = true; hint.style.opacity = 0;
  }
  c.addEventListener('pointerdown', e => { if (mode !== 'draw') return; e.preventDefault(); c.setPointerCapture(e.pointerId); drawing = true; last = pos(e); pen(); x.beginPath(); x.arc(last[0], last[1], 2.5, 0, 7); x.fillStyle = '#0b1f4d'; x.fill(); inked = true; hint.style.opacity = 0; });
  c.addEventListener('pointermove', e => { if (!drawing) return; const p = pos(e); x.beginPath(); x.moveTo(last[0], last[1]); x.lineTo(p[0], p[1]); x.stroke(); last = p; });
  const up = () => { drawing = false; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  el.querySelector('.sp-clear').onclick = () => { if (mode === 'type') { name = ''; opts.onClearName?.(); } clear(); };
  el.querySelectorAll('.sp-tabs button').forEach(b => b.onclick = () => {
    mode = b.dataset.m; el.querySelectorAll('.sp-tabs button').forEach(o => o.classList.toggle('on', o === b));
    c.style.cursor = mode === 'draw' ? 'crosshair' : 'default'; clear();
  });
  return {
    get: () => {
      if (!inked) return null;
      // Trim to the ink so it sits nicely on the signature line
      const d = x.getImageData(0, 0, c.width, c.height).data; let t = c.height, l = c.width, r = 0, bt = 0;
      for (let yy = 0; yy < c.height; yy += 2) for (let xx = 0; xx < c.width; xx += 2) if (d[(yy * c.width + xx) * 4 + 3] > 20) { if (yy < t) t = yy; if (yy > bt) bt = yy; if (xx < l) l = xx; if (xx > r) r = xx; }
      if (r <= l) return null;
      const o = document.createElement('canvas'), pad = 10; o.width = r - l + pad * 2; o.height = bt - t + pad * 2;
      o.getContext('2d').drawImage(c, l - pad, t - pad, o.width, o.height, 0, 0, o.width, o.height);
      return o.toDataURL('image/png');
    },
    clear, setName: n => { name = n || ''; if (mode === 'type') typed(); },
  };
};
