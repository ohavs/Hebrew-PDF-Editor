import fs from 'fs'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib'
import { startEditing, trackErrors, upload } from './fixtures'
import { oneNumber, withPoints } from '../src/ocr/points'

/*
 * Pages that are only pictures: the words are read out of them on the device, and
 * written into the file where they are, so that they can be searched and copied.
 */
const face = (['hebrew', 'latin'] as const).map(s => `@font-face{font-family:H;src:url(data:font/woff2;base64,${fs.readFileSync(`node_modules/@fontsource/heebo/files/heebo-${s}-400-normal.woff2`).toString('base64')});unicode-range:${s === 'hebrew' ? 'U+0590-05FF,U+20AA' : 'U+0000-024F'}}`).join('')
const LETTER = ['הסכם שכירות', 'השוכר מתחייב לשמור על הדירה במצב תקין ולתקן כל נזק שנגרם באחריותו.', 'דמי השכירות הם 4,850 ₪ לחודש, וישולמו עד 10/3/2026.', 'יש להתקין את גרסה 2.4 של Windows ולהפעיל מחדש את המחשב.', 'The tenant shall keep the flat in good order and repair any damage.']

/** A picture of a printed page, as a scanner gives it */
async function print(browser: Browser, lines: string[], dir = 'rtl') {
  const page = await browser.newPage({ viewport: { width: 595, height: 842 }, deviceScaleFactor: 2.5, isMobile: false })
  await page.setContent(`<style>${face} body{margin:0;padding:60px 56px;font:13px/1.9 H;color:#1b1b1b;background:#fbfaf7} p{margin:0 0 10px}</style><body dir="${dir}">${lines.map(l => `<p dir="auto">${l}</p>`).join('')}</body>`)
  await page.evaluate(() => document.fonts.ready)
  const take = () => page.screenshot({ type: 'jpeg', quality: 85 }), file = await take().catch(() => page.waitForTimeout(500).then(take))
  await page.close()
  return file
}
async function scanned(pictures: Buffer[], { turned = 0, foot = '' } = {}) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  for (const p of pictures) {
    const jpg = await doc.embedJpg(p), side = turned % 180 !== 0, page = doc.addPage(side ? [842, 595] : [595, 842])
    page.drawImage(jpg, { x: turned === 90 ? 842 : 0, y: 0, width: 595, height: 842, rotate: degrees(turned) })
    if (foot) page.drawText(foot, { x: 200, y: 14, size: 8, font })
  }
  return Buffer.from(await doc.save())
}
const openTool = async (page: Page, bytes: Buffer) => {
  await page.goto('/#/tools/read-text', { waitUntil: 'networkidle' })
  await upload(page, 'scan.pdf', bytes, 'application/pdf')
}
/** Searches the open document. On a phone the way there is behind "עוד", which home does not have. */
async function lookFor(page: Page, words: string) {
  if (await page.locator('html.phone').count()) await page.getByRole('button', { name: 'עוד', exact: true }).click()
  // Home has a search of its own, and may still be on its way out
  await expect(page.locator('.screen')).toHaveCount(1)
  await page.getByRole('button', { name: /חיפוש/ }).filter({ visible: true }).first().click()
  await page.locator('input[placeholder="חיפוש במסמך…"]').fill(words)
}
/** What a program that knows nothing of this app finds in the file */
async function textOf(bytes: Buffer): Promise<string[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise, out: string[] = []
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map(t => 'str' in t ? t.str : '').join(' ').replace(/\s+/g, ' '))
  return out
}
async function saved(page: Page): Promise<Buffer> {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), (async () => {
    await page.getByRole('button', { name: 'הורד PDF' }).filter({ visible: true }).first().click()
    const ok = page.getByRole('dialog').getByRole('button', { name: /הורד|שמור|שמירה/ }).first()
    await ok.click()
  })()])
  return fs.readFileSync((await file.path())!)
}

