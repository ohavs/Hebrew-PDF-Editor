{
  const $ = s => document.querySelector(s), apps = {}, stage = $('#stage'), fit = $('#fit'), feat = $('#feat');
  const size = () => {
    const small = innerWidth <= 600, w = stage.clientWidth, h = stage.clientHeight;
    for (const [n, a] of Object.entries(apps)) {
      const phone = n === 'phone', full = phone && small; a.el.classList.toggle('full', full);
      const W = phone ? 390 : 1280, H = phone ? 812 : 800, k = full ? 1 : phone ? Math.min(1, (h - 40) / H) : Math.max(.6, Math.min(1.25, (w - 32) / W, (h - 32) / H));
      a.scale = k; a.el.style.width = full ? w + 'px' : ''; a.el.style.height = full ? h + 'px' : ''; a.el.style.transform = full || k === 1 ? '' : `scale(${k})`;
      if (!a.el.hidden) { fit.style.width = (full ? w : W * k) + 'px'; fit.style.height = (full ? h : H * k) + 'px'; }
    }
  };
  const route = () => {
    const n = ['phone', 'desktop', 'features'].includes(location.hash.slice(1)) ? location.hash.slice(1) : innerWidth > 1000 ? 'desktop' : 'phone';
    document.querySelectorAll('#bar a').forEach(a => a.setAttribute('aria-current', a.hash === '#' + n));
    stage.hidden = n === 'features'; feat.hidden = n !== 'features'; if (n === 'features') return;
    for (const x of ['phone', 'desktop']) $('#' + x + '-app').hidden = x !== n;
    if (!apps[n]) { const e = $('#' + n + '-app'); apps[n] = new App(e, n === 'desktop'); }
    size(); stage.scrollLeft = 0; apps[n].drawMenu(); apps[n].after();
  };
  const KEY = 'pdf-pro-choice'; let on;
  try { on = new Set(JSON.parse(localStorage.getItem(KEY))); if (!localStorage.getItem(KEY)) on = null; } catch {}
  on ??= new Set(FEATURES.flatMap(g => g[2].filter(f => f[3]).map(f => f[0])));
  $('#lists').innerHTML = FEATURES.map(g => `<h2>${g[0]}</h2>${g[1] ? `<p>${g[1]}</p>` : ''}<div class="g">${g[2].map(f => `<label><input type="checkbox" id="f-${f[0]}" ${on.has(f[0]) ? 'checked' : ''}><span><b>${f[1]}</b><small>${f[2]}</small></span></label>`).join('')}</div>`).join('');
  const count = () => $('#count').textContent = `${on.size} נבחרו`; count();
  $('#lists').addEventListener('change', e => { const k = e.target.id.slice(2); e.target.checked ? on.add(k) : on.delete(k); tap(); count(); try { localStorage.setItem(KEY, JSON.stringify([...on])); } catch {} });
  $('#copy').onclick = async e => {
    const L = FEATURES.flatMap(g => g[2]), t = 'בחרתי:\n' + L.filter(f => on.has(f[0])).map(f => '- ' + f[1]).join('\n') + '\n\nלא עכשיו:\n' + L.filter(f => !on.has(f[0])).map(f => '- ' + f[1]).join('\n');
    try { await navigator.clipboard.writeText(t); e.target.textContent = 'הועתק'; } catch { $('#manual').hidden = false; $('#manual').value = t; $('#manual').scrollIntoView({ block: 'center' }); $('#manual').select(); }
    setTimeout(() => e.target.textContent = 'העתקת הבחירה', 2000);
  };
  addEventListener('hashchange', route); addEventListener('resize', size);
  (document.fonts?.ready ?? Promise.resolve()).then(() => Object.values(apps).forEach(a => { a.drawMenu(); a.after(); }));
  route();
}
