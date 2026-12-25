import { test, expect, type Browser, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { readFileSync } from 'fs'
import { strFromU8, unzipSync } from 'fflate'
import { writeWords } from '../src/ocr/layer'
import { confirmDownload, trackErrors, upload } from './fixtures'

/** A PDF becomes a Word file that looks as it did, and is made of what a person would have made it of. */
async function toWord(page: Page, pdf: Buffer): Promise<{ files: Record<string, Uint8Array>; xml: string; paras: string[]; para: (says: string) => string }> {
  await page.goto('/#/tools/to-word', { waitUntil: 'networkidle' })
  await upload(page, 'pages.pdf', pdf, 'application/pdf')
  await page.getByRole('button', { name: 'המר ל-Word והורד' }).click()
  const files = unzipSync(readFileSync((await (await confirmDownload(page)).path())!)), xml = strFromU8(files['word/document.xml']), paras = xml.match(/<w:p>.*?<\/w:p>/g) ?? []
  return { files, xml, paras, para: says => paras.find(p => textOf(p).includes(says)) ?? '' }
}
const textOf = (xml: string) => [...xml.matchAll(/<w:t[ >][^<]*|<w:tab\/>/g)].map(m => m[0].replace(/^<w:tab\/>$/, '\t').replace(/^<w:t[^>]*>/, '')).join('').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
async function printed(page: Page, body: string, options = {}): Promise<Buffer> {
  await page.setContent(`<html dir="rtl"><style>body{font:12px Arial,sans-serif;line-height:1.5;margin:0}h1{font-size:22px;text-align:center;color:#1f3a63}td,th{border:1px solid #333;padding:4px 6px;text-align:right}table{font-size:12px;border-collapse:collapse;width:100%}</style>${body}</html>`)
  return Buffer.from(await page.pdf({ format: 'A4', margin: { top: '20mm', bottom: '20mm', left: '20mm', right: '20mm' }, printBackground: true, ...options }))
}
const LONG = 'השוכר מתחייב לשמור על הדירה במצב תקין ולתקן כל נזק שנגרם באשמתו, והמשכיר מתחייב לטפל בכל תקלה בתוך שבוע ימים מיום שנמסרה לו הודעה. התשלום יבוצע עד העשירי בכל חודש בהעברה בנקאית לחשבון הרשום למטה.'

test('headings, paragraphs, lists and tables', async ({ page }) => {
  const errors = trackErrors(page), pdf = await printed(page, `<h1>הסכם לדוגמה</h1><p style="text-align:justify">${LONG} <b>סעיף חשוב</b> (15%) מיום 12/3/2025. ${LONG}</p>
    <ol><li>סעיף ראשון<ul><li>פרט ראשון</li><li>פרט שני</li></ul></li><li>סעיף שני</li></ol>
    <table><tr style="background:#ffe08a"><th>פריט</th><th>כמות</th><th>מחיר</th></tr><tr><td>כבל HDMI</td><td>2</td><td>40.00 ₪</td></tr><tr><td colspan="2">סך הכול</td><td>80.00 ₪</td></tr></table>`)
  const { files, xml, para } = await toWord(page, pdf)
  expect(xml).toMatch(/<w:pgSz w:w="119\d\d" w:h="168\d\d"\/>/)
  expect(para('הסכם לדוגמה')).toMatch(/<w:pStyle w:val="Heading1"\/>.*<w:bidi\/>.*<w:jc w:val="center"\/>.*<w:color w:val="1F3A63"\/>/)
  // One paragraph, and not a line for each line that was printed
  const body = para('השוכר מתחייב')
  expect(textOf(body)).toBe(`${LONG} סעיף חשוב (15%) מיום 12/3/2025. ${LONG}`)
  expect(body).toMatch(/<w:bidi\/>.*<w:jc w:val="both"\/>/)
  expect(body).toMatch(/<w:b\/>(?:(?!<\/w:r>).)*סעיף חשוב/)
  // The marks of the lists are Word's, and the second number goes on from the first
  const list = (says: string) => /<w:numId w:val="(\d+)"\/>/.exec(para(says))?.[1]
  expect([textOf(para('סעיף ראשון')), textOf(para('פרט שני'))]).toEqual(['סעיף ראשון', 'פרט שני'])
  expect(list('סעיף ראשון')).toBeTruthy()
  expect(list('סעיף שני')).toBe(list('סעיף ראשון'))
  expect(list('פרט שני')).toBe(list('פרט ראשון'))
  expect(list('פרט ראשון')).not.toBe(list('סעיף ראשון'))
  expect(strFromU8(files['word/numbering.xml'])).toContain('<w:numFmt w:val="decimal"/>')

  const table = /<w:tbl>.*<\/w:tbl>/.exec(xml)![0], rows = table.match(/<w:tr>.*?<\/w:tr>/g)!.map(r => r.match(/<w:tc>.*?<\/w:tc>/g)!.map(c => textOf(c)))
  expect(rows).toEqual([['פריט', 'כמות', 'מחיר'], ['כבל HDMI', '2', '40.00 ₪'], ['סך הכול', '80.00 ₪']])
  expect(table).toContain('<w:bidiVisual/>')
  expect(table).toContain('<w:gridSpan w:val="2"/>')
  expect(table).toMatch(/<w:shd [^>]*w:fill="FFE08A"/)
  expect(errors).toEqual([])
})

test('a table that goes on to another page is one, and what is on every page is said once', async ({ page }) => {
  const row = (i: number) => `<tr><td>פריט ${i}</td><td>${i * 3}</td></tr>`, foot = '<div style="font-size:9px;width:100%;text-align:center">עמוד <span class="pageNumber"></span> מתוך <span class="totalPages"></span></div>'
  const pdf = await printed(page, `<table><thead><tr><th>תיאור</th><th>כמות</th></tr></thead>${Array.from({ length: 50 }, (_, i) => row(i + 1)).join('')}</table>`, { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: foot })
  const { files, xml } = await toWord(page, pdf)
  expect(xml.match(/<w:tbl>/g)).toHaveLength(1)
  expect(xml.match(/<w:tr>/g)).toHaveLength(51)
  expect(xml.match(/<w:tblHeader\/>/g)).toHaveLength(1)
  const footer = strFromU8(files['word/footer1.xml'])
  expect(footer).toMatch(/ PAGE .* NUMPAGES /)
  expect(textOf(xml)).not.toContain('מתוך')
})

test('text beside a picture stays beside it, and columns stay columns', async ({ page }) => {
  const picture = `<svg style="float:left;margin-right:12px" width="180" height="120"><rect width="180" height="120" fill="#dfe8e0"/><circle cx="60" cy="60" r="40" fill="#3f8f5b"/></svg>`
  const { files, xml, paras } = await toWord(page, await printed(page, `<p>${picture}${LONG}</p><div style="clear:both;height:20px"></div><div style="columns:2;column-gap:30px;text-align:justify"><p>${LONG} ${LONG}</p><p>${LONG} ${LONG}</p></div>`))
  expect(xml).toMatch(/<wp:anchor .*<wp:wrapSquare wrapText="bothSides"\/>/)
  expect(Object.keys(files).filter(f => f.startsWith('word/media/'))).toHaveLength(1)
  expect(xml).toContain('<w:cols w:num="2"')
  expect(paras.filter(p => textOf(p).startsWith('השוכר מתחייב'))).toHaveLength(3)
})

test('what a box was drawn over is not in the Word file', async ({ page }) => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), sheet = doc.addPage([595, 842])
  sheet.drawText('Everyone may read this line', { x: 60, y: 760, size: 14, font })
  sheet.drawText('Account 5551234', { x: 60, y: 720, size: 14, font })
  sheet.drawText('Marked words', { x: 60, y: 680, size: 14, font })
  sheet.drawRectangle({ x: 55, y: 714, width: 140, height: 20, color: rgb(0, 0, 0) })
  sheet.drawRectangle({ x: 55, y: 674, width: 140, height: 20, color: rgb(1, 0.9, 0), opacity: 0.4 })
  const { xml } = await toWord(page, Buffer.from(await doc.save()))
  expect(['Everyone may read this line', 'Marked words', '5551234'].map(s => textOf(xml).includes(s))).toEqual([true, true, false])
})

