import { test, expect } from '@playwright/test'
import { PDFDocument, PDFName } from 'pdf-lib'
import { readFileSync } from 'fs'
import { confirmDownload, trackErrors, RED_SQUARE_PNG } from './fixtures'

async function newDocument(page: import('@playwright/test').Page, pages = 1) {
  await page.goto('/#/create', { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  if (pages !== 1) {
    await page.getByLabel('מספר עמודים').fill(String(pages))
  }
  await page.getByRole('button', { name: 'צור מסמך' }).click()
  await page.waitForTimeout(3000)
}

/** Drop a file onto an element by synthesising a DataTransfer in the page. */
async function dropImageOnPage(page: import('@playwright/test').Page, dataUrl: string) {
  const box = (await page.locator('#page-0').boundingBox())!
  await page.evaluate(async ({ dataUrl, x, y }) => {
    const blob = await (await fetch(dataUrl)).blob()
    const file = new File([blob], 'dropped.png', { type: 'image/png' })
    const dt = new DataTransfer()
    dt.items.add(file)
    const target = document.elementFromPoint(x, y)!
    for (const type of ['dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, {
        bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt,
      }))
    }
  }, { dataUrl, x: box.x + box.width / 2, y: box.y + box.height / 2 })
  await page.waitForTimeout(1200)
}

/** All the settings of what is selected: in a sheet on a phone, beside the page on a PC. */
async function openSettings(page: import('@playwright/test').Page, isMobile: boolean) {
  if (!isMobile) return page.getByRole('complementary', { name: 'הגדרות הכלי' })
  await page.getByRole('button', { name: 'הגדרות כלי' }).click()
  return page.getByRole('dialog', { name: 'הגדרות כלי' })
}
async function closeSettings(page: import('@playwright/test').Page, isMobile: boolean) {
  if (!isMobile) return
  await page.locator('.grab').click()
  await expect(page.getByRole('dialog', { name: 'הגדרות כלי' })).toHaveCount(0)
}

