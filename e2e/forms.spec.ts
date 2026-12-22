import { test, expect, type Page } from '@playwright/test'
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib'
import { readFileSync } from 'fs'
import { makeFormPdf, upload, confirmDownload, trackErrors } from './fixtures'

const bar = (page: Page) => page.getByRole('region', { name: 'טופס' })
async function open(page: Page, bytes: Buffer) {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'form.pdf', bytes, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
}
/** Opens the form and accepts the offer to find its fields. */
async function openFields(page: Page, bytes: Buffer) {
  await open(page, bytes)
  await bar(page).getByRole('button', { name: 'זיהוי השדות' }).click()
  await expect(page.locator('[data-field]').first()).toBeVisible()
}
async function save(page: Page) {
  await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
  const download = await confirmDownload(page)
  return readFileSync((await download.path())!)
}
/** Where a field is, in points of the page as it is seen. */
async function placeOf(page: Page, name: string, n = 0, width = 595) {
  const sheet = (await page.locator(`#page-${n}`).boundingBox())!, box = (await page.getByLabel(name, { exact: true }).boundingBox())!, k = sheet.width / width
  return [box.x - sheet.x, box.y - sheet.y, box.width, box.height].map(v => v / k)
}
/** Where the file has it, on a page that is not turned. */
async function rectOf(bytes: Buffer, name: string, height = 842) {
  const { x, y, width, height: h } = (await PDFDocument.load(bytes)).getForm().getField(name).acroField.getWidgets()[0].getRectangle()
  return [x, height - y - h, width, h]
}
const near = (got: number[], want: number[]) => got.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThan(0.6))

test.describe('PDF forms', () => {
  test('finding the fields is offered, and "no" is remembered', async ({ page, isMobile }) => {
    await open(page, await makeFormPdf())
    await expect(bar(page)).toContainText('2 השדות')
    await expect(page.locator('[data-field]')).toHaveCount(0)
    await bar(page).getByRole('button', { name: 'לא, תודה' }).click()
    await expect(bar(page)).toHaveCount(0)
    await expect(page.locator('[data-field]')).toHaveCount(0)

    // Coming back to the same work does not ask again
    await page.waitForTimeout(400)
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await page.waitForTimeout(1500)
    await page.goto('/#/')
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /form\.pdf/ }).first().click()
    await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(1200)
    await expect(bar(page)).toHaveCount(0)

    // And it can still be asked for
    if (isMobile) {
      await page.getByRole('button', { name: 'עוד', exact: true }).click()
      await page.getByRole('button', { name: 'מילוי הטופס' }).click()
    } else await page.getByRole('button', { name: 'טופס', exact: true }).click()
    await expect(page.getByLabel('applicant.name')).toBeVisible()
  })

  test('what was found can be let go of', async ({ page }) => {
    await openFields(page, await makeFormPdf())
    await bar(page).getByRole('button', { name: 'ביטול הזיהוי' }).click()
    await expect(page.locator('[data-field]')).toHaveCount(0)
    await expect(bar(page)).toHaveCount(0)
  })

  test('an answer is written exactly where its field is, and stays an answer in the file', async ({ page }) => {
    const errors = trackErrors(page)
    const blank = await makeFormPdf()
    await openFields(page, blank)
    const name = page.getByLabel('applicant.name'), agree = page.getByLabel('applicant.agree')
    for (const field of ['applicant.name', 'applicant.agree']) near(await placeOf(page, field), await rectOf(blank, field))

    await name.fill('ישראל ישראלי')
    await agree.click()
    await expect(agree).toHaveAttribute('aria-checked', 'true')
    const bytes = await save(page), out = await PDFDocument.load(bytes), form = out.getForm()
    expect(form.getTextField('applicant.name').getText()).toBe('ישראל ישראלי')
    expect(form.getCheckBox('applicant.agree').isChecked()).toBe(true)
    // Drawn by the field itself, for programs that do not draw fields by themselves
    const drawn = (out.getPage(0).node.Annots() as PDFArray).asArray().map(r => (out.context.lookup(r) as PDFDict).has(PDFName.of('AP')))
    expect(drawn).toEqual([true, true])

    // Opened again, the answers are there to be changed
    await page.reload()
    await openFields(page, bytes)
    await expect(name).toHaveValue('ישראל ישראלי')
    await expect(agree).toHaveAttribute('aria-checked', 'true')
    expect(errors).toEqual([])
  })

  test('the ink of an answer lands inside its field', async ({ page }) => {
    await openFields(page, await makeFormPdf())
    await page.getByLabel('applicant.name').fill('ישראל')
    const bytes = await save(page)
    await page.reload()
    await open(page, bytes) // as any other program would show it: nothing of ours over the page
    const ink = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('#page-0 canvas')!, k = c.width / 595, x = c.getContext('2d')!
      // Inside the frame of the field, on its right side, and around it
      const dark = (l: number, t: number, w: number, h: number) => { const d = x.getImageData(l * k, t * k, w * k, h * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 110 && d[i + 3] > 200) n++; return n }
      return { right: dark(290, 120, 66, 18), left: dark(66, 120, 200, 18), below: dark(50, 146, 320, 20), above: dark(50, 92, 320, 20) }
    })
    expect(ink.right).toBeGreaterThan(40)
    expect([ink.left, ink.below, ink.above]).toEqual([0, 0, 0])
  })

  test('a field on a turned page, and one with a cell for every digit', async ({ page }) => {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), form = doc.getForm()
    const flat = doc.addPage([595, 842]), id = form.createTextField('id')
    id.setMaxLength(9)
    id.enableCombing()
    id.addToPage(flat, { x: 100, y: 600, width: 180, height: 20, font })
    const side = doc.addPage([842, 595]), turned = form.createTextField('turned')
    side.setRotation(degrees(90))
    turned.addToPage(side, { x: 300, y: 100, width: 20, height: 200, font })
    const bytes = Buffer.from(await doc.save())
    await openFields(page, bytes)
    await page.getByLabel('id', { exact: true }).fill('1234567890')
    await expect(page.getByLabel('id', { exact: true })).toHaveValue('123456789')
    await page.getByLabel('id', { exact: true }).blur()
    const sheet = (await page.locator('#page-0').boundingBox())!, k = sheet.width / 595
    for (const [i, el] of (await page.locator('.cells i').all()).entries()) {
      const b = (await el.boundingBox())!
      expect(Math.abs((b.x + b.width / 2 - sheet.x) / k - (100 + 20 * i + 10))).toBeLessThan(1)
    }

    await page.locator('#page-1').scrollIntoViewIfNeeded()
    await expect(page.locator('#page-1 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
    // Turned a quarter to the right, what was up from the bottom is now in from the left
    const [x, top, width, height] = await rectOf(bytes, 'turned', 595)
    near(await placeOf(page, 'turned', 1), [595 - top - height, x, height, width])
  })

  test('typed answers come back with the resumed session', async ({ page }) => {
    await openFields(page, await makeFormPdf())
    await page.getByLabel('applicant.name').fill('בדיקה')
    // Leaving the app flushes the autosave — the same path a phone takes
    // when the tab is backgrounded
    await page.waitForTimeout(400)
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await page.waitForTimeout(2000)

    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForTimeout(1500)
    await page.getByRole('button', { name: /form\.pdf/ }).first().click()

    // The overlay only mounts once the page has finished rendering, which
    // takes noticeably longer on the phone-sized project
    await expect(page.getByLabel('applicant.name')).toHaveValue('בדיקה', { timeout: 30_000 })
  })
})
