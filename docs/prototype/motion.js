// Two springs, as in Noted: touch (lively, under the finger) and glide (screens and layout)
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function spring(k, c) {
  const w = Math.sqrt(k), z = c / (2 * w), wd = w * Math.sqrt(1 - z * z), T = Math.min(1.1, 7 / (z * w)), pts = [];
  for (let i = 0; i <= 48; i++) { const t = T * i / 48; pts.push((1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t))).toFixed(4)); }
  pts[0] = 0; pts[48] = 1;
  return { duration: T * 1000, easing: `linear(${pts.join()})` };
}
const touch = spring(520, 25), glide = spring(230, 30);
document.documentElement.style.setProperty('--sp', touch.easing);
document.documentElement.style.setProperty('--soft-sp', glide.easing);

const go = (el, frames, sp = glide, more = {}) => el.animate(frames, { ...sp, fill: 'backwards', ...more, ...(calm.matches ? { duration: 1, delay: 0 } : {}) });
const tap = ms => { try { navigator.vibrate?.(ms ?? 8); } catch {} };
const wait = ms => new Promise(r => setTimeout(r, calm.matches ? 60 : ms));

// Whatever has data-k glides from where it was to where the change put it; new things pop in
function flip(root, change, scale = 1) {
  const was = new Map([...root.querySelectorAll('[data-k]')].map(e => [e.dataset.k, e.getBoundingClientRect()]));
  change();
  let n = 0;
  for (const e of root.querySelectorAll('[data-k]')) {
    const a = was.get(e.dataset.k), b = e.getBoundingClientRect();
    if (e.classList.contains('lift')) continue;
    if (!a) go(e, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], touch, { delay: 25 * n++ });
    else if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 1) go(e, [{ transform: `translate(${(a.right - b.right) / scale}px,${(a.y - b.y) / scale}px)` }, { transform: 'none' }]);
  }
}

// The dark tile behind the chosen button slides to the next one
function slide(box, on, from) {
  let u = box.querySelector(':scope>u');
  if (!on) { u?.remove(); return; }
  if (!u) { u = document.createElement('u'); box.prepend(u); }
  const t = on.querySelector('span') && box.classList.contains('nav') ? on.querySelector('span') : on;
  let x = t.offsetLeft, y = t.offsetTop;
  for (let p = t.offsetParent; p && p !== box; p = p.offsetParent) { x += p.offsetLeft; y += p.offsetTop; }
  const to = { left: x + 'px', top: y + 'px', width: t.offsetWidth + 'px', height: t.offsetHeight + 'px' };
  const old = from ?? (u.style.width ? { left: u.offsetLeft + 'px', top: u.offsetTop + 'px', width: u.offsetWidth + 'px', height: u.offsetHeight + 'px' } : null);
  Object.assign(u.style, to);
  if (old && old.left + old.top !== to.left + to.top) go(u, [old, to], touch);
  return to;
}

// Drag to reorder. Neighbours step aside with the glide spring
function sortable(box, handle, scale, done) {
  box.addEventListener('pointerdown', e => {
    const h = e.target.closest(handle), it = h?.closest('[data-k]');
    if (!it || e.button) return;
    const x0 = e.clientX, y0 = e.clientY, touchy = e.pointerType === 'touch' && !h.matches('.grip');
    let on = false, gx = 0, gy = 0, timer;
    const lift = () => { on = true; it.classList.add('lift'); tap(14); box.setPointerCapture?.(e.pointerId); go(it, [{ scale: 1 }, { scale: 1.05 }], touch, { fill: 'none' }); };
    const move = m => {
      const dx = m.clientX - x0, dy = m.clientY - y0;
      if (!on) { if (Math.hypot(dx, dy) < 6) return; if (touchy) return end(); lift(); }
      it.style.transform = `translate(${dx / scale() + gx}px,${dy / scale() + gy}px)`;
      it.style.pointerEvents = 'none';
      const over = box.getRootNode().elementsFromPoint(m.clientX, m.clientY).map(x => x.closest('[data-k]')).find(x => x && x !== it && x.parentNode === it.parentNode);
      if (over && !over.getAnimations().length) {
        const all = [...it.parentNode.children], a = it.offsetLeft, b = it.offsetTop;
        flip(it.parentNode, () => all.indexOf(it) < all.indexOf(over) ? over.after(it) : over.before(it), scale());
        gx += a - it.offsetLeft; gy += b - it.offsetTop; tap(6);
        it.style.transform = `translate(${dx / scale() + gx}px,${dy / scale() + gy}px)`;
      }
    };
    const stop = m => on && m.preventDefault();
    const end = () => {
      clearTimeout(timer); removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('touchmove', stop);
      if (!on) return;
      const t = it.style.transform; it.style.transform = it.style.pointerEvents = ''; it.classList.remove('lift');
      go(it, [{ transform: t }, { transform: 'none' }], touch); tap(10);
      addEventListener('click', c => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true }); setTimeout(() => dispatchEvent(new Event("click")), 30);
      done([...it.parentNode.children].map(x => x.dataset.k));
    };
    if (touchy) timer = setTimeout(lift, 260);
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); addEventListener('touchmove', stop, { passive: false });
  });
}
