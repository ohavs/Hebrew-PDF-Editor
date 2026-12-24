import { test, expect, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { readFileSync } from 'fs'
import { strFromU8, unzipSync } from 'fflate'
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
  await page.setContent(`<html dir="rtl"><style>body{font:12px Arial,sans-serif;line-height:1.5;margin:0}h1{font-size:22px;text-align:center;color:#1f3a63}td,th{border:1px solid #333;padding:4px 6px;text-align:right}table{border-collapse:collapse;width:100%}</style>${body}</html>`)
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