test('boxes, marked words and charts', async ({ page }) => {
  const bars = [60, 90, 40, 110].map((v, i) => `<rect x="${50 + i * 60}" y="${130 - v}" width="36" height="${v}" fill="#3f72b5"/><text x="${68 + i * 60}" y="146" font-size="10" text-anchor="middle">רבעון ${i + 1}</text>`).join('')
  const { files, xml, para } = await toWord(page, await printed(page, `<div style="background:#1f3a63;color:#fff;padding:10px 14px;font-size:18px">דוח לדוגמה</div>
    <div style="background:#e8f0fe;border-radius:10px;padding:14px;margin:14px 0">${LONG}</div><p>לפני <span style="background:#ffef5e">מילים מסומנות</span> אחרי</p>
    <svg width="380" height="160" style="display:block;margin:10px auto"><line x1="40" y1="130" x2="300" y2="130" stroke="#333"/><line x1="40" y1="10" x2="40" y2="130" stroke="#333"/><text x="34" y="60" font-size="10">70</text>${bars}</svg><p>${LONG}</p>`))
  const cells = xml.match(/<w:tc>.*?<\/w:tc>/g)!
  expect(cells.map(c => [textOf(c), /w:fill="(\w+)"/.exec(c)?.[1]])).toEqual([['דוח לדוגמה', '1F3A63'], [LONG, 'E8F0FE']])
  expect(cells[0]).toContain('<w:color w:val="FFFFFF"/>')
  expect(para('מילים מסומנות')).toMatch(/w:fill="FFEF5E"\/>(?:(?!<\/w:r>).)*מילים מסומנות/)
  // The chart is one picture, with what is written on it
  expect(Object.keys(files).filter(f => f.startsWith('word/media/'))).toHaveLength(1)
  expect(textOf(xml)).not.toContain('רבעון')
})

