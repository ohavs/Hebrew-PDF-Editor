import { test, expect, type Page } from '@playwright/test'
import { PDFDocument, PDFHexString, PDFName, StandardFonts, degrees, type PDFObject } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readFileSync } from 'fs'
import { confirmDownload, makePdf, trackErrors, upload } from './fixtures'

const N = (s: string) => PDFName.of(s), hex = (s: string) => PDFHexString.fromText(s)

/**
 * Drawings put together into one file, as other programs do it: in the contents
 * every sheet has the name of the file it came from, with its layout under it,
 * and every page has the number of its sheet. The fourth lies on its side. Then
 * two pages of text, which count from 1 again, with a heading in mid-page.
 */
const SHEETS = [['00_EX-1C-001', 'C001', 'C-001'], ['00_EX-1C-002', 'C002', 'C-002'], ['01_EX-1V-101', 'V101', 'V-101'], ['תוכנית פיתוח', 'Layout1', 'B-101']]
async function sheets() {
  const doc = await PDFDocument.create(), { context } = doc, font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [0, 1, 2, 3, 4, 5].map(i => { const p = doc.addPage(i === 3 ? [500, 700] : [700, 500]); if (i === 3) p.setRotation(degrees(270)); p.drawText(`SHEET ${i + 1}`, { x: 200, y: 240, size: 40, font }); return p })
  const to = (i: number, y = pages[i].getHeight()) => context.obj([pages[i].ref, N('XYZ'), 0, y, null])
  const top = context.nextRef(), refs = [...SHEETS, null, null].map(() => context.nextRef())
  const line = (i: number, title: string, o: Record<string, PDFObject | number>) => context.assign(refs[i], context.obj({ Title: hex(title), Parent: top, ...(i ? { Prev: refs[i - 1] } : {}), ...(refs[i + 1] ? { Next: refs[i + 1] } : {}), ...o }))
  SHEETS.forEach(([name, layout], i) => {
    const under = context.register(context.obj({ Title: hex(layout), Parent: refs[i], Dest: to(i) }))
    line(i, name, { Dest: to(i), First: under, Last: under, Count: 1 })
  })
  line(4, 'C-900', { Dest: to(4) }) // nothing but its number, written another way
  line(5, 'Heading in the middle', { Dest: to(5, 200) })
  context.assign(top, context.obj({ Type: 'Outlines', First: refs[0], Last: refs[5], Count: 10 }))
  doc.catalog.set(N('Outlines'), top)
  // In two halves, as large files keep them
  const half = (nums: unknown[]) => context.register(context.obj({ Nums: nums } as never))
  doc.catalog.set(N('PageLabels'), context.obj({ Kids: [
    half([0, context.obj({ P: hex('C-00'), S: N('D') }), 2, context.obj({ P: hex('V-'), S: N('D'), St: 101 })]),
    half([3, context.obj({ P: hex('B-101') }), 4, context.obj({ P: hex('C.900') }), 5, context.obj({ S: N('D') })]),
  ] }))
  return Buffer.from(await doc.save())
}
const labelsOf = async (bytes: Buffer): Promise<string[] | null> => (await getDocument({ data: new Uint8Array(bytes) }).promise).getPageLabels()
const organize = async (page: Page) => {
  await page.goto('/#/tools/organize', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, 'sheets.pdf', await sheets(), 'application/pdf')
  await expect(page.locator('[data-page-cell]')).toHaveCount(6)
}
/** Number, sheet and name of every page in the list */
const listed = (page: Page) => page.locator('[data-page-cell]').evaluateAll(all => all.map(c => ['.page-label', '.page-title'].map(q => c.querySelector(q)?.textContent ?? '').join('|')))
const saved = async (page: Page) => { await page.getByRole('button', { name: /הורד PDF/ }).click(); return readFileSync((await (await confirmDownload(page)).path())!) }
const NAMES = ['C-001|00_EX-1C-001', 'C-002|00_EX-1C-002', 'V-101|01_EX-1V-101', 'B-101|תוכנית פיתוח', 'C.900|', '|']

