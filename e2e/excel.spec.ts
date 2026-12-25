import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { unzipSync, strFromU8 } from 'fflate'
import { readFileSync } from 'fs'
import { valueOf } from '../src/layout/values'
import { confirmDownload, makeTablePdf, upload, trackErrors } from './fixtures'

const ROWS = [
  ['Item', 'Qty', 'Price'],
  ['Pen', '3', '12'],
  ['Book', '1', '45'],
]

interface Cell { text: string; n?: number; format?: string; bold: boolean; fill?: string }
/** The sheets of the Excel file that a PDF becomes, each by the names of its cells */
async function toExcel(page: Page, pdf: Buffer) {
  await page.goto('/#/tools/to-excel', { waitUntil: 'networkidle' })
  await upload(page, 'table.pdf', pdf, 'application/pdf')
  await page.getByRole('button', { name: 'המר ל-Excel והורד' }).click()
  const files = unzipSync(new Uint8Array(readFileSync((await (await confirmDownload(page)).path())!))), read = (f: string) => strFromU8(files[f]), styles = read('xl/styles.xml')
  const list = (tag: string, one: string) => new RegExp(`<${tag}[ >].*?</${tag}>`).exec(styles)?.[0].match(new RegExp(`<${one}[ >].*?</${one}>`, 'g')) ?? [], kinds = list('cellXfs', 'xf'), fonts = list('fonts', 'font'), fills = list('fills', 'fill'), formats = new Map([...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map(m => [m[1], m[2].replace(/&quot;/g, '"')]))
  return Object.keys(files).filter(f => f.startsWith('xl/worksheets/')).sort().map(f => {
    const xml = read(f), cells: Record<string, Cell> = {}
    for (const [, at, s, inner = ''] of xml.matchAll(/<c r="(\w+)" s="(\d+)"[^>]*?(?:\/>|>(.*?)<\/c>)/g)) {
      const of = (name: string) => new RegExp(`${name}="(\\d+)"`).exec(kinds[+s])![1], n = /<v>(.*?)<\/v>/.exec(inner)?.[1]
      cells[at] = { text: [...inner.matchAll(/<t[^>]*>([^<]*)/g)].map(m => m[1]).join('').replace(/&quot;/g, '"'), n: n === undefined ? undefined : +n, format: formats.get(of('numFmtId')), bold: fonts[+of('fontId')].includes('<b/>'), fill: /fgColor rgb="FF(\w+)"/.exec(fills[+of('fillId')])?.[1] }
    }
    return { xml, cells, rtl: xml.includes('rightToLeft="1"') }
  })
}
async function printed(page: Page, body: string): Promise<Buffer> {
  await page.setContent(`<html dir="rtl"><style>body{font:12px Arial,sans-serif;margin:0}td,th{border:1px solid #333;padding:4px 6px;text-align:right}table{border-collapse:collapse;width:100%}</style>${body}</html>`)
  return Buffer.from(await page.pdf({ format: 'A4', margin: { top: '20mm', bottom: '20mm', left: '20mm', right: '20mm' }, printBackground: true }))
}

test.describe('PDF → Excel', () => {
  test('recovers a table that has no lines', async ({ page }) => {
    const errors = trackErrors(page), [sheet] = await toExcel(page, await makeTablePdf(ROWS))
    expect(['A', 'B', 'C'].map(c => [1, 2, 3].map(r => sheet.cells[c + r].n ?? sheet.cells[c + r].text))).toEqual([['Item', 'Pen', 'Book'], ['Qty', 3, 1], ['Price', 12, 45]])
    expect(sheet.rtl).toBe(false)
    expect(errors).toEqual([])
  })

  test('a Hebrew table begins at the right, and can be counted with', async ({ page }) => {
    const [sheet] = await toExcel(page, await printed(page, `<h2>חשבון לדוגמה</h2><table><tr style="background:#ffe08a"><th>תיאור</th><th>תאריך</th><th>קוד</th><th>הנחה</th><th>סכום</th></tr>
      <tr><td>כבל HDMI</td><td>12/3/2025</td><td>0451</td><td>5%</td><td>1,240.50 ₪</td></tr><tr><td>מסך</td><td>25/11/2024</td><td>7310</td><td>12.5%</td><td>-80.00 ₪</td></tr><tr><td colspan="4">סך הכול</td><td>1,160.50 ₪</td></tr></table><p>הסכומים כוללים מע"מ.</p>`))
    const at = (row: number) => 'ABCDE'.split('').map(c => sheet.cells[c + row]), top = +Object.entries(sheet.cells).find(([, c]) => c.text === 'תיאור')![0].slice(1)
    expect(sheet.rtl).toBe(true)
    expect(sheet.cells.A1).toMatchObject({ text: 'חשבון לדוגמה', bold: true })
    expect(at(top).map(c => [c.text, c.fill, c.bold])).toEqual(['תיאור', 'תאריך', 'קוד', 'הנחה', 'סכום'].map(t => [t, 'FFE08A', true]))
    // 12/3/2025 is the 12th of March, and a number that begins with a zero is a name
    expect(at(top + 1).map(c => c.n ?? c.text)).toEqual(['כבל HDMI', 45728, '0451', 0.05, 1240.5])
    expect(at(top + 1).map(c => c.format)).toEqual([undefined, 'dd\\/m\\/yyyy', undefined, '0%', '#,##0.00 "₪"'])
    // The other codes of its column are names too
    expect(at(top + 2).map(c => c.n ?? c.text)).toEqual(['מסך', 45621, '7310', 0.125, -80])
    expect(at(top + 3)[4].n).toBe(1160.5)
    expect(sheet.xml).toContain(`<mergeCell ref="A${top + 3}:D${top + 3}"/>`)
    expect(Object.values(sheet.cells).some(c => c.text === 'הסכומים כוללים מע"מ.')).toBe(true)
  })

  test('a table over some pages is one sheet, and pages of pictures are told of', async ({ page }) => {
    const long = await PDFDocument.load(await printed(page, `<table><thead><tr><th>פריט</th><th>כמות</th></tr></thead>${Array.from({ length: 70 }, (_, i) => `<tr><td>פריט ${i + 1}</td><td>${i * 3}</td></tr>`).join('')}</table>`))
    await page.setContent('<body style="background:#cde">')
    long.addPage([595, 842]).drawImage(await long.embedPng(await page.screenshot()), { x: 0, y: 0, width: 595, height: 842 })
    const sheets = await toExcel(page, Buffer.from(await long.save()))
    expect(sheets).toHaveLength(1)
    expect(Object.values(sheets[0].cells).filter(c => c.n !== undefined)).toHaveLength(70)
    expect(Object.values(sheets[0].cells).filter(c => c.text === 'כמות')).toHaveLength(1)
    expect(sheets[0].xml).toContain('state="frozen"')
    await expect(page.getByText('עמוד אחד הוא תמונה ולא נכלל בו')).toBeVisible()
  })
})

/** A table on a page that is only a picture, a little askew, as a scanner gives it */
test('a scan becomes a table that can be counted with', async ({ page, browser }) => {
  const errors = trackErrors(page), face = (['400', '700'] as const).flatMap(w => (['hebrew', 'latin'] as const).map(s => `@font-face{font-family:H;font-weight:${w};src:url(data:font/woff2;base64,${readFileSync(`node_modules/@fontsource/heebo/files/heebo-${s}-${w}-normal.woff2`).toString('base64')});unicode-range:${s === 'hebrew' ? 'U+0590-05FF,U+20AA' : 'U+0000-00FF'}}`)).join('')
  const bought = [['מס\'', 'תיאור', 'כמות', 'מחיר'], ['1', 'שולחן עץ', '2', '1,240.00'], ['2', 'כיסא משרדי', '6', '389.00'], ['3', 'מנורת עמידה', '1', '215.50'], ['4', 'ארון תיקים', '3', '760.00']]
  const paper = await browser.newPage({ viewport: { width: 595, height: 842 }, deviceScaleFactor: 3, isMobile: false })
  await paper.setContent(`<html dir="rtl"><style>${face} html{background:#fbfaf7} body{margin:0;padding:56px;font:12px/1.6 H;color:#1b1b1b;transform:rotate(-.4deg)} td,th{border:1px solid #555;padding:5px 8px;text-align:right} table{border-collapse:collapse;width:100%}</style><table>${bought.map((r, i) => `<tr>${r.map(c => i ? `<td>${c}</td>` : `<th>${c}</th>`).join('')}</tr>`).join('')}</table></html>`)
  await paper.evaluate(() => document.fonts.ready)
  const doc = await PDFDocument.create()
  doc.addPage([595, 842]).drawImage(await doc.embedJpg(await paper.screenshot({ type: 'jpeg', quality: 88 })), { x: 0, y: 0, width: 595, height: 842 })
  await paper.close()
  const [sheet] = await toExcel(page, Buffer.from(await doc.save()))
  const got = bought.flatMap((r, y) => r.map((_, x) => { const c = sheet.cells['ABCD'[x] + (y + 1)]; return c?.n ?? c?.text })), want = bought.flatMap((r, y) => r.map((c, x) => y && x !== 1 ? +c.replace(',', '') : c))
  // How well words are read is measured in scripts/read. Here one may be off by a letter, and no number
  expect(got.filter((_, i) => typeof want[i] === 'number')).toEqual(want.filter(w => typeof w === 'number'))
  const off = got.filter((c, i) => c !== want[i])
  expect(off.length, off.join()).toBeLessThan(2)
  expect(sheet.rtl).toBe(true)
  expect(sheet.cells.A1.bold).toBe(true)
  expect(errors).toEqual([])
})

test('what is a number, and what only looks like one', () => {
  test.skip(test.info().project.name === 'mobile', 'nothing of a screen in it')
  const of = (s: string, order: 'day' | 'month' | null = 'day') => { const v = valueOf(s, order); return v && [v.n, v.format] }
  expect(of('1,234.50')).toEqual([1234.5, '#,##0.00'])
  expect(of('₪ 12')).toEqual([12, '"₪" 0'])
  expect(of('45 ש"ח')).toEqual([45, '0 "ש"\\""ח"'])
  expect(of('120.50-')).toEqual([-120.5, '0.00;0.00-'])
  expect(of('(1,200)')).toEqual([-1200, '#,##0;(#,##0)'])
  expect(of('17%')).toEqual([0.17, '0%'])
  expect(of('8:30')).toEqual([510 / 1440, 'h:mm'])
  expect(of('176:45')).toEqual([10605 / 1440, '[h]:mm'])
  expect(of('3/4/2025', null)).toEqual(null)
  expect(of('31/2/2025')).toEqual(null)
  for (const s of ['050-1234567', '0123', '123456789', '12-345-678', '3 מתוך 5', '1,23', 'A4', '-', '%', '1.2.3']) expect(of(s), s).toEqual(null)
})