test('a form keeps its lines to write on, and notes are Word\'s own', async ({ page }) => {
  const line = (wide: number) => `<span style="display:inline-block;width:${wide}px;border-bottom:1px solid #000">&nbsp;</span>`
  const { files, xml, para } = await toWord(page, await printed(page, `<h1>טופס בקשה</h1><p>שם מלא: ${line(220)} טלפון: ${line(140)}</p>
    <p>${LONG}<sup style="font-size:8px">1</sup> השטח הוא 120 מ<sup style="font-size:8px">2</sup> וכן <s>מרפסת סגורה</s> חניה.</p>
    <div style="display:flex;justify-content:space-between;margin-top:60px"><div style="width:180px;border-top:1px solid #000;text-align:center">חתימת המבקש</div><div style="width:180px;border-top:1px solid #000;text-align:center">חתימת המאשר</div></div>
    <div style="position:absolute;top:900px;right:0;left:0;font-size:9px"><div style="width:180px;border-top:1px solid #000;margin-bottom:4px"></div><sup style="font-size:6px">1</sup> לפי ההודעה האחרונה שנמסרה בכתב.</div>`))
  expect(textOf(para('שם מלא'))).toMatch(/^שם מלא: ?_{10,} ?\t?טלפון: ?_{8,}$/)
  expect(textOf(xml).match(/_{10,}/g)!.length).toBeGreaterThan(2)
  expect(para('השוכר מתחייב')).toContain('<w:footnoteReference w:id="1"/>')
  expect(textOf(strFromU8(files['word/footnotes.xml']))).toContain('לפי ההודעה האחרונה שנמסרה בכתב.')
  expect(textOf(xml)).not.toContain('לפי ההודעה')
  expect(xml).toMatch(/<w:vertAlign w:val="superscript"\/>(?:(?!<\/w:r>).)*>2 ?</)
  expect(textOf(xml)).toContain('120 מ2 וכן')
  expect(xml).toMatch(/<w:strike\/>(?:(?!<\/w:r>).)*מרפסת סגורה/)
})