test('pages that are pictures get their words, and the file keeps them', async ({ page, browser }) => {
  const errors = trackErrors(page)
  await openTool(page, await scanned([await print(browser, LETTER), await print(browser, ['פרוטוקול ישיבת הוועדה', 'הוועדה החליטה לדחות את הדיון לחודש הבא.'])], { foot: 'Scanned by a program' }))
  await page.getByRole('button', { name: 'זיהוי הטקסט ב-2 דפים' }).click({ timeout: 20_000 })
  await expect(page.getByText('הטקסט זוהה ב-2 דפים')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByText('אין כאן עוד דפים לזיהוי')).toBeVisible()
  const [first, second] = await textOf(await saved(page))
  for (const w of ['הסכם', 'שכירות', 'מתחייב', 'הדירה', 'באחריותו.', '4,850', '10/3/2026.', 'Windows', '2.4', 'tenant', 'damage.']) expect(first).toContain(w)
  expect(second).toContain('הוועדה')
  // What the scanner's program had written itself is there once
  expect(first.match(/Scanned/g)).toHaveLength(1)
  expect(errors).toEqual([])
})

test('searching a scan offers to read it, and then finds the word on the page', async ({ page, browser }) => {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'scan.pdf', await scanned([await print(browser, LETTER)]), 'application/pdf')
  await expect(page.locator('.pdf-page-wrapper').first()).toBeVisible({ timeout: 20_000 })
  await lookFor(page, 'השכירות')
  await page.locator('[data-search-explains]').getByRole('button', { name: 'זיהוי הטקסט בדפים' }).click({ timeout: 20_000 })
  await expect(page.locator('.hits mark').first()).toHaveText('השכירות', { timeout: 60_000 })
  // On the word itself: in the third line from the top, at its right end
  const at = await page.locator('.found i').first().evaluate(e => { const p = e.closest('.pdf-page-wrapper')!.getBoundingClientRect(), r = e.getBoundingClientRect(); return { x: (r.x + r.width / 2 - p.x) / p.width, y: (r.y + r.height / 2 - p.y) / p.height, w: r.width / p.width } })
  expect(at.x).toBeGreaterThan(.78)
  expect(at.x).toBeLessThan(.87)
  expect(at.y).toBeGreaterThan(.14)
  expect(at.y).toBeLessThan(.2)
  expect(at.w).toBeLessThan(.12)
  // Closed right after, without saving to a file: it is still there
  await page.waitForTimeout(1200)
  await page.reload({ waitUntil: 'networkidle' })
  if (!(await page.locator('.pdf-page-wrapper').first().isVisible().catch(() => false))) { await page.evaluate(() => { location.hash = '#/' }); await page.getByRole('button', { name: /פתיחת scan\.pdf|scan\.pdf/ }).first().click() }
  await expect(page.locator('.pdf-page-wrapper').first()).toBeVisible({ timeout: 20_000 })
  await lookFor(page, 'השכירות')
  await expect(page.locator('.hits mark').first()).toHaveText('השכירות', { timeout: 20_000 })
})

test('a page that was scanned lying on its side is read all the same', async ({ page, browser }) => {
  await openTool(page, await scanned([await print(browser, LETTER)], { turned: 90 }))
  await page.getByRole('button', { name: 'זיהוי הטקסט', exact: true }).click({ timeout: 20_000 })
  await expect(page.getByText('הטקסט בדף זוהה')).toBeVisible({ timeout: 120_000 })
  const [text] = await textOf(await saved(page))
  for (const w of ['מתחייב', 'הדירה', 'Windows', 'tenant']) expect(text).toContain(w)
})

test('a picture without words is left as it is, and that is said', async ({ page, browser }) => {
  await openTool(page, await scanned([await print(browser, ['<div style="width:300px;height:300px;border-radius:50%;background:linear-gradient(#b9f5ae,#14171c)"></div>'])]))
  await page.getByRole('button', { name: 'זיהוי הטקסט', exact: true }).click({ timeout: 20_000 })
  await expect(page.getByText('לא נמצא טקסט מודפס שאפשר לקרוא')).toBeVisible({ timeout: 120_000 })
  await expect(page.getByText('אין כאן עוד דפים לזיהוי')).toBeVisible()
})

