import { test, expect, type Page } from '@playwright/test'
import { PDFDocument, PDFArray, PDFDict, PDFName, PDFNumber, degrees, rgb } from 'pdf-lib'
import { readFileSync } from 'fs'
import { confirmDownload, trackErrors, upload } from './fixtures'

/** A4 pages with a red box at 100,600 (200 wide, 100 high), and a link right on it. The second lies on its side. */
async function boxes() {
  const doc = await PDFDocument.create()
  for (let i = 0; i < 3; i++) {
    const page = doc.addPage([600, 800])
    page.drawRectangle({ x: 100, y: 600, width: 200, height: 100, color: rgb(1, 0, 0) })
    const link = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [100, 600, 300, 700], Border: [0, 0, 0], A: { S: 'URI', URI: 'x:y' } })
    page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(link)]))
    if (i === 1) page.setRotation(degrees(90))
  }
  return Buffer.from(await doc.save())
}
const open = async (page: Page) => {
  await page.goto('/#/tools/crop', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, 'boxes.pdf', await boxes(), 'application/pdf')
  await expect(page.locator('.cropper img')).toBeVisible()
}
const saved = async (page: Page) => {
  await expect(page.locator('.view')).toHaveCount(1)
  await page.getByRole('button', { name: /הורד PDF/ }).click()
  return PDFDocument.load(readFileSync((await (await confirmDownload(page)).path())!))
}
const box = (doc: PDFDocument, i: number) => { const b = doc.getPage(i).getCropBox(); return [b.x, b.y, b.width, b.height].map(Math.round) }
const link = (doc: PDFDocument, i: number) => {
  const note = doc.getPage(i).node.Annots()!.lookup(0, PDFDict)
  return note.lookup(PDFName.of('Rect'), PDFArray).asArray().map(n => Math.round((n as PDFNumber).asNumber()))
}
/** Where the red is on a page as it is drawn, in parts of the page. */
const red = (page: Page) => page.locator('.cropper img').evaluate(async (img: HTMLImageElement) => {
  await img.decode()
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
  const x = c.getContext('2d')!; x.drawImage(img, 0, 0)
  const { data } = x.getImageData(0, 0, c.width, c.height), at = [1, 1, 0, 0]
  for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 90) {
    const px = (i / 4 % c.width) / c.width, py = Math.floor(i / 4 / c.width) / c.height
    at[0] = Math.min(at[0], px); at[1] = Math.min(at[1], py); at[2] = Math.max(at[2], px); at[3] = Math.max(at[3], py)
  }
  return at.map(v => Math.round(v * 100) / 100)
})
const slider = (page: Page, name: string) => page.getByRole('slider', { name, exact: true })
const press = async (page: Page, name: string, key: string, times: number) => { await slider(page, name).focus(); for (let i = 0; i < times; i++) await page.keyboard.press(key) }