test('text on its side stays on its side, and a watermark stays behind the page', async ({ page }) => {
  const up = (s: string) => `<th style="height:110px;width:34px;padding:2px"><span style="writing-mode:vertical-rl;transform:rotate(180deg);display:inline-block;white-space:nowrap">${s}</span></th>`
  const { files, xml, para } = await toWord(page, await printed(page, `<div style="position:absolute;left:60px;top:420px;font:bold 80pt Arial;color:#ddd;transform:rotate(-40deg);z-index:-1">טיוטה</div>
    <div style="position:absolute;left:6px;top:560px;writing-mode:vertical-rl;transform:rotate(180deg)">טופס לשימוש פנימי</div>
    <p>${LONG}</p><table><tr><th>מחלקה</th>${up('מחשבים')}${up('מסכים')}</tr><tr><td>הנדסה</td><td>3</td><td>5</td></tr></table><p>${LONG} ${LONG}</p>`))
  const cells = xml.match(/<w:tc>.*?<\/w:tc>/g)!
  expect(cells.slice(0, 3).map(c => [textOf(c), /<w:textDirection w:val="(\w+)"/.exec(c)?.[1]])).toEqual([['מחלקה', undefined], ['מחשבים', 'btLr'], ['מסכים', 'btLr']])
  expect(xml).toMatch(/<wps:txbx>.*טופס לשימוש פנימי.*vert="vert270"/)
  // It is a picture behind the text, and not a word in the middle of a line
  expect(xml).toContain('behindDoc="1"')
  expect(Object.keys(files).filter(f => f.startsWith('word/media/'))).toHaveLength(1)
  expect(textOf(xml)).not.toContain('טיוטה')
  expect(textOf(para('השוכר מתחייב'))).toContain(LONG)
})

test('text on a picture stays text, what was filled in comes along, and pages of all kinds have their size', async ({ page }) => {
  await page.setContent('<body style="margin:0;height:100vh;background:linear-gradient(135deg,#dfe8e0,#9cc4ab)">')
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), png = await doc.embedPng(await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 424 } }))
  const words = 'Every one of these lines is written on a picture and can still be changed'
  const poster = doc.addPage([1684, 2384])
  poster.drawImage(png, { x: 0, y: 0, width: 1684, height: 2384 })
  for (let i = 0; i < 12; i++) poster.drawText(words, { x: 150, y: 2000 - i * 44, size: 32, font })
  // A page that was scanned has nothing to read
  doc.addPage([595, 842]).drawImage(png, { x: 0, y: 0, width: 595, height: 842 })
  const form = doc.addPage([595, 842]), name = doc.getForm().createTextField('name'), box = doc.getForm().createCheckBox('agree')
  form.drawText('Full name:', { x: 60, y: 700, size: 12, font })
  form.drawText('I agree', { x: 60, y: 660, size: 12, font })
  name.setText('Dana Example')
  name.addToPage(form, { x: 130, y: 692, width: 200, height: 22, font })
  box.addToPage(form, { x: 130, y: 656, width: 14, height: 14 })
  box.check()
  const { files, xml } = await toWord(page, Buffer.from(await doc.save()))
  expect(textOf(xml)).toContain(words)
  expect(xml).toContain('behindDoc="1"')
  expect(textOf(xml)).toMatch(/Full name:.*Dana Example.*I agree.*☒/)
  // Word knows no sheet longer than 22 inches
  expect([...xml.matchAll(/<w:pgSz w:w="(\d+)" w:h="(\d+)"/g)].map(m => Math.max(+m[1], +m[2]))).toEqual([31680, 16840])
  expect(Object.keys(files).filter(f => f.startsWith('word/media/'))).toHaveLength(2)
  expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1)
})

