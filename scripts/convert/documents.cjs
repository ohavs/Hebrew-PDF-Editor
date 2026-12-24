// documents.cjs <how many> <folder> [seed]
// PDF files whose structure is known, all made up: paragraphs, headings, lists, tables, columns, pictures, several pages
const { chromium } = require('playwright'), fs = require('fs')
const [N, OUT] = [+process.argv[2], process.argv[3]]; let seed = +(process.argv[4] || 5) * 7919 + 3; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)], int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), many = (n, f) => Array.from({ length: n }, (_, i) => f(i))
const S = `הישיבה נפתחה בשעה עשר בבוקר והפרוטוקול הקודם אושר פה אחד|השוכר מתחייב לשמור על הדירה במצב תקין ולתקן כל נזק שנגרם באשמתו|התשלום יבוצע עד העשירי בכל חודש בהעברה בנקאית לחשבון הרשום למטה|נא לצרף צילום תעודה ואישור תושב לטופס הבקשה|העבודה תסתיים בתוך ארבעה שבועות מיום קבלת המקדמה|המשתתפים סיכמו להיפגש שוב לאחר החג כדי לאשר את התקציב|כל שינוי בהסכם ייעשה בכתב ובחתימת שני הצדדים|המוצר מגיע עם אחריות לשנה ושירות תיקונים עד בית הלקוח|הספרייה תהיה סגורה בימי שישי לרגל עבודות שיפוץ|על המבקש לענות על כל השאלות בטופס ולחתום בתחתית הדף|הוועדה דנה בפנייה והחליטה לקבל אותה באופן חלקי|תוצאות הבדיקה יישלחו אל המשפחה בדואר בתוך שבוע`.split('|')
const E = `The tenant shall keep the flat in good order and repair any damage caused|Payment is due by the tenth of each month to the account given below|Please attach a copy of your card and a proof of address to this form|The committee met on Monday and approved the budget for next year|All prices include tax and delivery within the city limits|The warranty covers parts and labour for a period of two years|Open the cover, connect the cable and wait for the green light`.split('|')
const date = () => `${int(1, 28)}/${int(1, 12)}/20${int(20, 26)}`, name = () => pick(['נועה', 'איתי', 'תמר', 'יונתן', 'מיכל']) + ' ' + pick(['לוי', 'שדה', 'רותם', 'גלעדי', 'כרמי'])
const mix = () => pick([`הזמנה מספר ${int(10000, 99999)} מיום ${date()} אושרה על ידי ${name()}`, `יש להתקין את גרסה ${int(1, 9)}.${int(0, 9)} של Windows ולהפעיל מחדש את המחשב`, `המחיר הוא ${int(100, 999)} ש"ח לפני מע"מ (${int(5, 25)}%)`, `קובץ בשם report-${int(1, 99)}.pdf נשלח אל office@example.org`])
let en = false
const say = (n, m = .25) => many(n, () => en ? pick(E) : rnd() < m ? mix() : pick(S)).join('. ') + '.', bold = s => rnd() < .35 ? (w => { const i = int(1, Math.max(1, w.length - 4)); return [...w.slice(0, i), `<b>${w.slice(i, i + 2).join(' ')}</b>`, ...w.slice(i + 2)].join(' ') })(s.split(' ')) : s
const p = (n = 3, css = '') => `<p style="${css}">${bold(say(n))}</p>`, title = n => (en ? pick(E) : pick(S)).split(' ').slice(0, n).join(' '), h = (l, css = '', n = 4) => `<h${l} style="${css}">${title(n)}</h${l}>`
const list = (tag, n) => `<${tag}>${many(n, () => `<li>${say(int(1, 2), .3)}</li>`).join('')}</${tag}>`
const goods = ['כיסא משרדי מתכוונן', 'שולחן עץ אלון', 'מנורת לד 12W', 'נייר A4 (5 חבילות)', 'כבל HDMI 2.0', 'שעת עבודה', 'הובלה והרכבה', 'מקלדת אלחוטית', 'ארון תיקים', 'טונר HP 85A'], things = ['Office chair', 'Oak table', 'LED lamp 12W', 'Paper A4', 'HDMI cable', 'Work hour', 'Delivery', 'Keyboard']
const look = () => pick(['full', 'full', 'lines', 'plain']), head = () => pick(['background:#e6e6e6', 'background:#29405e;color:#fff', '', 'border-bottom:2px solid #333'])
const goodsTable = rows => { const wide = rnd() < .5, H = en ? ['No', 'Item', ...wide ? ['Code'] : [], 'Qty', 'Price', 'Total'] : ["מס'", 'תיאור', ...wide ? ['מק"ט'] : [], 'כמות', 'מחיר', 'סה"כ']; return `<table class="${look()}" style="width:${pick([100, 100, 80])}%"><tr style="${head()}">${H.map(t => `<th>${t}</th>`).join('')}</tr>${many(rows, i => { const q = int(1, 12), v = int(15, 950); return `<tr><td>${i + 1}</td><td>${en ? pick(things) : pick(goods)}</td>${wide ? `<td dir="ltr">${pick(['AX', 'KP', 'ZT'])}-${int(100, 9999)}</td>` : ''}<td>${q}</td><td>${v}.00</td><td>${(q * v).toLocaleString('en')}.00</td></tr>` }).join('')}</table>` }
// Cells with long text, a heading over several columns, and a cell that goes down two rows
const wordsTable = rows => `<table class="full" style="width:100%"><tr style="${head()}"><th style="width:22%">${title(2)}</th><th>${title(3)}</th><th style="width:20%">${title(2)}</th></tr>${rnd() < .5 ? `<tr style="background:#eef2f7"><td colspan="3" style="text-align:center"><b>${title(4)}</b></td></tr>` : ''}${many(rows, () => `<tr><td>${title(2)}</td><td>${say(int(1, 2))}</td><td>${date()}</td></tr>`).join('')}<tr><td rowspan="2">${title(2)}</td><td>${title(5)}</td><td>${date()}</td></tr><tr><td>${title(4)}</td><td>${date()}</td></tr></table>`
const picture = (w, hh) => `<img style="display:block;margin:12px auto;width:${w}px;height:${hh}px" src="data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hh}"><rect width="100%" height="100%" fill="#dfe9e2"/><circle cx="${w / 3}" cy="${hh / 2}" r="${hh / 3}" fill="#3c8d5a"/><rect x="${w / 2}" y="${hh / 4}" width="${w / 3}" height="${hh / 2}" fill="#e2a33b"/></svg>`).toString('base64')}" data-raster="1">`
const kinds = {
  letter: () => `<p>${date()}</p><p>${en ? 'To' : 'לכבוד'}<br>${name()}<br>${en ? 'Herzl 5, Haifa' : `רחוב הגפן ${int(1, 99)}, חיפה`}</p>${h(3, 'text-align:center;text-decoration:underline', 5)}${p(1)}${p(5)}${p(4)}${p(4)}<p>${en ? 'Regards' : 'בברכה'},<br>${name()}</p>`,
  invoice: () => `${h(2, 'color:#1f3a63', 3)}<p>${date()}<br>${name()}</p>${goodsTable(int(5, 12))}<p style="text-align:${en ? 'right' : 'left'}"><b>${int(1000, 9999)}.00 ₪</b></p>${p(2)}`,
  contract: () => `${h(1, 'text-align:center', 3)}${p(2)}${many(9, i => `<h3>${i + 1}. ${title(2)}</h3>${p(3, 'text-align:justify')}${rnd() < .4 ? p(2, 'text-align:justify') : ''}`).join('')}`,
  columns: () => `${h(1, 'text-align:center')}<div style="columns:2;column-gap:34px;text-align:justify">${p(5)}${h(3, '', 3)}${p(6)}${p(5)}${h(3, '', 3)}${p(5)}</div>`,
  lists: () => `${h(2, '', 4)}${p(3)}${list('ul', 5)}${h(3, 'color:#8a2f2f', 3)}${list('ol', 6)}${p(3)}`,
  report: () => `${h(1, 'color:#1c6b4a', 4)}${p(4, 'text-align:justify')}${picture(int(240, 420), int(120, 190))}<p style="text-align:center;font-size:85%;color:#666">${title(5)}</p>${h(2, 'color:#1c6b4a', 3)}${p(4, 'text-align:justify')}${goodsTable(4)}${p(3, 'text-align:justify')}`,
  cells: () => `${h(2, 'text-align:center', 4)}${p(2)}${wordsTable(int(3, 5))}${p(2)}`,
}
const fonts = ['Liberation Sans', 'David Libre', 'Heebo', 'Frank Ruhl Libre', 'Liberation Serif', 'Rubik', 'Assistant']
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }), page = await b.newPage(), out = []
  for (let n = 0; n < N; n++) {
    const kind = Object.keys(kinds)[n % 7], font = fonts[(n * 3 + Math.floor(n / 7)) % 7], size = pick([10, 11, 12, 13]), side = int(48, 90); en = n % 5 === 4
    await page.setContent(`<html dir="${en ? 'ltr' : 'rtl'}"><style>@page{size:A4;margin:${int(50, 80)}px ${side}px} body{margin:0;font:${size}pt/${pick([1.25, 1.4, 1.6])} "${font}";color:#111} p{margin:0 0 ${pick([8, 11, 14])}px} h1,h2,h3{margin:12px 0 9px;line-height:1.25} li{margin-bottom:4px} table{border-collapse:collapse;margin:14px 0} th,td{padding:5px 8px;text-align:start;vertical-align:top} .full th,.full td{border:1px solid #777} .lines tr{border-bottom:1px solid #aaa} tr{break-inside:avoid}</style><body>${kinds[kind]()}</body></html>`)
    // Pictures as files have them, made of dots
    await page.evaluate(async () => { for (const i of document.querySelectorAll('img')) { await i.decode(); const c = document.createElement('canvas'); c.width = i.width * 2; c.height = i.height * 2; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); i.src = c.toDataURL('image/jpeg', .9); await i.decode() } })
    const blocks = await page.evaluate(() => {
      const clean = e => e.innerText.replace(/\s+/g, ' ').trim(), at = (e, k) => getComputedStyle(e)[k], out = []
      for (const e of document.querySelectorAll('p,h1,h2,h3,li,table,img')) {
        if (e.closest('table') && e.tagName !== 'TABLE') continue
        if (e.tagName === 'TABLE') { const grid = [], of = []; [...e.rows].forEach((r, i) => { let c = 0; for (const d of r.cells) { grid[i] ??= []; while (grid[i][c] !== undefined) c++; for (let y = 0; y < d.rowSpan; y++) for (let x = 0; x < d.colSpan; x++) (grid[i + y] ??= [])[c + x] = y || x ? null : clean(d); of.push([i, c, d.rowSpan, d.colSpan]) } }); out.push({ kind: 'table', rows: grid, cells: of }); continue }
        if (e.tagName === 'IMG') { out.push({ kind: 'picture', width: e.width * .75, height: e.height * .75 }); continue }
        const bolds = [...e.querySelectorAll('b')].map(clean), kind = e.tagName === 'LI' ? 'item' : e.tagName === 'P' ? 'text' : 'heading'
        for (const [i, text] of e.innerText.split('\n').map(t => t.replace(/\s+/g, ' ').trim()).entries()) if (text) out.push({ kind, text, more: i > 0, align: at(e, 'textAlign'), size: parseFloat(at(e, 'fontSize')) * .75, bold: kind === 'heading' ? [text] : bolds, color: at(e, 'color'), list: e.tagName === 'LI' ? e.parentElement.tagName : undefined })
      }
      return out
    })
    await page.pdf({ path: `${OUT}/d${n}.pdf`, preferCSSPageSize: true, printBackground: true }); out.push({ kind, font, size, en, blocks })
  }
  fs.writeFileSync(`${OUT}/truth.json`, JSON.stringify(out)); await b.close(); console.log(out.map((o, n) => `${n} ${o.kind}/${o.font}/${o.size}${o.en ? '/en' : ''}: ${o.blocks.length}`).join('\n'))
})()