test('a page that was scanned here comes out with its words', async ({ page, browser }) => {
  await page.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotFoundError') } })
  await page.goto('/#/tools/scan', { waitUntil: 'networkidle' })
  const photo = { name: 'p.jpg', mimeType: 'image/jpeg', buffer: await print(browser, LETTER) }, camera = page.getByRole('dialog', { name: 'סריקה במצלמה' })
  if (await page.evaluate(() => innerWidth < 768)) { await expect(camera).toContainText('לא נמצאה כאן מצלמה'); await camera.locator('input[type=file]').setInputFiles(photo) }
  else await page.locator('.panel input[type=file]').setInputFiles(photo)
  await expect(page.locator('.scans [data-grid-cell]')).toHaveCount(1, { timeout: 40_000 })
  await expect(page.locator('.scans [role=status]')).toHaveCount(0, { timeout: 60_000 })
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), (async () => {
    await page.getByRole('button', { name: /יצירת PDF/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: /הורד|שמור|שמירה/ }).first().click()
  })()])
  const [text] = await textOf(fs.readFileSync((await file.path())!))
  for (const w of ['מתחייב', 'הדירה', '10/3/2026.', 'Windows', 'tenant']) expect(text).toContain(w)
})

test('a line of a page that was read can be corrected', async ({ page, browser }) => {
  await openTool(page, await scanned([await print(browser, LETTER)]))
  await page.getByRole('button', { name: 'זיהוי הטקסט', exact: true }).click({ timeout: 20_000 })
  await expect(page.getByText('הטקסט בדף זוהה')).toBeVisible({ timeout: 90_000 })
  await page.evaluate(() => { location.hash = '#/editor' })
  await startEditing(page)
  const tool = page.getByRole('button', { name: 'ערוך טקסט' }).filter({ visible: true }).first()
  if (!(await tool.isVisible().catch(() => false))) await page.getByRole('button', { name: 'עוד', exact: true }).first().click()
  await tool.click()
  const line = page.locator('.editable').nth(1)
  await expect(line).toBeVisible({ timeout: 10_000 })
  const at = (await line.boundingBox())!
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
  await expect(page.locator('textarea, [contenteditable=true]').first()).toBeVisible()
  await expect.poll(() => page.evaluate(() => { const e = document.querySelector<HTMLElement>('textarea, [contenteditable=true]')!; return (e as HTMLTextAreaElement).value ?? e.textContent })).toContain('לשמור על הדירה')
})

test('a sum does not lose the point that is on the paper', () => {
  test.skip(test.info().project.name === 'mobile', 'nothing of a screen in it')
  // Digits as plain strokes, 20 dots high, and a point of 4 dots after some of them
  const drawn = (digits: number, after: number[], tail = 0) => {
    const width = digits * 18 + 10, height = 40, data = new Uint8ClampedArray(width * height * 4).fill(255), ink = (x0: number, y0: number, w: number, h: number) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.fill(20, (y * width + x) * 4, (y * width + x) * 4 + 3) }
    for (let i = 0; i < digits; i++) { ink(6 + i * 18, 8, 10, 20); if (after.includes(i)) ink(17 + i * 18, 24, 4, 4 + tail) }
    return [{ data, width, height }, { x0: 5, y0: 8, x1: width - 5, y1: 28 }] as const
  }
  expect(withPoints(...drawn(5, [2]), '93800')).toBe('938.00')
  expect(withPoints(...drawn(6, [0, 3]), '2,39600')).toBe('2,396.00')
  // Read as a thin digit
  expect(withPoints(...drawn(2, [0]), '219')).toBe('2.9')
  // Nothing is there, or the text says something else
  expect(withPoints(...drawn(5, []), '80226')).toBe('80226')
  expect(withPoints(...drawn(5, [2]), '56.700')).toBe('56.700')
  expect(withPoints(...drawn(4, [1]), '93800')).toBe('93800')
  expect(oneNumber('21 5.50')).toBe('215.50')
  expect(oneNumber('12 30')).toBe('12 30')
})