test('a scan that was read is written once, and not over its picture', async ({ page }) => {
  const says = ['החוזה', 'נחתם', 'ביום', '12/3/2025', 'בנוכחות', 'שני', 'הצדדים']
  await page.setContent(`<body dir="rtl" style="margin:60px;font:22px Arial">${[0, 1, 2].map(() => `<p>${says.map(w => `<span>${w}</span>`).join(' ')}</p>`).join('')}`)
  const { width, height } = page.viewportSize()!
  const lines = await page.evaluate((W = innerWidth, H = innerHeight) => [...document.querySelectorAll('p')].map(p => ({ rtl: true, words: [...p.querySelectorAll('span')].map(s => { const r = s.getBoundingClientRect(); return { text: s.textContent!, sure: 95, x0: r.left / W, x1: r.right / W, y0: (r.top + 6) / H, y1: (r.bottom - 6) / H } }) })))
  const doc = await PDFDocument.create(), sheet = doc.addPage([width * 0.75, height * 0.75])
  sheet.drawImage(await doc.embedPng(await page.screenshot()), { x: 0, y: 0, width: width * 0.75, height: height * 0.75 })
  writeWords(doc, sheet, lines)
  const { files, xml } = await toWord(page, Buffer.from(await doc.save()))
  expect(textOf(xml).match(/החוזה נחתם ביום 12\/3\/2025 בנוכחות שני הצדדים/g)).toHaveLength(3)
  expect(Object.keys(files).filter(f => f.startsWith('word/media/'))).toEqual([])
})

