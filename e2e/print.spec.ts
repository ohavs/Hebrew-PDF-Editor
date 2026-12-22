import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { makePdf, upload, trackErrors } from './fixtures'

declare global { interface Window { __sheets?: { images: number; blanks: number; gray: boolean; page: string } } }

/** The printing page, with the browser's own window replaced by a note of what it got. */
async function openPrint(page: Page, pdf: Buffer) {
  await page.addInitScript(() => {
    window.print = () => {
      const sheets = document.querySelector('#print-sheets')!
      window.__sheets = {
        images: sheets.querySelectorAll('img').length, blanks: sheets.querySelectorAll('div').length,
        gray: sheets.classList.contains('gray'), page: [...document.querySelectorAll('style')].at(-1)!.textContent!,
      }
    }
  })
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, 'doc.pdf', pdf, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
  await page.goto('/#/print')
  await expect(page.locator('.paper img').first()).toBeVisible()
}

const choose = (page: Page, group: string, option: string) =>
  page.getByRole('group', { name: group }).getByRole('button', { name: option, exact: true }).click()
const print = async (page: Page) => {
  await page.getByRole('button', { name: 'המשך לבחירת מדפסת' }).click()
  await expect.poll(() => page.evaluate(() => !!window.__sheets)).toBe(true)
  return page.evaluate(() => window.__sheets!)
}

test.describe('printing', () => {
  test('every page goes on a sheet of its own', async ({ page, isMobile }) => {
    const errors = trackErrors(page)
    await openPrint(page, await makePdf(3))
    await expect(page.locator('.paper')).toHaveCount(3)
    expect(await print(page)).toMatchObject({ images: 3, blanks: 0, gray: false })
    if (!isMobile) {
      const sheets = await PDFDocument.load(await page.pdf({ format: 'A4', preferCSSPageSize: true }))
      expect(sheets.getPageCount()).toBe(3)
    }
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await expect(page.locator('#print-sheets')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('two to a sheet, both sides, twice, in black and white', async ({ page }) => {
    await openPrint(page, await makePdf(5))
    await choose(page, 'עמודים על כל דף', '2')
    await choose(page, 'צבע', 'שחור-לבן')
    await page.getByRole('switch', { name: 'משני צידי הנייר' }).click()
    await page.getByRole('button', { name: 'עוד אחד' }).click()
    // Five pages are three sides, two sheets, and all of it twice
    await expect(page.locator('.paper.land')).toHaveCount(3)
    await expect(page.getByText('4 דפי נייר')).toBeVisible()
    // The second copy must not begin on the back of the first
    expect(await print(page)).toMatchObject({ images: 6, blanks: 1, gray: true, page: expect.stringContaining('landscape') })
  })

  test('only some of the pages', async ({ page }) => {
    await openPrint(page, await makePdf(5))
    await choose(page, 'דפים', 'זוגיים')
    await expect(page.locator('.paper')).toHaveCount(2)
    await choose(page, 'דפים', 'ראשון')
    await expect(page.getByText('דף נייר אחד')).toBeVisible()
    expect((await print(page)).images).toBe(1)
  })
})
