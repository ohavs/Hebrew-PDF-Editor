// One app, two layouts: phone and desk. Same tools, same state, same motion.
class App {
  constructor(el, desk) {
    this.el = el; this.desk = desk; this.scale = 1;
    this.at = { name: 'home' }; this.back = [];
    // How often each tool finished a job. The three highest fill the blocks on the phone's home page
    this.uses = { merge: 3, unlock: 3, organize: 3 };
    this.s = { grid: true, sel: [], q: '', merge: ['lease', 'quote', 'sum'], order: 'manual', tool: {}, pw: '', why: 'pass', org: this.pagesOf('lease'), osel: [], orgDoc: 'lease', read: 'day', ed: 'lease', color: '#ffe94d', pr: { copies: 1, range: 'all', per: 1, color: true, duplex: true, margin: false, printer: 'HP LaserJet, חדר עבודה' } };
    el.innerHTML = desk ? `<div class="shell"><nav class="side" aria-label="תפריט"></nav><div class="pane"></div></div>` : `<div class="pane" style="position:absolute;inset:0 0 82px"></div><nav class="nav" aria-label="כלים" style="position:absolute;bottom:0;left:0;right:0"></nav>`;
    this.pane = el.querySelector('.pane'); this.menu = el.querySelector('nav');
    el.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) { tap(); const [f, ...a] = b.dataset.a.split(':'); this[f](...a, b); } });
    el.addEventListener('input', e => { const f = e.target.dataset.i; if (f) this[f](e.target.value); });
    this.drawMenu(); this.view = this.mount(this.screen()); this.after();
  }
  pagesOf(id) { return [...Array(doc(id).p)].map((_, i) => ({ k: 'o' + i, i, r: 0 })); }

  /* ---------- moving between screens ---------- */
  mount(html) { const v = document.createElement('div'); v.className = 'view'; v.innerHTML = html; this.pane.append(v); return v; }
  open(name, id) { this.to({ name, id }); }
  to(at, back) {
    if (!back) this.back.push(this.at);
    const deep = a => ['read', 'print'].includes(a.name), was = this.at, old = this.view;
    this.at = at; this.closeSheet(); this.el.querySelector('.toast')?.remove(); // its undo belongs to the screen we leave
    const full = deep(at);
    (full ? this.el : this.pane).append(this.view = document.createElement('div'));
    this.view.className = 'view'; this.view.style.zIndex = full ? 6 : 1; this.view.innerHTML = this.screen();
    this.drawMenu(); this.after();
    if (full || deep(was)) {
      if (back) { old.style.zIndex = 8; go(old, [{ transform: 'none' }, { transform: this.desk ? 'translateY(4%)' : 'translateX(-100%)', opacity: this.desk ? 0 : 1 }]).finished.then(() => old.remove()); go(this.view, [{ transform: this.desk ? 'scale(.985)' : 'translateX(25%)' }, { transform: 'none' }]); return; }
      const hero = this.hero; this.hero = null;
      if (hero) { go(this.view, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }); this.grow(hero); }
      else go(this.view, [{ transform: this.desk ? 'translateY(4%)' : 'translateX(-100%)', opacity: this.desk ? 0 : 1 }, { transform: 'none', opacity: 1 }]);
      setTimeout(() => old.remove(), 420);
    } else {
      go(old, [{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-out' }).finished.then(() => old.remove());
      go(this.view, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }]);
      this.view.querySelectorAll('.body>*,.t6>*,.docs>*').forEach((e, i) => i < 14 && go(e, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], glide, { delay: 18 * i }));
    }
  }
  goBack() { this.s.use = null; this.to(this.back.pop() ?? { name: 'home' }, true); }
  tab(name) { if (this.at.name !== name || this.at.id) this.to({ name }); }
  // The document's picture grows into its first page
  grow(r) {
    const p = this.view.querySelector('.cv .pg'); if (!p) return;
    const b = p.getBoundingClientRect(), k = r.width / b.width;
    go(p, [{ transform: `translate(${(r.right - b.right) / this.scale}px,${(r.top - b.top) / this.scale}px) scale(${k})`, transformOrigin: '100% 0' }, { transform: 'none', transformOrigin: '100% 0' }]);
    this.view.querySelectorAll('.vh,.vb,.ed-top,.thumbs').forEach(e => go(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }, { delay: 90 }));
  }
  redraw(motion = true) {
    const top = this.view.querySelector('.scr')?.scrollTop ?? 0;
    const f = () => { const u = this.view.querySelector('.seg>u'), from = u && { left: u.offsetLeft + 'px', top: u.offsetTop + 'px', width: u.offsetWidth + 'px', height: u.offsetHeight + 'px' }; this.view.innerHTML = this.screen(); const s = this.view.querySelector('.scr'); if (s) s.scrollTop = top; this.after(from); };
    motion ? flip(this.view, f, this.scale) : f();
  }
  after(from) {
    this.el.querySelectorAll('.seg').forEach((s, i) => slide(s, s.querySelector('[aria-pressed=true]'), i ? null : from));
    const et = this.view.querySelector('.ed-tools'); if (et) slide(et, et.querySelector('[aria-pressed=true]'));
    const S = () => this.scale, ml = this.view.querySelector('#ml'), pg = this.view.querySelector('.pages');
    if (ml) sortable(ml, '.grip', S, o => { this.s.merge = o; });
    if (pg) sortable(pg, '.op', S, o => { this.s.org = o.map(k => this.s.org.find(x => x.k === k)); this.redraw(false); });
    if (this.view.querySelector('.cv')) this.editor();
  }
  drawMenu() {
    const n = this.at.name, cur = !this.desk && ['merge', 'unlock', 'organize'].includes(n) ? 'tools' : n === 'tool' ? 'tools' : ['read', 'print'].includes(n) ? null : n;
    const items = this.desk
      ? [['home', 'המסמכים שלי', 'home'], ['starred', 'מועדפים', 'star'], 0, ['merge', 'מיזוג', 'merge'], ['unlock', 'הסרת הגנה', 'unlock'], ['organize', 'ארגון דפים', 'pages'], ['tools', 'כל הכלים', 'tools']]
      : [['home', 'בית', 'home'], ['files', 'קבצים', 'open'], ['tools', 'כלים', 'tools'], ['settings', 'הגדרות', 'gear']];
    const c = n === 'starred' ? 'starred' : cur;
    if (!this.menu.childElementCount) this.menu.innerHTML = (this.desk ? `<div class="logo">PDF Pro<span>${ic('file')}</span></div>` : '') + items.map(x => x ? `<button class="n" data-a="tab:${x[0]}" data-n="${x[0]}">${this.desk ? ic(x[2]) : `<span>${ic(x[2])}</span>`}${x[1]}</button>` : '<small>כלים</small>').join('')
      + (this.desk ? `<span class="grow"></span><button class="n" data-a="theme">${ic('moon')}מצב כהה</button><button class="n" data-a="say:מותקנת הגרסה האחרונה">${ic('down')}בדיקת עדכונים</button>` : '');
    this.menu.querySelectorAll('[data-n]').forEach(b => b.setAttribute('aria-current', b.dataset.n === c));
    slide(this.menu, this.menu.querySelector('[aria-current=true]'));
  }
  theme() { const d = getComputedStyle(this.el).colorScheme.includes('dark') && !this.el.classList.contains('light') && (this.el.classList.contains('dark') || document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme:dark)').matches)); this.el.classList.toggle('dark', !d); this.el.classList.toggle('light', d); }

  /* ---------- screens ---------- */
  screen() { const n = this.at.name; return n === 'starred' ? this.home(true) : n === 'read' ? (this.desk ? this.edDesk() : this.edPhone()) : n === 'print' ? this.printPage() : this[n](); }
  head() { return this.desk ? `<header class="top"><label class="srch">${ic('search')}<input id="q-${this.desk}" placeholder="חיפוש במסמכים ובכלים" aria-label="חיפוש" data-i="find" value="${this.s.q}"></label><span class="grow"></span><button class="pill" data-a="tab:tools">${ic('plus')}מסמך חדש</button><button class="pill dark" data-a="pick:read">${ic('open')}פתיחת קובץ</button></header>`
    : `<header class="ph">${['merge', 'unlock', 'organize', 'tool'].includes(this.at.name) ? `<button class="ib" data-a="goBack" aria-label="חזרה">${ic('back')}</button>` : ''}<div class="logo">PDF Pro<span>${ic('file')}</span></div></header>`; }
  files() { return this.head() + `<div class="scr"><div class="body"><h1>הקבצים שלי</h1><label class="srch" style="width:100%;height:52px;margin:16px 0;background:var(--card)">${ic('search')}<input id="q-files" placeholder="חיפוש בקבצים" aria-label="חיפוש בקבצים" data-i="findFile"></label><div class="stack">${DOCS.map(d => this.frow(d, this.starB(d))).join('')}</div></div></div>`; }
  findFile(q) { this.view.querySelectorAll('.f').forEach(e => e.hidden = !doc(e.dataset.k).n.includes(q)); }
  settings() { return this.head() + `<div class="scr"><div class="body"><h1>הגדרות</h1><div class="tl" style="margin-top:16px">${[['theme', 'moon', 'מצב כהה', 'החלפה בין בהיר לכהה'], ['say:מותקנת הגרסה האחרונה', 'down', 'בדיקת עדכונים', 'גם נבדק לבד בכל פתיחה'], ['say:ניהול החתימות ייפתח מכאן', 'sign', 'החתימות שלי', 'חתימה, ראשי תיבות וחותמת'], ['say:הסנכרון יוגדר מכאן', 'share', 'סנכרון עם המחשב', 'דרך Google Drive שלך']].map(x => `<button class="card" data-a="${x[0]}"><span class="tic">${ic(x[1])}</span><span class="grow"><b>${x[2]}</b><span class="m">${x[3]}</span></span></button>`).join('')}</div></div></div>`; }
  starB(d) { return `<button class="ib star ${d.star ? 'on' : ''}" data-a="fav:${d.id}" aria-label="מועדף" aria-pressed="${!!d.star}">${ic('star')}</button>`; }
  card(d) {
    const sel = this.s.sel.includes(d.id);
    return `<article class="card d ${sel ? 'sel' : ''}" data-k="${d.id}"><button class="open" data-a="show:${d.id}" aria-label="פתיחת ${d.n}"></button><div class="pv">${page(d, 0)}</div><div class="meta"><div class="grow"><b class="el">${d.n}</b><span class="m">${d.lock ? 'מוגן בסיסמה' : d.p + ' עמ׳'} · ${d.t}</span></div><button class="ib star ${d.star ? 'on' : ''}" data-a="fav:${d.id}" aria-label="מועדף" aria-pressed="${!!d.star}">${ic('star')}</button></div><button class="ck" data-a="pickDoc:${d.id}" aria-label="בחירת ${d.n}" aria-pressed="${sel}">${ic('check')}</button></article>`;
  }
  frow(d, end = '') { return `<div class="f" data-k="${d.id}"><button class="row grow" style="text-align:start" data-a="show:${d.id}"><span class="th">${page(d, 0)}</span><span class="grow"><b class="el">${d.n}</b><span class="m">${d.lock ? 'מוגן בסיסמה' : d.p + ' עמ׳'} · ${d.z} · ${d.t}</span></span></button>${end}</div>`; }
  home(star) {
    const L = DOCS.filter(d => (!star || d.star) && d.n.includes(this.s.q)), T = (id, m) => `<button class="card ${m ? 'main' : ''}" data-a="start:${id}"><span class="tic">${ic(TOOLS[id][2])}</span><span><b>${TOOLS[id][0]}</b>${this.desk && m ? `<span class="m">${TOOLS[id][1]}</span>` : ''}</span></button>`;
    if (this.desk) return this.head() + `<div class="scr"><div class="body"><div class="row"><h1 class="grow">${star ? 'מועדפים' : 'המסמכים שלי'}</h1><button class="ib ${this.s.grid ? 'on' : ''}" data-a="layout:1" aria-label="תצוגת כרטיסים" aria-pressed="${this.s.grid}">${ic('grid')}</button><button class="ib ${this.s.grid ? '' : 'on'}" data-a="layout:" aria-label="תצוגת רשימה" aria-pressed="${!this.s.grid}">${ic('list')}</button></div>
      ${star || this.s.q ? '<div style="height:18px"></div>' : `<div class="t6" style="margin-top:20px">${T('merge', 1)}${T('unlock', 1)}${T('organize', 1)}${T('sign')}${T('squeeze')}${T('toword')}</div><h2>אחרונים</h2>`}
      <div class="docs ${this.s.grid ? '' : 'list'}">${L.map(d => this.card(d)).join('') || '<p class="m">אין מסמך בשם הזה.</p>'}</div></div></div>${this.selbar()}`;
    return this.head() + `<div class="scr"><div class="body"><h1>מה פותחים היום?</h1><button class="drop" style="margin-top:16px" data-a="pick:read"><span class="tic">${ic('open')}</span><b>פתיחת PDF</b><span class="m">לקריאה, לעריכה או לחתימה</span></button>
      <div class="sec">הכלים שלך</div><div class="quick">${this.top3().map(t => T(t, 1)).join('')}</div><button class="pill" style="width:100%;margin-top:10px;min-height:50px" data-a="tab:tools">${ic('tools')}כל הכלים</button>
      <div class="sec">אחרונים</div><div class="stack">${DOCS.map(d => this.frow(d, this.starB(d))).join('')}</div></div></div>`;
  }
  selbar() { const n = this.s.sel.length; return n ? `<div class="selbar" data-k="selbar"><button class="pill mint" data-a="mergeSel" ${n < 2 ? 'disabled' : ''}>${ic('merge')}מיזוג</button><button class="pill" data-a="share">${ic('share')}שיתוף</button><button class="pill" data-a="print:${this.s.sel[0]}">${ic('print')}הדפסה</button><span class="grow"></span><b>${n === 1 ? 'מסמך אחד נבחר' : n + ' מסמכים נבחרו'}</b><button class="ib" style="background:none" data-a="clearSel" aria-label="ביטול הבחירה">${ic('x')}</button></div>` : ''; }
  find(q) { this.s.q = q; const f = this.view.querySelector('.docs'); if (!f) return this.tab('home'); const p = this.view.querySelector('input'), c = p.selectionStart; this.redraw(); const x = this.view.querySelector('input'); x.focus(); x.setSelectionRange(c, c); }
  layout(g) { this.s.grid = !!g; this.redraw(); }
  fav(id) { const d = doc(id); d.star = d.star ? 0 : 1; this.redraw(); const b = this.view.querySelector(`[data-a="fav:${id}"]`); if (b) go(b, [{ transform: 'scale(.5) rotate(-35deg)' }, { transform: 'none' }], touch); }
  pickDoc(id) { const s = this.s.sel; s.includes(id) ? s.splice(s.indexOf(id), 1) : s.push(id); this.redraw(); }
  clearSel() { this.s.sel = []; this.redraw(); }
  mergeSel() { this.s.merge = [...this.s.sel]; this.s.sel = []; this.tab('merge'); }
  show(id) {
    if (doc(id).lock) { this.tab('unlock'); return this.say('הקובץ מוגן. מסירים את ההגנה ופותחים'); }
    const p = this.view.querySelector(`[data-k="${id}"] .pg`); this.hero = p?.getBoundingClientRect(); this.s.ed = id; this.open('read', id);
  }
  start(t) { ['merge', 'unlock', 'organize'].includes(t) ? this.tab(t) : t === 'sign' ? (this.show('lease'), setTimeout(() => this.use('sign'), 500)) : this.open('tool', t); }
  frame(id, main, side, cta = VERB[id] ?? TOOLS[id][0], act = `run:${id}`, off = false) {
    const b = `<button class="cta" data-a="${act}" ${off ? 'disabled' : ''}><s></s><span>${cta}</span></button>`;
    return this.head() + `<div class="scr"><div class="body"><h1>${TOOLS[id][0]}</h1><p class="m" style="margin:6px 0 18px;font-size:15px">${TOOLS[id][1]}</p><div class="tool"><div>${main}</div><div class="side2">${side}${b}</div></div></div></div><div class="foot">${b}</div>`;
  }
  radios(key, list, now) { return `<div class="stack" role="radiogroup">${list.map((o, i) => `<button class="opt" role="radio" aria-checked="${(o[2] ?? i) == now}" data-a="choose:${key}:${o[2] ?? i}"><i></i><span class="grow"><b>${o[0]}</b><span class="m">${o[1]}</span></span></button>`).join('')}</div>`; }
  choose(key, v, b) { if (key === 'order' || key === 'why') { this.s[key] = v; if (key === 'order' && v === 'name') this.s.merge.sort((a, c) => doc(a).n.localeCompare(doc(c).n, 'he')); this.redraw(); } else { this.s.tool[key] = v; b.parentNode.querySelectorAll('.opt').forEach(x => x.setAttribute('aria-checked', x === b)); } }

  merge() {
    const L = this.s.merge.map(doc), n = L.reduce((a, d) => a + d.p, 0);
    return this.frame('merge', `<div class="stack" id="ml">${L.map(d => this.frow(d, `<button class="ib" data-a="unmerge:${d.id}" aria-label="הסרת ${d.n}">${ic('x')}</button><span class="ib grip" aria-hidden="true">${ic('grip')}</span>`)).join('')}</div><button class="drop" style="margin-top:12px;padding:18px" data-k="add" data-a="pick:merge"><b class="row">${ic('plus')}הוספת קבצים</b></button>`,
      `<b>סדר הקבצים</b>${this.radios('order', [['ידני', 'גוררים למקום הרצוי', 'manual'], ['לפי שם', 'מא׳ עד ת׳', 'name']], this.s.order)}<div class="ln"><span class="m">${L.length} קבצים</span><b>${n} עמודים</b></div>`, undefined, undefined, L.length < 2);
  }
  unmerge(id) { const at = this.s.merge.indexOf(id); this.s.merge.splice(at, 1); this.redraw(); this.say('הקובץ הוסר מהמיזוג', () => { this.s.merge.splice(at, 0, id); this.redraw(); }); }
  unlock() {
    const d = doc('bank'), free = !d.lock;
    return this.frame('unlock', `<div class="card" style="padding:22px;margin-bottom:12px"><div class="lock" id="lk"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path class="sk" d="M8 11V8a4 4 0 018 0v3" ${free ? 'transform="translate(0 -2.500)"' : ''}/><path d="M6 11h12a1.500 1.500 0 011.500 1.500v6A1.500 1.500 0 0118 20H6a1.500 1.500 0 01-1.500-1.500v-6A1.500 1.500 0 016 11z" fill="currentColor"/></svg></div></div>${this.frow(d)}`,
      `<b>מה חוסם את הקובץ?</b>${this.radios('why', [['סיסמה לפתיחה', 'צריך את הסיסמה פעם אחת', 'pass'], ['הגבלות בלבד', 'הקובץ נפתח, אבל אי אפשר להדפיס או להעתיק', 'limits']], this.s.why)}${this.s.why === 'pass' ? `<input class="t" id="pw-${this.desk}" type="text" autocomplete="off" placeholder="סיסמת הקובץ (כאן כל סיסמה מתאימה)" aria-label="סיסמת הקובץ" data-i="setPw" value="${this.s.pw}">` : ''}`, free ? 'פתיחת הקובץ' : undefined, free ? 'show:bank' : undefined);
  }
  setPw(v) { this.s.pw = v; }
  organize() {
    const o = this.s.org, d = doc(this.s.orgDoc), n = this.s.osel.length;
    return this.frame('organize', `<div class="pages">${o.map((x, j) => `<button class="op" data-k="${x.k}" data-a="opick:${x.k}" aria-pressed="${this.s.osel.includes(x.k)}" aria-label="דף ${j + 1}"><span style="display:block;rotate:${x.r}deg;scale:${x.r % 180 ? .72 : 1};transition:rotate .5s var(--sp),scale .5s var(--sp)">${x.blank ? '<span class="pg"></span>' : page(d, x.i)}</span><span style="display:block;margin-top:6px">${j + 1}</span></button>`).join('')}</div>`,
      `<div class="ln"><b>${n ? (n === 1 ? 'דף אחד נבחר' : n + ' דפים נבחרו') : 'בוחרים דפים'}</b><button class="pill" style="min-height:40px" data-a="oall">${n === o.length ? 'ביטול' : 'בחירת הכול'}</button></div><div class="acts" style="margin:0">${[['orot', 'rotate', 'סיבוב'], ['odup', 'copy', 'שכפול'], ['oblank', 'plus', 'דף ריק'], ['odel', 'trash', 'מחיקה']].map(a => `<button data-a="${a[0]}" ${n || a[0] === 'oblank' ? '' : 'disabled'}>${ic(a[1])}${a[2]}</button>`).join('')}</div><span class="m">${this.desk ? 'גוררים דף כדי להזיז אותו.' : 'לחיצה ארוכה על דף וגרירה מזיזה אותו.'}</span>`);
  }
  opick(k) { const s = this.s.osel; s.includes(k) ? s.splice(s.indexOf(k), 1) : s.push(k); this.redraw(false); }
  oall() { this.s.osel = this.s.osel.length === this.s.org.length ? [] : this.s.org.map(x => x.k); this.redraw(false); }
  orot() { const b = this.view.querySelectorAll('.op[aria-pressed=true]>span:first-child'); this.s.org.forEach(x => { if (this.s.osel.includes(x.k)) x.r += 90; }); b.forEach(e => { const x = this.s.org.find(y => y.k === e.parentNode.dataset.k); e.style.rotate = x.r + 'deg'; e.style.scale = x.r % 180 ? .72 : 1; }); }
  odup() { this.s.org = this.s.org.flatMap(x => this.s.osel.includes(x.k) ? [x, { ...x, k: 'c' + Math.random() }] : [x]); this.s.osel = []; this.redraw(); this.say('הדפים שוכפלו'); }
  oblank() { this.s.org.push({ k: 'b' + Math.random(), blank: 1, r: 0 }); this.redraw(); this.view.querySelector('.op:last-child').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'center' }); }
  odel() { const was = [...this.s.org]; const n = this.s.osel.length; if (n === was.length) return this.say('חייב להישאר לפחות דף אחד'); this.s.org = was.filter(x => !this.s.osel.includes(x.k)); this.s.osel = []; this.redraw(); this.say(n === 1 ? 'הדף נמחק' : n + ' דפים נמחקו', () => { this.s.org = was; this.redraw(); }); }
  tools() { return this.head() + `<div class="scr"><div class="body"><h1>כל הכלים</h1>${GROUPS.map(g => `<div class="${this.desk ? '' : 'sec'}">${this.desk ? `<h2>${g[0]}</h2>` : g[0]}</div><div class="tl" style="grid-template-columns:repeat(${this.desk ? 3 : 1},minmax(0,1fr))">${g[1].map(t => `<button class="card" data-a="start:${t}"><span class="tic ${['merge', 'unlock', 'organize'].includes(t) ? 'mint' : ''}">${ic(TOOLS[t][2])}</span><span class="grow"><b>${TOOLS[t][0]}</b><span class="m">${TOOLS[t][1]}</span></span></button>`).join('')}</div>`).join('')}</div></div>`; }
  tool() { const id = this.at.id, o = OPTS[id]; return this.frame(id, `<div class="stack">${this.frow(doc('lease'))}</div><button class="drop" style="margin-top:12px;padding:18px" data-a="pick:read"><b class="row">${ic('open')}החלפת הקובץ</b></button>`, o ? `<b>${id === 'squeeze' ? 'כמה להקטין?' : 'איך?'}</b>${this.radios(id, o, this.s.tool[id] ?? (id === 'squeeze' ? 1 : 0))}` : ''); }

  // The button fills while working, then the result comes up
  top3() { return Object.keys(TOOLS).sort((a, b) => (this.uses[b] ?? 0) - (this.uses[a] ?? 0)).slice(0, 3); }
  async run(id, b) {
    if (id === 'unlock' && this.s.why === 'pass' && !this.s.pw) { const i = this.view.querySelector('input.t'); tap(30); i.focus(); return go(i, [0, -9, 8, -5, 3, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: 'ease-out' }); }
    const all = this.view.querySelectorAll('.cta'); all.forEach(c => { c.style.pointerEvents = 'none'; c.querySelector('span').textContent = 'רגע…'; c.querySelector('s').animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: calm.matches ? 60 : 850, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }); });
    if (id === 'merge') { const f = [...this.view.querySelectorAll('#ml .f')], t = f[0].getBoundingClientRect(); f.forEach((e, i) => { const r = e.getBoundingClientRect(); e.style.zIndex = 9 - i; e.style.position = 'relative'; go(e, [{ transform: 'none' }, { transform: `translateY(${(t.y - r.y) / this.scale + i * 7}px) scale(${1 - i * .035})` }], glide, { fill: 'both', delay: 120 + i * 60 }); }); }
    await wait(850); tap(18); this.uses[id] = (this.uses[id] ?? 0) + 1;
    if (id === 'unlock') { doc('bank').lock = 0; const k = this.view.querySelector('.sk'); go(k, [{ transform: 'none' }, { transform: 'translateY(-2.5px)' }], touch, { fill: 'forwards' }); go(this.view.querySelector('#lk'), [{ transform: 'scale(.86)' }, { transform: 'none' }], touch); await wait(480); }
    this.redraw(false);
    const R = { merge: ['הקבצים מוזגו', 'מסמך ממוזג.pdf', `${this.s.merge.reduce((a, x) => a + doc(x).p, 0)} עמודים`], unlock: ['ההגנה הוסרה', 'דף חשבון נובמבר.pdf', 'אפשר לפתוח, להדפיס ולהעתיק'], organize: ['הסדר החדש נשמר', doc(this.s.orgDoc).n, `${this.s.org.length} עמודים`], squeeze: ['הקובץ נדחס', 'חוזה שכירות.pdf', '1.2MB ← 410KB (מספרים לדוגמה)'] }[id] ?? ['מוכן', 'חוזה שכירות.pdf', TOOLS[id][0]];
    const D = { unlock: 'bank', merge: this.s.merge[0] }[id] ?? 'lease';
    this.sheet(`<div class="done"><div class="o"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="${I.check}"/></svg></div><h2>${R[0]}</h2><b>${R[1]}</b><span class="m">${R[2]}</span></div><button class="cta" data-a="show:${D}"><span>פתיחה</span></button><div class="row"><button class="pill grow" data-a="share">${ic('share')}שיתוף</button><button class="pill grow" data-a="print:${D}">${ic('print')}הדפסה</button></div>`);
    const o = this.el.querySelector('.done .o'); go(o, [{ transform: 'scale(.3)' }, { transform: 'none' }], touch, { delay: 80 }); go(o.querySelector('path'), [{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }], { duration: 380, easing: 'cubic-bezier(.23,1,.32,1)' }, { delay: 240 });
  }

  /* ---------- reader and editor ---------- */
  cv() {
    const d = doc(this.s.ed);
    if (this.s.read === 'flow') return `<div class="cv" data-read="flow"><article class="flow" style="font-size:19px"><h1>${d.n.replace('.pdf', '')}</h1>${[...Array(d.p)].map((_, i) => inner(d, i).replace(/<div class="no">.*?<\/div>/, '').replace(/<h1>.*?<\/h1>/, '').replace(/style="[^"]*"/g, '')).join('')}</article></div>`;
    return `<div class="cv" data-read="${this.s.read}" data-tool="${this.s.use ?? ''}">${[...Array(d.p)].map((_, i) => page(d, i, '<svg class="ink" viewBox="0 0 600 848"></svg>')).join('')}</div>`;
  }
  ctx() {
    // Functions, as each colour row also picks the tool's own colour
    const T = { mark: () => `לוחצים על שורה כדי לסמן ${this.sw(['#ffe94d', '#b9f5ad', '#ffc2d1', '#bfe3ff'])}`, text: () => `<select class="pill" style="min-height:40px" aria-label="גופן"><option>Heebo</option><option>David Libre</option><option>Frank Ruhl</option></select><select class="pill" style="min-height:40px" aria-label="גודל"><option>14</option><option>18</option><option>24</option></select><b class="ib" style="font-size:18px">B</b><span class="hint">לוחצים על הדף וכותבים</span>`, pen: () => `מציירים על הדף ${this.sw(['#111111', '#1d4ed8', '#c81e1e', '#2f8a25'])}`, redact: () => 'לוחצים על שורה כדי למחוק אותה מהקובץ, כולל הטקסט שמתחת', sign: () => 'גוררים את החתימה למקום' };
    return `<span class="row">${T[this.s.use]?.() ?? 'בוחרים כלי, או פשוט קוראים'}</span>`;
  }
  sw(c) { if (!c.includes(this.s.color)) this.s.color = c[0]; return `<span class="row" style="gap:8px">${c.map(x => `<button class="sw" style="background:${x}" data-a="setColor:${x}" aria-label="צבע" aria-pressed="${x === this.s.color}"></button>`).join('')}</span>`; }
  setColor(c, b) { this.s.color = c; b.parentNode.querySelectorAll('.sw').forEach(x => x.setAttribute('aria-pressed', x === b)); go(b, [{ transform: 'scale(.7)' }, { transform: 'none' }], touch); }
  tbtn(id, l, i) { return `<button class="k" data-a="use:${id}" aria-pressed="${this.s.use === id}">${ic(i)}${l}</button>`; }
  edDesk() {
    const d = doc(this.s.ed), o = DOCS.filter(x => !x.lock && x.id !== d.id).slice(0, 2);
    return `<div class="ed-top"><div class="tabs"><button class="ib" data-a="goBack" aria-label="חזרה למסמכים">${ic('home')}</button><div class="tab on"><span class="el">${d.n}</span><button class="ib" data-a="goBack" aria-label="סגירת הלשונית">${ic('x')}</button></div>${o.map(x => `<button class="tab" data-a="swap:${x.id}"><span class="el">${x.n}</span></button>`).join('')}<span class="grow"></span><button class="ib" data-a="undo" aria-label="ביטול">${ic('undo')}</button><button class="pill" style="min-height:40px" data-a="print:${d.id}">${ic('print')}הדפסה</button><button class="pill dark" style="min-height:40px" data-a="save">${ic('down')}שמירה</button></div>
      <div class="ed-tools">${this.tbtn('read', 'קריאה', 'cursor')}<hr>${this.tbtn('text', 'טקסט', 'text')}${this.tbtn('sign', 'חתימה', 'sign')}${this.tbtn('mark', 'סימון', 'mark')}${this.tbtn('pen', 'עט', 'pen')}${this.tbtn('redact', 'השחרה', 'redact')}<hr><button class="k" data-a="say:הוספת תמונה תיפתח מכאן">${ic('image')}תמונה</button><button class="k" data-a="say:הוספת הערה תיפתח מכאן">${ic('note')}הערה</button><button class="k" data-a="say:מילוי טופס ייפתח מכאן">${ic('form')}טופס</button><button class="k" data-a="tab:organize">${ic('pages')}דפים</button><span class="grow"></span><button class="k" data-a="viewSheet">${ic('eye')}תצוגה</button><button class="k" data-a="say:חיפוש בתוך המסמך ייפתח מכאן">${ic('search')}חיפוש</button></div><div class="ctx">${this.ctx()}</div></div>
      <div class="ed"><aside class="thumbs" aria-label="דפים">${[...Array(d.p)].map((_, i) => `<button data-a="jump:${i}" aria-current="${!i}">${page(d, i)}${i + 1}</button>`).join('')}</aside>${this.cv()}<div class="pno"></div></div>`;
  }
  edPhone() {
    const d = doc(this.s.ed);
    return `<div class="ed">${this.cv()}<div class="pno"></div><header class="ph vh"><button class="ib" data-a="goBack" aria-label="חזרה">${ic('back')}</button><b class="el grow">${d.n}</b><button class="ib" data-a="undo" aria-label="ביטול">${ic('undo')}</button><button class="ib" data-a="viewSheet" aria-label="תצוגת קריאה">${ic('eye')}</button><button class="ib" data-a="moreSheet" aria-label="עוד">${ic('more')}</button></header>
      <div class="nav vb" style="flex-direction:column;padding-bottom:12px"><div class="ctx" style="border:0;height:auto;min-height:44px;padding:0 8px" ${this.s.use && this.s.use !== 'read' ? '' : 'hidden'}>${this.ctx()}</div><div style="display:flex">${[['sign', 'חתימה', 'sign'], ['text', 'טקסט', 'text'], ['mark', 'סימון', 'mark'], ['pen', 'עט', 'pen'], ['redact', 'השחרה', 'redact']].map(t => `<button data-a="use:${t[0]}" data-n="${t[0]}" aria-current="${this.s.use === t[0]}"><span>${ic(t[2])}</span>${t[1]}</button>`).join('')}</div></div></div>`;
  }
  editor() {
    const cv = this.view.querySelector('.cv'), no = this.view.querySelector('.pno'), v = this.view, d = doc(this.s.ed); this.did = []; let last = 0, cur = -1;
    const mark = () => {
      const P = [...cv.querySelectorAll('.pg')], y = cv.scrollTop + cv.clientHeight / 3; let i = P.findIndex(p => p.offsetTop - cv.offsetTop + p.offsetHeight > y); if (i < 0) i = P.length - 1;
      if (P.length && i !== cur) { cur = i; no.textContent = `${i + 1} מתוך ${d.p}`; v.querySelectorAll('.thumbs button').forEach((b, j) => b.setAttribute('aria-current', j === i)); }
    };
    no.hidden = this.s.read === 'flow'; mark();
    cv.addEventListener('scroll', () => { mark(); const y = cv.scrollTop; if (!this.desk && Math.abs(y - last) > 8) { v.classList.toggle('quiet', y > last && y > 60 && !this.s.use); last = y; } }, { passive: true });
    cv.addEventListener('click', e => {
      const pg = e.target.closest('.pg'), u = this.s.use, line = e.target.closest('.sh p,.sh td')?.querySelector('.hl');
      if (!u || u === 'read') { if (!this.desk && !e.target.closest('a')) v.classList.toggle('quiet'); return; }
      if (!pg) return;
      if (u === 'mark' && line) { const was = line.classList.contains('on'); line.style.backgroundImage = `linear-gradient(${this.s.color},${this.s.color})`; line.classList.toggle('on'); tap(); this.did.push(() => line.classList.toggle('on', was)); }
      if (u === 'redact' && line) { const b = pg.getBoundingClientRect(); [...line.getClientRects()].forEach((r, i) => { const x = document.createElement('i'); x.className = 'blk'; Object.assign(x.style, { left: (r.left - b.left) / b.width * 100 + '%', top: (r.top - b.top) / b.height * 100 + '%', width: r.width / b.width * 100 + '%', height: r.height / b.height * 100 + '%' }); pg.append(x); go(x, [{ transform: 'scaleX(0)' }, { transform: 'none' }], glide, { delay: i * 70 }); this.did.push(() => x.remove()); }); tap(12); }
      if (u === 'text' && !e.target.closest('.tb')) { const b = pg.getBoundingClientRect(), t = document.createElement('div'); t.className = 'tb'; t.contentEditable = true; t.dir = 'rtl'; t.setAttribute('role', 'textbox'); t.setAttribute('aria-label', 'טקסט חדש'); t.style.right = (b.right - e.clientX) / b.width * 100 + '%'; t.style.top = (e.clientY - b.top) / b.height * 100 - 2 + '%'; pg.append(t); t.focus(); go(t, [{ transform: 'scale(.6)' }, { transform: 'none' }], touch); t.addEventListener('blur', () => t.textContent.trim() || t.remove()); this.did.push(() => t.remove()); }
    });
    cv.addEventListener('pointerdown', e => {
      const pg = e.target.closest('.pg'); if (this.s.use !== 'pen' || !pg) return;
      const b = pg.getBoundingClientRect(), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'), xy = m => `${((m.clientX - b.left) / b.width * 600).toFixed(1)} ${((m.clientY - b.top) / b.height * 848).toFixed(1)}`; let q = 'M' + xy(e);
      p.setAttribute('stroke', this.s.color); p.setAttribute('stroke-width', 4); pg.querySelector('.ink').append(p); p.setAttribute('d', q + 'l.1 0');
      const mv = m => { for (const c of m.getCoalescedEvents?.() ?? [m]) q += 'L' + xy(c); p.setAttribute('d', q); }, up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); this.did.push(() => p.remove()); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    });
  }
  use(t) {
    if (this.at.name !== 'read') return;
    if (this.s.read === 'flow') { this.s.read = 'day'; this.redraw(false); }
    if (t === 'read' || t === this.s.use) t = null;
    this.s.use = t; const v = this.view; v.querySelector('.cv').dataset.tool = t ?? '';
    v.querySelectorAll('[data-a^="use:"]').forEach(b => { const on = b.dataset.a === 'use:' + (t ?? 'read'); b.setAttribute(this.desk ? 'aria-pressed' : 'aria-current', on); });
    const c = v.querySelector('.ctx'); c.innerHTML = this.ctx(); if (!this.desk) c.hidden = !t; go(c, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }]);
    if (this.desk) { const e = v.querySelector('.ed-tools'); slide(e, e.querySelector('[aria-pressed=true]')); } else { const n = v.querySelector('.vb'); slide(n, n.querySelector('[aria-current=true]')); v.classList.remove('quiet'); }
    if (t === 'sign') this.signSheet();
  }
  signSheet() { this.sheet(`<h2>החתימות שלך</h2><button class="sig2" data-a="placeSig" aria-label="הוספת החתימה למסמך"><svg class="i" viewBox="0 0 92 52" style="height:auto;stroke-width:2.200" aria-hidden="true"><path d="${SIG}"/></svg></button><button class="pill" data-a="say:ציור חתימה חדשה ייפתח מכאן">${ic('plus')}חתימה חדשה</button>`); }
  placeSig() {
    this.closeSheet(); const cv = this.view.querySelector('.cv'), P = [...cv.querySelectorAll('.pg')], pg = P.find(p => p.offsetTop - cv.offsetTop + p.offsetHeight > cv.scrollTop + cv.clientHeight / 3) ?? P[0], s = document.createElement('div');
    s.className = 'sig'; s.style.left = '14%'; const vis = (cv.scrollTop + cv.clientHeight * .5 - (pg.offsetTop - cv.offsetTop)) / pg.offsetHeight * 100; s.style.top = Math.max(8, Math.min(86, vis)) + '%';
    s.innerHTML = `<svg class="i" viewBox="0 0 92 52" style="height:auto;stroke-width:2.200" role="img" aria-label="חתימה"><path pathLength="1" d="${SIG}"/></svg>`; pg.append(s); go(s.querySelector('path'), [{ strokeDasharray: 1, strokeDashoffset: 1 }, { strokeDasharray: 1, strokeDashoffset: 0 }], { duration: 900, easing: 'ease-in-out' }, { delay: 180 }); this.did.push(() => s.remove());
    s.addEventListener('pointerdown', e => { e.preventDefault(); s.setPointerCapture(e.pointerId); const b = pg.getBoundingClientRect(), l = parseFloat(s.style.left), t = parseFloat(s.style.top), x = e.clientX, y = e.clientY; tap(); s.onpointermove = m => { s.style.left = l + (m.clientX - x) / b.width * 100 + '%'; s.style.top = t + (m.clientY - y) / b.height * 100 + '%'; }; s.onpointerup = s.onpointercancel = () => s.onpointermove = null; });
  }
  undo() { const f = this.did?.pop(); f ? f() : this.say('אין מה לבטל'); }
  save() { this.say('נשמר בתיקיית ההורדות'); }
  jump(i) { this.view.querySelectorAll('.cv .pg')[i]?.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' }); }
  swap(id) { this.s.ed = id; this.s.use = null; this.redraw(false); go(this.view.querySelector('.cv'), [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }]); }
  viewSheet() { this.sheet(`<h2>איך לקרוא?</h2>${this.radios('x', [['רגיל', 'הדף כמו שהוא', 'day'], ['לילה', 'רקע כהה, נוח בחושך', 'night'], ['חם', 'גוון נייר, נוח לקריאה ארוכה', 'sepia'], ['טקסט בלבד', 'אותיות גדולות שמסתדרות לרוחב המסך', 'flow']], this.s.read).replaceAll('choose:x:', 'setRead:')}`); }
  setRead(m) { this.closeSheet(); this.s.read = m; if (m === 'flow') this.s.use = null; this.redraw(false); go(this.view.querySelector('.cv'), [{ opacity: .3 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' }); }
  moreSheet() { const d = this.s.ed; this.sheet(`<h2>${doc(d).n}</h2><div class="tl">${[['print:' + d, 'print', 'הדפסה'], ['share', 'share', 'שיתוף'], ['save', 'down', 'שמירה להורדות'], ['tab:organize', 'pages', 'ארגון דפים'], ['say:חיפוש בתוך המסמך ייפתח מכאן', 'search', 'חיפוש במסמך'], ['say:מילוי טופס ייפתח מכאן', 'form', 'מילוי טופס']].map(x => `<button class="card" data-a="${x[0]}"><span class="tic">${ic(x[1])}</span><b>${x[2]}</b></button>`).join('')}</div>`); }

  /* ---------- printing ---------- */
  print(id) { this.s.ed = typeof id === 'string' ? id : this.s.ed; this.s.pr.range = 'all'; this.open('print'); }
  prPages() { const n = doc(this.s.ed).p, r = this.s.pr.range; return [...Array(n).keys()].filter(i => r === 'all' || (r === 'first' ? i === 0 : r === 'odd' ? i % 2 === 0 : i % 2)); }
  papers() { const p = this.s.pr, d = doc(this.s.ed), L = this.prPages(), out = []; for (let i = 0; i < L.length; i += p.per) out.push(`<div class="paper n${p.per} ${p.margin ? 'mar' : ''}" data-k="s${i / p.per}">${L.slice(i, i + p.per).map(x => page(d, x)).join('')}</div>`); return out.join(''); }
  prSum() { const p = this.s.pr, n = this.prPages().length, f = Math.ceil(Math.ceil(n / p.per) / (p.duplex ? 2 : 1)) * p.copies; return f === 1 ? 'דף נייר אחד' : `${f} דפי נייר`; }
  printPage() {
    const p = this.s.pr, seg = (k, L) => `<div class="seg">${L.map(x => `<button data-a="pr:${k}:${x[0]}" data-g="${k}" aria-pressed="${String(p[k]) === String(x[0])}">${x[1]}</button>`).join('')}</div>`, tg = (k, l) => `<div class="ln"><b>${l}</b><button class="tg" role="switch" aria-label="${l}" aria-checked="${p[k]}" data-a="prT:${k}"></button></div>`;
    return `<header class="ph" ${this.desk ? 'style="border-radius:0;height:64px"' : ''}><button class="ib" data-a="goBack" aria-label="חזרה">${ic('back')}</button><b style="font-size:19px">הדפסה</b><span class="m el grow">${doc(this.s.ed).n}</span></header>
      <div class="pr"><div class="prs">${this.desk ? `<label class="stack" style="gap:6px"><b>מדפסת</b><select class="pill" aria-label="מדפסת"><option>HP LaserJet, חדר עבודה</option><option>Canon, סלון</option><option>שמירה כ-PDF</option></select></label>` : ''}
      <div class="ln"><b>עותקים</b><div class="step"><button class="ib" data-a="prN:-1" aria-label="פחות">${ic('minus')}</button><output>${p.copies}</output><button class="ib" data-a="prN:1" aria-label="עוד">${ic('plus')}</button></div></div>
      <div class="stack" style="gap:7px"><b>דפים</b>${seg('range', [['all', 'הכול'], ['first', 'ראשון'], ['odd', 'אי-זוגיים'], ['even', 'זוגיים']])}</div>
      <div class="stack" style="gap:7px"><b>עמודים על כל דף</b>${seg('per', [[1, '1'], [2, '2'], [4, '4']])}</div>
      <div class="stack" style="gap:7px"><b>צבע</b>${seg('color', [[true, 'צבעוני'], [false, 'שחור-לבן']])}</div>
      ${tg('duplex', 'משני צידי הנייר')}${tg('margin', 'שוליים רחבים')}<span class="grow"></span><div class="prend"><div class="ln"><span class="m">סך הכול</span><b class="sum">${this.prSum()}</b></div><button class="cta" style="flex:none" data-a="doPrint"><s></s><span>${this.desk ? 'הדפסה' : 'המשך לבחירת מדפסת'}</span></button></div></div><div class="prev ${p.color ? '' : 'bw'}" ${this.desk ? '' : 'style="order:-1"'}>${this.papers()}</div></div>`;
  }
  prSync() { const o = this.view.querySelector('.sum'), t = this.prSum(); if (o.textContent !== t) { o.textContent = t; go(o, [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], touch); } }
  pr(k, v, b) {
    this.s.pr[k] = v === 'true' ? true : v === 'false' ? false : k === 'per' ? +v : v; const g = b.parentNode; g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); slide(g, b);
    const box = this.view.querySelector('.prev'); if (k === 'color') box.classList.toggle('bw', !this.s.pr.color); else flip(box, () => box.innerHTML = this.papers(), this.scale); this.prSync();
  }
  prT(k, b) { this.s.pr[k] = !this.s.pr[k]; b.setAttribute('aria-checked', this.s.pr[k]); if (k === 'margin') this.view.querySelectorAll('.paper').forEach(x => x.classList.toggle('mar', this.s.pr.margin)); this.prSync(); }
  prN(n) { const p = this.s.pr, was = p.copies; p.copies = Math.max(1, Math.min(99, was + +n)); const o = this.view.querySelector('output'); if (was === p.copies) return go(o, [0, -5, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 220, easing: 'ease-out' }); o.textContent = p.copies; go(o, [{ transform: `translateY(${-14 * n}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], touch); this.prSync(); }
  async doPrint(b) {
    if (!this.desk) return this.say('כאן נפתח מסך המדפסות של אנדרואיד');
    b.style.pointerEvents = 'none'; b.querySelector('span').textContent = 'שולח למדפסת…'; go(b.querySelector('s'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 1000, easing: 'ease-in-out' });
    [...this.view.querySelectorAll('.paper')].slice(0, 6).forEach((e, i) => go(e, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-40px) scale(.96)', opacity: 1, offset: .3 }, { transform: 'translateY(760px)', opacity: 0 }], { duration: 760, easing: 'cubic-bezier(.5,0,.7,.4)' }, { delay: i * 90, fill: 'both' }));
    await wait(1250); tap(18); this.goBack(); this.say('נשלח למדפסת');
  }

  /* ---------- sheets and messages ---------- */
  pick(then) {
    const L = DOCS.filter(d => then !== 'merge' || (!this.s.merge.includes(d.id) && !d.lock));
    this.sheet(`<h2>${then === 'merge' ? 'מה להוסיף?' : 'פתיחת קובץ'}</h2>${L.length ? '' : '<p>כל המסמכים כבר במיזוג.</p>'}<div class="stack">${L.map(d => this.frow(d).replace('show:', then === 'merge' ? 'addTo:' : 'show:').replace(/data-k="[^"]*"/, '')).join('')}</div><button class="pill" data-a="say:כאן נפתח חלון הקבצים של המכשיר">${ic('open')}עיון בקבצים במכשיר</button>`);
  }
  addTo(id) { this.s.merge.push(id); this.closeSheet(); this.redraw(); }
  share() { this.closeSheet(); this.say('כאן נפתח מסך השיתוף של המכשיר'); }
  sheet(html) {
    this.closeSheet(true); const s = document.createElement('div'), p = document.createElement('div'); s.className = 'scrim'; p.className = 'sheet'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.tabIndex = -1;
    p.innerHTML = `<div class="grab"></div>${html}`; this.el.append(s, p); this.sh = [s, p]; p.focus({ preventScroll: true });
    s.onclick = () => this.closeSheet(); p.onkeydown = e => e.key === 'Escape' && this.closeSheet();
    go(s, [{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }); go(p, this.desk ? [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: 'translateY(100%)' }, { transform: 'none' }], this.desk ? touch : glide);
    const g = p.firstChild; g.onpointerdown = e => { g.setPointerCapture(e.pointerId); const y = e.clientY; let d = 0; g.onpointermove = m => { d = Math.max(0, (m.clientY - y) / this.scale); p.style.transform = `translateY(${d}px)`; s.style.opacity = 1 - d / 700; }; g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; if (d > 90) return this.closeSheet(false, d); p.style.transform = ''; s.style.opacity = ''; if (d) go(p, [{ transform: `translateY(${d}px)` }, { transform: 'none' }], touch); }; };
  }
  closeSheet(now, from = 0) {
    if (!this.sh) return; const [s, p] = this.sh; this.sh = null; s.style.pointerEvents = p.style.pointerEvents = 'none';
    if (now) { s.remove(); p.remove(); return; }
    go(s, [{ opacity: s.style.opacity || 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out' }).finished.then(() => s.remove());
    go(p, this.desk ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }] : [{ transform: `translateY(${from}px)` }, { transform: 'translateY(100%)' }], this.desk ? { duration: 150, easing: 'ease-out' } : { duration: 260, easing: 'cubic-bezier(.4,0,.6,1)' }, { fill: 'both' }).finished.then(() => p.remove());
  }
  say(text, undo) {
    this.el.querySelector('.toast')?.remove(); clearTimeout(this.tt); const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = text;
    if (typeof undo === 'function') { const b = document.createElement('button'); b.textContent = 'ביטול'; b.onclick = () => { undo(); bye(); }; t.append(b); }
    const bye = () => go(t, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(16px)' }], { duration: 170, easing: 'ease-in' }, { fill: 'both' }).finished.then(() => t.remove());
    this.el.append(t); go(t, [{ opacity: 0, transform: `translateY(${this.desk ? 30 : -30}px) scale(.9)` }, { opacity: 1, transform: 'none' }], touch); this.tt = setTimeout(bye, 3200);
  }
}