/** A page as a scanner gives it: one picture, a little askew */
const face = (['400', '700'] as const).flatMap(w => (['hebrew', 'latin'] as const).map(s => `@font-face{font-family:H;font-weight:${w};src:url(data:font/woff2;base64,${readFileSync(`node_modules/@fontsource/heebo/files/heebo-${s}-${w}-normal.woff2`).toString('base64')})}`)).join('')
async function scan(browser: Browser, body: string): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 595, height: 842 }, deviceScaleFactor: 3, isMobile: false })
  await page.setContent(`<style>${face} html{background:#fbfaf7} body{margin:0;padding:56px;font:12px/1.6 H;color:#1b1b1b;transform:rotate(.5deg)} h1{font-size:22px;margin:0 0 12px;color:#1f3a63} td,th{border:1px solid #555;padding:5px 8px;text-align:right} table{font-size:12px;border-collapse:collapse;width:100%} th{background:#1f3a63;color:#fff}</style><body dir="rtl">${body}</body>`)
  await page.evaluate(() => document.fonts.ready)
  const take = () => page.screenshot({ type: 'jpeg', quality: 88 }), file = await take().catch(() => page.waitForTimeout(500).then(take))
  await page.close()
  const doc = await PDFDocument.create()
  doc.addPage([595, 842]).drawImage(await doc.embedJpg(file), { x: 0, y: 0, width: 595, height: 842 })
  return Buffer.from(await doc.save())
}
const BOUGHT = [['מס\'', 'תיאור', 'כמות', 'מחיר'], ['1', 'שולחן עץ', '2', '1,240.00'], ['2', 'כיסא משרדי', '6', '389.00'], ['3', 'מנורת עמידה', '1', '215.50'], ['4', 'ארון תיקים', '3', '760.00']]
const ORDER = `<h1>הזמנה לדוגמה</h1><p>${LONG}</p><table>${BOUGHT.map((r, i) => `<tr>${r.map(c => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</table><p>המשלוח יגיע עד <b>העשירי בכל חודש</b> אל הכתובת שנמסרה בהזמנה.</p>`

test('a scan that nobody read is read first, and is a document again', async ({ page, browser }) => {
  const errors = trackErrors(page), { files, xml, para } = await toWord(page, await scan(browser, ORDER))
  const title = para('הזמנה לדוגמה')
  expect(title).toContain('<w:pStyle w:val="Heading1"/>')
  const [r, g, b] = /<w:color w:val="(..)(..)(..)"\/>/.exec(title)!.slice(1).map(x => parseInt(x, 16))
  expect([Math.abs(r - 0x1f), Math.abs(g - 0x3a), Math.abs(b - 0x63)].every(d => d < 24)).toBe(true)
  // One paragraph, and a table with all that is in it
  expect(textOf(para('השוכר מתחייב')).split(' ').length).toBeGreaterThan(LONG.split(' ').length - 2)
  const table = /<w:tbl>.*<\/w:tbl>/.exec(xml)![0], rows = table.match(/<w:tr>.*?<\/w:tr>/g)!.map(r => r.match(/<w:tc>.*?<\/w:tc>/g)!.map(c => textOf(c)))
  // How well words are read is measured in scripts/read. Here one may be off by a letter, and no number
  expect(rows.map(r => r.length)).toEqual(BOUGHT.map(r => r.length))
  const off = rows.flat().filter((c, i) => c !== BOUGHT.flat()[i])
  expect(off.length, off.join()).toBeLessThan(2)
  expect(off.join()).not.toMatch(/\d/)
  const [, shade] = /<w:shd [^>]*w:fill="(\w+)"/.exec(table)!
  expect(parseInt(shade.slice(0, 2), 16)).toBeLessThan(70)
  expect(para('המשלוח יגיע')).toMatch(/<w:b\/>(?:(?!<\/w:r>).)*העשירי בכל חודש/)
  // Nothing of it stayed a picture
  expect(Object.keys(files).filter(f => f.startsWith('word/media/'))).toEqual([])
  expect(errors).toEqual([])
})

test('what is covered on a scan does not come along, neither as text nor as a picture', async ({ page, browser }) => {
  await page.goto('/#/tools/hide', { waitUntil: 'networkidle' })
  await upload(page, 'letter.pdf', await scan(browser, `<h1>אישור לדוגמה</h1><p>${LONG}</p><p>טלפון לבירורים: 050-1234567</p><p>${LONG}</p>`), 'application/pdf')
  await page.getByRole('button', { name: 'זיהוי הטקסט בדפים' }).click({ timeout: 20_000 })
  await page.getByRole('button', { name: 'כיסוי הפרט שסומן' }).click({ timeout: 60_000 })
  await expect(page.getByText('כל מה שנמצא כוסה')).toBeVisible({ timeout: 15_000 })
  await page.evaluate(() => { location.hash = '#/tools/to-word' })
  await page.getByRole('button', { name: 'המר ל-Word והורד' }).click()
  const files = unzipSync(readFileSync((await (await confirmDownload(page)).path())!)), says = textOf(strFromU8(files['word/document.xml']))
  expect(says).toContain('טלפון לבירורים')
  expect(says).not.toMatch(/050|1234567/)
  for (const f of Object.keys(files).filter(f => f.startsWith('word/media/'))) {
    // The box itself, with a rim of paper at most: a page of writing is nearly all light
    const [all, inside] = await page.evaluate(async bytes => {
      const i = await createImageBitmap(new Blob([new Uint8Array(bytes)])), c = new OffscreenCanvas(i.width, i.height).getContext('2d')!
      c.drawImage(i, 0, 0)
      const light = (edge: number) => { const x = Math.ceil(i.height * edge), w = i.width - 2 * x, h = i.height - 2 * x, { data } = c.getImageData(x, x, w, h); let n = 0; for (let k = 0; k < data.length; k += 4) if (data[k] > 90) n++; return n / (w * h) }
      return [light(.05), light(.25)]
    }, [...files[f]])
    expect(all).toBeLessThan(.25)
    expect(inside).toBeLessThan(.005)
  }
})
