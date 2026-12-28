import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'fs'
import { PDFDocument } from 'pdf-lib'
import { confirmDownload, makeStampedPdf, makeTextPdf, RED_SQUARE_PNG, startEditing, trackErrors, upload } from './fixtures'

/** What was put on the pages goes along with them, whatever is done with the pages, and can still be changed. */

const box = (page: Page) => page.locator('[data-object][data-kind=textbox]')
const go = async (page: Page, to: string) => { await page.evaluate(to => { location.hash = to }, `#/${to}`); await page.waitForTimeout(600) }
const cells = (page: Page) => page.locator('[data-page-cell]')

/** Opens a document and writes something on one of its pages. */
async function written(page: Page, isMobile: boolean, bytes: Buffer, on: number, words = 'הערה שלי') {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'pages.pdf', bytes, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await startEditing(page)
  await page.getByRole(isMobile ? 'navigation' : 'toolbar', { name: 'כלים' }).getByRole('button', { name: 'טקסט', exact: true }).click()
  const paper = page.locator(`#page-${on}`)
  await paper.scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  const at = (await paper.boundingBox())!, view = page.viewportSize()!
  await page.mouse.click(at.x + at.width * 0.7, Math.min(view.height * 0.6, at.y + at.height * 0.45))
  await expect(page.locator('textarea[data-typing]')).toBeVisible()
  await page.keyboard.type(words)
  await page.keyboard.press('Escape')
  await expect(box(page)).toHaveText(words)
}
/** On which pages the boxes are, and what they say */
const where = async (page: Page) => { await go(page, 'editor'); await expect(page.locator('#page-0')).toBeVisible(); return box(page).evaluateAll(all => all.map(e => `${e.closest('[id^=page-]')!.id}: ${e.textContent}`).sort()) }
async function saved(page: Page) {
  await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
  return PDFDocument.load(readFileSync((await (await confirmDownload(page)).path())!))
}
const three = () => makeTextPdf([['First'], ['Second'], ['Third']])

test('a page is deleted: what was written on another one goes with it, and can still be changed', async ({ page, isMobile }) => {
  const errors = trackErrors(page)
  await written(page, isMobile, await three(), 1)
  await go(page, 'tools/organize')
  await cells(page).first().getByLabel('מחק').click()
  await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
  await expect(cells(page)).toHaveCount(2)
  expect(await where(page)).toEqual(['page-0: הערה שלי'])
  await startEditing(page)
  // Once to take hold of it, once more to write in it
  await box(page).scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  const at = (await box(page).boundingBox())!, press = () => page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
  await press()
  if (!await page.locator('textarea[data-typing]').count()) await press()
  await expect(page.locator('textarea[data-typing]')).toBeVisible()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' ועוד')
  await page.keyboard.press('Escape')
  expect(await where(page)).toEqual(['page-0: הערה שלי ועוד'])
  expect((await saved(page)).getPageCount()).toBe(2)
  expect(errors).toEqual([])
})

test('a page is copied: the copy has words of its own, and a step back finds the right page', async ({ page, isMobile }) => {
  const errors = trackErrors(page)
  await written(page, isMobile, await three(), 1)
  await go(page, 'tools/organize')
  await cells(page).nth(1).getByLabel('שכפל').click()
  await expect(cells(page)).toHaveCount(4)
  expect(await where(page)).toEqual(['page-1: הערה שלי', 'page-2: הערה שלי'])
  await startEditing(page)
  await box(page).first().scrollIntoViewIfNeeded()
  await box(page).first().click()
  await expect(page.locator('[data-frame]')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(box(page)).toHaveCount(1)
  expect(await where(page)).toEqual(['page-2: הערה שלי'])
  await page.getByRole('button', { name: /^בטל/ }).first().click()
  expect(await where(page)).toEqual(['page-1: הערה שלי', 'page-2: הערה שלי'])
  expect(errors).toEqual([])
})

test('an empty page, the other way round, on the side: it is all still there', async ({ page, isMobile }) => {
  const errors = trackErrors(page)
  await written(page, isMobile, await three(), 1)
  await go(page, 'tools/organize')
  await page.getByRole('button', { name: 'דף ריק' }).click()
  await expect(cells(page)).toHaveCount(4)
  await go(page, 'tools/reverse')
  await page.getByRole('button', { name: /הפוך סדר/ }).click()
  await expect(page.getByText('סדר הדפים הופך')).toBeVisible()
  const now = await where(page)
  expect(now).toHaveLength(1)
  await go(page, 'tools/organize')
  await page.getByRole('button', { name: 'סובב הכל' }).click()
  await page.waitForTimeout(800)
  expect(await where(page)).toEqual(now)
  expect((await saved(page)).getPages().map(p => p.getRotation().angle)).toEqual([90, 90, 90, 90])
  expect(errors).toEqual([])
})

test('pictures are added as pages, and marks are taken out: nothing that was written is lost', async ({ page, isMobile }) => {
  const errors = trackErrors(page)
  await written(page, isMobile, await makeStampedPdf(2), 0)
  await go(page, 'tools/marks')
  await page.getByRole('button', { name: /^הסר .*ופתח בעורך/ }).click()
  await expect(page.getByText(/^הוסרו \d+ סימנים/)).toBeVisible()
  expect(await where(page)).toEqual(['page-0: הערה שלי'])
  await go(page, 'tools/from-image')
  await page.locator('input[type=file][accept*=png]').last().setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(RED_SQUARE_PNG.split(',')[1], 'base64') })
  await page.getByRole('button', { name: 'הוסף למסמך הנוכחי' }).click()
  await page.waitForTimeout(1500)
  expect(await where(page)).toEqual(['page-0: הערה שלי'])
  expect((await saved(page)).getPageCount()).toBe(3)
  expect(errors).toEqual([])
})
