// Sheets of all kinds, drawn by the browser: letters, forms, invoices, tables, articles, plans, receipts, notes
const LAB = (process.env.SCAN_LAB ?? 'scan-lab').replace(/\/*$/, '/')
import { createRequire } from 'node:module'; import fs from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const part = +process.argv[2], of = +process.argv[3], total = +process.argv[4]
let s = 1000 + part * 7919; const R = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296, I = (a, b) => a + Math.floor(R() * (b - a + 1)), P = a => a[I(0, a.length - 1)]
const HE = 'של על את עם זה לא גם או כי אם יש הוא היא אנחנו לפי בין אחר כל עבודה חשבון מסמך תאריך שם כתובת לקוח מספר סכום תשלום הסכם שירות חברה בעמ דירה שוכר משכיר קומה תוכנית חתך מבנה קיר פתח מפלס רחוב עיר תל אביב ירושלים חיפה מכתב הנדון בקשה אישור רישיון ועדה מקומית תכנון בנייה חודש שנה ראשון שני שלישי סעיף תנאי התחייבות הצהרה חתימה פרטים טלפון דואר מבוטח פוליסה ביטוח רופא בדיקה תוצאות מרפאה תלמיד ציון בית ספר קורס שיעור מבחן שאלה תשובה טבלה נתונים מוצר כמות מחיר סהכ מעמ הנחה'.split(' ')
const EN = 'the of and to in is that for with as on by from this which are be at or an report data system method results figure table section model value design service agreement party date amount invoice order customer address total number signature company office project plan level wall opening scale drawing sheet north'.split(' ')
let he = true; const w = n => Array.from({ length: n }, () => R() < .07 ? I(1, 9999) : P(he ? HE : EN)).join(' ')
const FONTS = ['Heebo', 'Frank Ruhl Libre', 'David Libre', 'Assistant', 'Roboto', 'Merriweather', 'DejaVu Sans', 'Liberation Serif', 'Liberation Mono'], HAND = ['Gveret Levin', 'Playpen Sans Hebrew', 'Caveat']
const BG = fs.readdirSync(LAB + 'oi/bg'), img = () => `file://${LAB}oi/bg/${P(BG)}`
const para = (n = I(1, 6)) => Array.from({ length: n }, () => `<p style="margin:${I(4, 14)}px 0">${w(I(15, 90))}</p>`).join('')
const tbl = (r = I(4, 26), c = I(2, 8)) => `<table style="width:100%;border-collapse:collapse;font-size:${I(9, 13)}px">${Array.from({ length: r }, (_, i) => `<tr${i ? '' : ` style="background:${P(['#eee', '#fff', '#234', '#cde'])};color:${P(['#000', '#789'])}"`}>${Array.from({ length: c }, () => `<td style="border:${P([1, 1, 0])}px solid #555;padding:${I(2, 7)}px">${R() < .5 ? I(1, 99999) : w(I(1, 3))}</td>`).join('')}</tr>`).join('')}</table>`
const pic = (h = I(80, 320)) => `<img src="${img()}" style="width:${I(40, 100)}%;height:${h}px;object-fit:cover;margin:6px 0">`
const box = () => `<div style="border:${I(1, 3)}px solid #333;padding:10px;margin:10px 0">${w(I(6, 30))}</div>`
const KIND = {
  letter: () => `<div style="font-weight:700;font-size:${I(16, 34)}px;color:${P(['#000', '#135', '#811', '#163'])}">${w(I(1, 4))}</div><hr><div style="text-align:${P(['left', 'right'])}">${w(3)}</div><h3>${w(I(2, 6))}</h3>${para()}<div style="margin-top:40px">${w(2)}</div>`,
  form: () => `<h2 style="text-align:center">${w(3)}</h2>` + Array.from({ length: I(8, 20) }, () => `<div style="display:flex;gap:8px;margin:9px 0"><span>${w(I(1, 3))}</span><span style="flex:1;border-bottom:1px solid #333"></span>${R() < .3 ? '<span style="width:14px;height:14px;border:1px solid"></span>' : ''}</div>`).join('') + (R() < .5 ? box() : ''),
  table: () => `<h3>${w(3)}</h3>${tbl(I(15, 45))}${para(1)}`,
  article: () => `<h1 style="font-size:${I(20, 40)}px;margin:6px 0">${w(I(3, 8))}</h1><div style="columns:${I(1, 3)};column-gap:18px;font-size:${I(9, 13)}px;text-align:justify">${para()}${R() < .6 ? pic(I(80, 200)) : ''}${para(I(4, 10))}${tbl(5, 3)}${para(5)}</div>`,
  magazine: () => `<div style="position:absolute;inset:0;background:${P(['#fff', '#fdf6e3', `hsl(${I(0, 360)} 60% ${I(20, 92)}%)`])};padding:30px">${pic(I(250, 600))}<h1 style="font-size:${I(30, 70)}px;margin:4px 0;line-height:1">${w(I(2, 5))}</h1><div style="columns:2">${para(3)}</div></div>`,
  invoice: () => `<div style="display:flex;justify-content:space-between"><b style="font-size:24px">${w(2)}</b><span>${w(3)}<br>${I(1, 99999)}</span></div>${box()}${tbl(I(4, 14), 5)}<h2 style="text-align:${P(['left', 'right'])}">${w(1)} ${I(10, 9999)}.${I(10, 99)}</h2>${R() < .5 ? para(1) : ''}`,
  plan: () => { const W = I(3, 9), lines = Array.from({ length: I(20, 90) }, () => { const x = I(4, 90), y = I(6, 90), l = I(2, 40), v = R() < .5; return `<line x1="${x}%" y1="${y}%" x2="${v ? x : Math.min(94, x + l)}%" y2="${v ? Math.min(94, y + l) : y}%" stroke="${P(['#000', '#000', '#444', '#b22', '#26a'])}" stroke-width="${P([1, 1, 2, 4])}"/>` }).join(''); const circ = Array.from({ length: I(0, 9) }, () => `<circle cx="${I(10, 90)}%" cy="${I(10, 90)}%" r="${I(6, 60)}" fill="none" stroke="#000"/>`).join(''); return `<div style="position:absolute;inset:${P([0, 6, 12, 22])}px;border:${I(1, 4)}px solid #000"><svg width="100%" height="100%">${lines}${circ}</svg><div style="position:absolute;bottom:0;${P(['left', 'right'])}:0;width:${I(20, 35)}%;border:2px solid #000;background:#fff;font-size:10px;padding:4px">${tbl(W, 2)}</div></div>` },
  note: () => { const h = P(HAND), gap = I(22, 34); return `<div style="position:absolute;inset:0;background:repeating-linear-gradient(#fff0 0 ${gap - 1}px,${P(['#9bd', '#bbb', '#fff0'])} ${gap - 1}px ${gap}px);padding:${gap}px 40px;font:${gap - 8}px/${gap}px '${h}';color:${P(['#124', '#000', '#22a', '#555'])}">${w(I(10, 140))}</div>` },
  blank: () => R() < .5 ? `<div style="margin-top:${I(0, 900)}px">${w(I(1, 8))}</div>` : '',
  dark: () => `<div style="position:absolute;inset:0;background:hsl(${I(0, 360)} ${I(0, 70)}% ${I(8, 35)}%);color:#fff;padding:50px"><h1>${w(4)}</h1>${para(2)}${R() < .5 ? pic() : ''}</div>`,
  receipt: () => `<div style="font-family:'Liberation Mono';font-size:15px;text-align:center"><b>${w(2)}</b><br>${w(4)}<hr>${Array.from({ length: I(5, 26) }, () => `<div style="display:flex;justify-content:space-between"><span>${w(2)}</span><span>${I(1, 400)}.${I(10, 99)}</span></div>`).join('')}<hr><b style="font-size:22px">${I(10, 999)}.00</b><br>${w(5)}</div>`,
  photo: () => `<img src="${img()}" style="position:absolute;inset:${P([0, 0, 14])}px;object-fit:cover;width:calc(100% - 0px);height:100%">`,
}
const LIKELY = ['letter', 'letter', 'letter', 'form', 'form', 'table', 'article', 'article', 'magazine', 'invoice', 'invoice', 'plan', 'plan', 'note', 'blank', 'dark', 'receipt', 'receipt', 'photo']
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--allow-file-access-from-files'] })
const p = await b.newPage(), css = await (await fetch('https://fonts.googleapis.com/css2?family=Heebo:wght@400;700&family=Frank+Ruhl+Libre&family=David+Libre&family=Assistant&family=Gveret+Levin&family=Playpen+Sans+Hebrew&family=Caveat&family=Roboto&family=Merriweather')).text().catch(() => '')
fs.writeFileSync(`${LAB}tmp${part}.html`, `<style>${css}</style>`); await p.goto(`file://${LAB}tmp${part}.html`)
for (let i = part; i < total; i += of) {
  const kind = P(LIKELY); he = R() < .65
  const ratio = kind === 'receipt' ? .25 + R() * .35 : kind === 'plan' ? P([1.414, 1.414, 1.8, .707]) : P([.707, .707, .707, .707, .773, .773, .707, 1.414, .62, 1])
  const W = kind === 'receipt' ? 320 : ratio > 1 ? 1123 : 794, H = Math.round(W / ratio)
  await p.setViewportSize({ width: W, height: H })
  const paper = R() < .8 ? '#fff' : P(['#fbf7ea', '#f3f3ee', '#fffde0', '#e8f4ff', '#ffe9ee', '#e7f7e4'])
  await p.evaluate(h => { document.body.innerHTML = h }, `<div dir="${he ? 'rtl' : 'ltr'}" style="position:fixed;inset:0;overflow:hidden;box-sizing:border-box;padding:${I(20, 70)}px;background:${paper};font:${I(11, 16)}px/1.4 '${P(FONTS)}','Heebo';color:#111">${KIND[kind]()}</div><style>body{margin:0}</style>`)
  await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map(i => i.decode().catch(() => 0))])).catch(() => 0)
  await p.screenshot({ path: `${LAB}pages/${String(i).padStart(4, '0')}_${kind}.jpg`, type: 'jpeg', quality: 90 })
}
await b.close(); process.exit(0)