test.describe('what the file calls its pages', () => {
  test('is under their pictures', async ({ page, isMobile }) => {
    const errors = trackErrors(page)
    await page.goto('/#/editor', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'sheets.pdf', await sheets(), 'application/pdf')
    await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
    if (isMobile) {
      await page.getByRole('button', { name: 'עוד' }).click()
      await page.getByRole('button', { name: 'דפים', exact: true }).click()
      await expect.poll(() => listed(page)).toEqual(NAMES)
      for (const c of await page.locator('[data-page-cell]').all()) expect(await c.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    } else {
      await page.getByRole('button', { name: 'דפים ותוכן' }).click()
      const captions = page.locator('.page-caption')
      await expect.poll(() => captions.evaluateAll(all => all.map(c => [...c.children].map(e => e.textContent).join('|')))).toEqual(['1|C-001|00_EX-1C-001', '2|C-002|00_EX-1C-002', '3|V-101|01_EX-1V-101', '4|B-101|תוכנית פיתוח', '5|C.900', '6'])
    }
    expect(errors).toEqual([])
  })

  test('a long list of contents scrolls beside the document', async ({ page, isMobile }) => {
    const doc = await PDFDocument.create(), { context } = doc
    const pages = Array.from({ length: 60 }, () => doc.addPage([200, 150]))
    const top = context.nextRef(), refs = pages.map(() => context.nextRef())
    pages.forEach((p, i) => context.assign(refs[i], context.obj({ Title: hex(`גיליון ${i + 1}`), Parent: top, Dest: context.obj([p.ref, N('XYZ'), 0, 150, null]), ...(i ? { Prev: refs[i - 1] } : {}), ...(refs[i + 1] ? { Next: refs[i + 1] } : {}) })))
    context.assign(top, context.obj({ Type: 'Outlines', First: refs[0], Last: refs[59], Count: 60 }))
    doc.catalog.set(N('Outlines'), top)
    await page.goto('/#/editor', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'long.pdf', Buffer.from(await doc.save()), 'application/pdf')
    await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
    if (isMobile) {
      await page.getByRole('button', { name: 'עוד' }).click()
      await page.getByRole('dialog', { name: 'עוד' }).getByRole('button', { name: 'תוכן וסימניות' }).click()
    } else {
      await page.getByRole('button', { name: 'דפים ותוכן' }).click()
      await page.getByRole('button', { name: 'תוכן', exact: true }).click()
    }
    const list = page.getByRole('region', { name: 'תוכן העניינים' })
    await expect(list.locator('.go-to')).toHaveCount(60)
    await page.waitForTimeout(500)
    const first = (await list.locator('.go-to').first().boundingBox())!
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2)
    await expect(async () => {
      await page.mouse.wheel(0, 900)
      await expect(list.locator('.go-to').last()).toBeInViewport({ ratio: 1, timeout: 400 })
    }).toPass({ timeout: 10_000 })
    await list.locator('.go-to').last().click()
    await expect(page.locator('#page-59')).toBeInViewport()
  })

  test('is not made up for a file that says nothing', async ({ page }) => {
    await page.goto('/#/tools/organize', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'plain.pdf', await makePdf(2), 'application/pdf')
    await expect(page.locator('[data-page-cell]')).toHaveCount(2)
    await page.waitForTimeout(800)
    expect(await listed(page)).toEqual(['|', '|'])
    expect(await labelsOf(await saved(page))).toBeNull()
  })

  test('goes with them when a page is taken out and another is doubled', async ({ page }) => {
    await organize(page)
    await page.locator('[data-page-cell]').nth(1).getByLabel('מחק').click()
    await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
    await expect(page.locator('[data-page-cell]')).toHaveCount(5)
    await page.locator('[data-page-cell]').nth(1).getByLabel('שכפל').click()
    await expect(page.locator('[data-page-cell]')).toHaveCount(6)
    expect(await labelsOf(await saved(page))).toEqual(['C-001', 'V-101', 'V-101', 'B-101', 'C.900', '1'])
  })

  test('stays theirs when pages are put between them', async ({ page }) => {
    await organize(page)
    await page.getByLabel('קובץ להוספה').setInputFiles({ name: 'more.pdf', mimeType: 'application/pdf', buffer: await sheets() })
    await page.getByRole('dialog').getByRole('textbox').fill('3')
    await page.getByRole('button', { name: 'הוספה', exact: true }).click()
    await expect(page.locator('[data-page-cell]')).toHaveCount(7)
    const now = await labelsOf(await saved(page))
    // One more V-101, and all the others as they were
    expect(now!.filter(l => l === 'V-101')).toHaveLength(2)
    expect(now!.filter((l, i) => l !== 'V-101' || now!.indexOf(l) !== i)).toEqual(expect.arrayContaining(['C-001', 'C-002', 'B-101', 'C.900', '1']))
  })

  test('stays theirs after a blank page', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'from the menu beside the pages, on a PC')
    await page.goto('/#/editor', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'sheets.pdf', await sheets(), 'application/pdf')
    await page.getByRole('button', { name: 'דפים ותוכן' }).click()
    await page.locator('[data-thumb-item]').nth(1).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'הוסף דף ריק אחרי' }).click()
    await expect(page.locator('.page-caption')).toHaveCount(7)
    await expect.poll(() => page.locator('.page-caption').evaluateAll(all => all.map(c => c.querySelector('b')?.textContent ?? ''))).toEqual(['C-001', 'C-002', '', 'V-101', 'B-101', 'C.900', ''])
    await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
    expect(await labelsOf(readFileSync((await (await confirmDownload(page)).path())!))).toEqual(['C-001', 'C-002', '', 'V-101', 'B-101', 'C.900', '1'])
  })
})