test.describe('cropping and resizing pages', () => {
  test('the empty sides go, on pages that stand and on pages that lie', async ({ page }) => {
    const errors = trackErrors(page)
    await open(page)
    await page.getByRole('button', { name: 'חיתוך השוליים הריקים' }).click()
    // The box is at another place on the page that lies, so each side keeps what one of them needs
    await expect(slider(page, 'חיתוך למעלה')).not.toHaveAttribute('aria-valuenow', '0')
    await page.getByRole('button', { name: /^חיתוך הד(ף|פים)$/ }).click()
    await expect(page.getByText('3 דפים נחתכו')).toBeVisible()
    const doc = await saved(page)
    for (let i = 0; i < 3; i++) {
      const [x, y, w, h] = box(doc, i)
      expect(x).toBeLessThanOrEqual(100); expect(y).toBeLessThanOrEqual(600)
      expect(x + w).toBeGreaterThanOrEqual(300); expect(y + h).toBeGreaterThanOrEqual(700)
      expect(w * h).toBeLessThan(600 * 800 * 0.8)
    }
    expect(errors).toEqual([])
  })

  test('a side goes by the page as it is seen, only where asked, and comes back', async ({ page }) => {
    await open(page)
    await page.getByRole('button', { name: 'הדף הבא' }).click()
    await page.getByRole('button', { name: 'בדף 2' }).click()
    await press(page, 'חיתוך למעלה', 'ArrowDown', 10)
    await page.getByRole('button', { name: /^חיתוך הד(ף|פים)$/ }).click()
    await expect(page.getByText('הדף נחתך')).toBeVisible()
    // Turned a quarter clockwise, the top of what is seen is the left of the paper
    let doc = await saved(page)
    expect([0, 1, 2].map(i => box(doc, i))).toEqual([[0, 0, 600, 800], [60, 0, 540, 800], [0, 0, 600, 800]])
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'החזרת מה שנחתך' }).click()
    await expect(page.getByText('מה שהוסתר חזר')).toBeVisible()
    doc = await saved(page)
    expect(box(doc, 1)).toEqual([0, 0, 600, 800])
  })

  test('the frame follows the finger', async ({ page }) => {
    await open(page)
    await page.locator('.cropper').evaluate(el => el.scrollIntoView({ block: 'center' }))
    const paper = (await page.locator('.cropper').boundingBox())!, hold = (await page.locator('[data-hold="bottom-left"]').boundingBox())!
    const x = hold.x + hold.width / 2, y = hold.y + hold.height / 2
    expect([Math.round(x - paper.x), Math.round(y - paper.y - paper.height)]).toEqual([0, 0])
    await page.mouse.move(x, y); await page.mouse.down()
    await page.mouse.move(x + paper.width / 4, y - paper.height / 5, { steps: 4 }); await page.mouse.up()
    await expect(slider(page, 'חיתוך משמאל')).toHaveAttribute('aria-valuenow', '25')
    await expect(slider(page, 'חיתוך למטה')).toHaveAttribute('aria-valuenow', '20')
    await expect(slider(page, 'חיתוך למעלה')).toHaveAttribute('aria-valuenow', '0')
    // The whole frame moves without changing its size
    await page.mouse.move(paper.x + paper.width / 2, paper.y + paper.height / 2); await page.mouse.down()
    await page.mouse.move(paper.x + paper.width / 2 - 300, paper.y + paper.height / 2, { steps: 4 }); await page.mouse.up()
    await expect(slider(page, 'חיתוך משמאל')).toHaveAttribute('aria-valuenow', '0')
    await expect(slider(page, 'חיתוך מימין')).toHaveAttribute('aria-valuenow', '25')
  })

  test('pages go to another size, with the links on them, and what was cropped stays hidden', async ({ page }) => {
    const errors = trackErrors(page)
    await open(page)
    // Half of the box is cropped away first
    await press(page, 'חיתוך משמאל', 'ArrowRight', 33)
    await page.getByRole('button', { name: /^חיתוך הד(ף|פים)$/ }).click()
    await expect(page.getByText('3 דפים נחתכו')).toBeVisible()
    await page.getByRole('button', { name: 'גודל הדף' }).click()
    await page.getByRole('radio', { name: /^A5/ }).click()
    await page.getByRole('button', { name: 'שינוי הגודל' }).click()
    await expect(page.getByText('הגודל של 3 דפים השתנה')).toBeVisible()
    await expect(page.getByText(/14\.8 × 21 .*A5/)).toBeVisible()
    // 402 × 800 on 420 × 595: by the height, with a margin at the sides
    const s = 595.28 / 800, side = (419.53 - 402 * s) / 2, at = (x: number) => (side + (x - 198) * s) / 419.53
    await expect.poll(() => red(page)).toEqual([at(198), 0.13, at(300), 0.25].map(v => expect.closeTo(v, 1)))
    const doc = await saved(page)
    // The second is kept on its side, and what is left of it is seen standing
    expect(doc.getPages().map(p => [p.getWidth(), p.getHeight()].map(Math.round))).toEqual([[420, 595], [595, 420], [420, 595]])
    const want = [side + (100 - 198) * s, 600 * s, side + (300 - 198) * s, 700 * s].map(Math.round)
    link(doc, 0).forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(1))
    expect(errors).toEqual([])
  })
})