test.describe('PDF authoring', () => {
  test('creates a blank document you can immediately edit', async ({ page }) => {
    const errors = trackErrors(page)
    await newDocument(page, 3)

    // Real pages, rendered, with the whole editor around them
    await expect(page.locator('#page-0 canvas.pdf-canvas')).toBeVisible()
    await expect(page.locator('#page-2')).toBeVisible()

    // ...and the result is a genuine PDF with the pages that were asked for
    await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
    const download = await confirmDownload(page)
    const doc = await PDFDocument.load(readFileSync((await download.path())!))
    expect(doc.getPageCount()).toBe(3)
    // A4 portrait, in points
    expect(Math.round(doc.getPage(0).getWidth())).toBe(595)
    expect(Math.round(doc.getPage(0).getHeight())).toBe(842)
    expect(errors).toEqual([])
  })

  test('goes to be printed, and is there after it', async ({ page, isMobile }) => {
    const errors = trackErrors(page)
    await newDocument(page, 2)
    // From the button, as a person would: the editor is still leaving when the paper comes
    if (isMobile) {
      await page.getByRole('button', { name: 'עוד', exact: true }).click()
      await page.getByRole('button', { name: 'הדפס', exact: true }).click()
    } else await page.getByRole('button', { name: 'הדפסה', exact: true }).click()
    await expect(page.locator('.paper img')).toHaveCount(2)
    await expect(page).toHaveURL(/print/)
    await page.waitForTimeout(700) // until the editor has left

    await expect(page.locator('.paper img')).toHaveCount(2)
    await page.getByRole('button', { name: 'חזור', exact: true }).click()
    await expect(page).toHaveURL(/create/)
    await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(2)
    expect(errors).toEqual([])
  })

  test('a dropped picture becomes a movable object that reaches the file', async ({ page }) => {
    const errors = trackErrors(page)
    await newDocument(page)

    await dropImageOnPage(page, RED_SQUARE_PNG)
    const object = page.locator('[data-object][data-kind=image]')
    await expect(object).toHaveCount(1)

    // Dragging moves it
    const before = (await object.boundingBox())!
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
    await page.mouse.down()
    await page.mouse.move(before.x + before.width / 2 + 90, before.y + before.height / 2 + 60, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(400)
    const after = (await object.boundingBox())!
    expect(after.x).not.toBeCloseTo(before.x, 0)

    // ...and it is really in the exported PDF, as an image XObject
    await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
    const download = await confirmDownload(page)
    const out = await PDFDocument.load(readFileSync((await download.path())!))
    const xobjects = out.getPage(0).node.Resources()?.lookup(PDFName.of('XObject')) as any
    expect(xobjects?.keys().length).toBeGreaterThanOrEqual(1)

    expect(errors).toEqual([])
  })

  test('pasted text lands on the page as an editable box', async ({ page }) => {
    await newDocument(page)

    const box = (await page.locator('#page-0').boundingBox())!
    // Put the pointer over the page so the paste knows where to go
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
    await page.evaluate(() => {
      const dt = new DataTransfer()
      dt.setData('text/plain', 'שלום מהלוח')
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
    await page.waitForTimeout(1000)

    await expect(page.getByText('שלום מהלוח')).toBeVisible()
  })

  test('text boxes carry the advanced layout settings into the file', async ({ page, isMobile }) => {
    const errors = trackErrors(page)
    await newDocument(page)

    await page.getByRole('button', { name: 'טקסט', exact: true }).first().click()
    const pageBox = (await page.locator('#page-0').boundingBox())!
    await page.mouse.click(pageBox.x + pageBox.width / 2, pageBox.y + 200)
    await expect(page.locator('textarea[data-typing]')).toBeFocused()
    await page.keyboard.type('כותרת מעוצבת')

    const settings = await openSettings(page, isMobile)
    await expect(settings.getByText('גובה שורה')).toBeVisible()
    await settings.getByLabel('סיבוב').fill('20')
    await settings.getByLabel('ריווח אותיות').fill('3')
    await settings.getByRole('group', { name: 'רקע' }).getByRole('button', { name: 'צהוב' }).click()
    await closeSettings(page, isMobile)

    // The box on screen really is turned, spaced and filled
    const box = page.locator('[data-object][data-kind=textbox]')
    if (await page.locator('textarea[data-typing]').count()) await page.keyboard.press('Escape')
    await expect(box).toHaveText('כותרת מעוצבת')
    const shown = await box.evaluate(el => {
      const all = [el, ...el.querySelectorAll('*')].map(e => getComputedStyle(e))
      return { turned: all.some(c => c.transform !== 'none' && !c.transform.startsWith('matrix(1, 0, 0, 1')), spaced: all.some(c => c.letterSpacing !== 'normal' && parseFloat(c.letterSpacing) > 0), filled: all.some(c => c.backgroundColor !== 'rgba(0, 0, 0, 0)') }
    })
    expect(shown).toEqual({ turned: true, spaced: true, filled: true })

    // ...and the document still exports cleanly with the text in it
    await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
    const download = await confirmDownload(page)
    const out = await PDFDocument.load(readFileSync((await download.path())!))
    const xobjects = out.getPage(0).node.Resources()?.lookup(PDFName.of('XObject')) as any
    expect(xobjects?.keys().length).toBeGreaterThanOrEqual(1)
    expect(errors).toEqual([])
  })

  test('pages can be added without flattening the work in progress', async ({ page }) => {
    const errors = trackErrors(page)
    await newDocument(page)
    await dropImageOnPage(page, RED_SQUARE_PNG)
    await expect(page.locator('[data-object][data-kind=image]')).toHaveCount(1)

    await page.getByRole('button', { name: 'הוסף עמוד', exact: true }).click()
    await page.waitForTimeout(3500)

    // Two pages now — and the picture is still a live object, not baked flat
    await expect(page.locator('#page-1')).toBeVisible()
    await expect(page.locator('[data-object][data-kind=image]')).toHaveCount(1)

    await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
    const download = await confirmDownload(page)
    const out = await PDFDocument.load(readFileSync((await download.path())!))
    expect(out.getPageCount()).toBe(2)
    expect(errors).toEqual([])
  })

  test('dragging snaps to the page centre and shows the guide', async ({ page }) => {
    const errors = trackErrors(page)
    await newDocument(page)
    await dropImageOnPage(page, RED_SQUARE_PNG)
    const object = page.locator('[data-object][data-kind=image]')
    await expect(object).toHaveCount(1)

    // Park it well away from the middle, then drag back to just-off-centre
    const pageBox = (await page.locator('#page-0').boundingBox())!
    const centreX = pageBox.x + pageBox.width / 2
    const start = (await object.boundingBox())!
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(pageBox.x + 80, pageBox.y + 300, { steps: 8 })
    // A few pixels short of the centre line — inside the snapping slack
    await page.mouse.move(centreX + 4, pageBox.y + 300, { steps: 8 })
    await page.waitForTimeout(200)

    // The guide is drawn while the drag is live
    await expect(page.locator('[data-align-guide="x"]')).toBeVisible()
    await page.mouse.up()
    await page.waitForTimeout(400)

    // ...and the object really landed centred, not 4px off
    const dropped = (await object.boundingBox())!
    expect(Math.abs((dropped.x + dropped.width / 2) - centreX)).toBeLessThan(1.5)
    // The guide goes away once the gesture is over
    await expect(page.locator('[data-align-guide]')).toHaveCount(0)

    expect(errors).toEqual([])
  })

  test('objects can be duplicated, restacked and nudged', async ({ page, isMobile }) => {
    const errors = trackErrors(page)
    await newDocument(page)
    await dropImageOnPage(page, RED_SQUARE_PNG)
    const pictures = page.locator('[data-object][data-kind=image]')
    await expect(pictures).toHaveCount(1)

    // Duplicate: the copy is offset, and it is the one now selected
    await page.getByRole('button', { name: 'שכפול', exact: true }).first().click()
    await expect(pictures).toHaveCount(2)
    const first = (await pictures.nth(0).boundingBox())!, second = (await pictures.nth(1).boundingBox())!
    expect(Math.round(second.x - first.x)).not.toBe(0)

    // The arrows move it by one point a press
    const scale = (await page.locator('#page-0').boundingBox())!.width / 595
    const beforeNudge = (await pictures.last().boundingBox())!
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await expect.poll(async () => ((await pictures.last().boundingBox())!.y - beforeNudge.y) / scale).toBeCloseTo(2, 0)

    // Restacking reorders the DOM, which is what decides what paints on top
    const order = () => pictures.evaluateAll(els => els.map(e => e.getAttribute('data-object')))
    const idsBefore = await order()
    const settings = await openSettings(page, isMobile)
    await settings.getByRole('button', { name: 'שליחה לרקע' }).click()
    await closeSettings(page, isMobile)
    const idsAfter = await order()
    expect(idsAfter).toEqual([...idsBefore].reverse())

    expect(errors).toEqual([])
  })

  test('every size can be seen and chosen, and nothing is wider than the screen', async ({ page }) => {
    await page.goto('/#/create', { waitUntil: 'networkidle' })
    const sizes = page.getByRole('group', { name: 'גודל דף' })
    await expect(sizes.getByRole('button')).toHaveCount(8)
    const { width } = page.viewportSize()!
    for (const b of await sizes.getByRole('button').all()) {
      const box = (await b.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
    }
    await sizes.getByRole('button', { name: 'A3' }).click()
    await expect(sizes.getByRole('button', { name: 'A3' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('297 × 420')).toBeVisible()
  })

  test('the form ends with its button, also in a low window', async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 })
    await page.goto('/#/create', { waitUntil: 'networkidle' })
    const make = page.getByRole('button', { name: 'צור מסמך' })
    await expect(make).toBeVisible()
    // As far down as it goes: an empty screen used to follow, and the button was gone
    await page.locator('.pdf-scroll-container').evaluate(e => e.scrollTo(0, e.scrollHeight))
    await expect(make).toBeInViewport({ ratio: 1 })
    await make.click()
    await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  })
})
