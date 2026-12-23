import { test, expect, type Page } from '@playwright/test'
import { makePdf, startEditing } from './fixtures'

/** Leaving without a file, deleting, and the recycle bin. */
const openDoc = async (page: Page) => {
  await page.goto('/#/', { waitUntil: 'networkidle' })
  await page.locator('input[type=file][accept*="pdf"]').first().setInputFiles({ name: 'book.pdf', mimeType: 'application/pdf', buffer: await makePdf(3) })
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
}
const draw = async (page: Page) => {
  await startEditing(page)
  await page.getByRole('button', { name: /^(ציור|עט)$/ }).click()
  const box = (await page.locator('#page-0').boundingBox())!
  await page.mouse.move(box.x + 80, box.y + 200)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 260, { steps: 6 })
  await page.mouse.up()
}
const goHome = async (page: Page, isMobile: boolean) => {
  if (isMobile) await page.getByRole('button', { name: 'עוד', exact: true }).click()
  await page.getByRole('button', { name: isMobile ? 'דף הבית' : 'דף ראשי' }).click()
}
const question = (page: Page) => page.getByRole('alertdialog', { name: 'לצאת בלי לשמור לקובץ?' })
/** From the list to the question, whichever list this is. */
const askDelete = async (page: Page, isMobile: boolean) => {
  if (isMobile) {
    await page.getByRole('button', { name: 'עוד על book.pdf' }).click()
    await page.getByRole('button', { name: 'מחיקה', exact: true }).click()
  } else {
    await page.locator('[data-doc]').first().hover()
    await page.getByRole('button', { name: 'בחירת book.pdf' }).click()
    await page.getByRole('button', { name: 'מחיקה', exact: true }).click()
  }
}

test('leaving asks only when there is work in no file', async ({ page, isMobile }) => {
  await openDoc(page)
  await goHome(page, isMobile)
  await expect(page.getByRole('button', { name: 'פתיחת קובץ' }).or(page.getByText('מה פותחים היום?')).first()).toBeVisible()
  await expect(question(page)).toHaveCount(0)

  await page.goto('/#/editor')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
  await draw(page)
  await goHome(page, isMobile)
  await expect(question(page)).toBeVisible()
  await question(page).getByRole('button', { name: 'להמשיך לערוך' }).click()
  await expect(question(page)).toHaveCount(0)
  expect(page.url()).toContain('/editor')

  // Saving from the question saves, and then leaves
  await goHome(page, isMobile)
  await question(page).getByRole('button', { name: 'שמירה לקובץ' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('dialog').getByRole('button', { name: /^(הורד|שמירה|אישור)$/ }).click()
  await download
  await expect(page).not.toHaveURL(/editor/)
})

test('work left behind is still there, and still asks', async ({ page, isMobile }) => {
  await openDoc(page)
  await draw(page)
  await goHome(page, isMobile)
  await question(page).getByRole('button', { name: 'יציאה בלי לשמור' }).click()
  await expect(page).not.toHaveURL(/editor/)
  await page.waitForTimeout(1500)
  await page.reload()
  await page.locator('[data-doc]').first().locator('.open, button.row').first().click()
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
  await goHome(page, isMobile)
  await expect(question(page)).toBeVisible()
})

test('a deleted document goes to the bin and comes back', async ({ page, isMobile }) => {
  await openDoc(page)
  await page.waitForTimeout(2200)
  await page.goto('/#/')
  await askDelete(page, isMobile)
  await page.getByRole('alertdialog').getByRole('button', { name: 'ביטול' }).click()
  await expect(page.locator('[data-doc]')).toHaveCount(1)

  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  if (!isMobile) await page.getByRole('button', { name: 'מחיקה', exact: true }).click()
  else await askDelete(page, isMobile)
  await page.getByRole('alertdialog').getByRole('button', { name: 'מחק' }).click()
  await expect(page.locator('[data-doc]')).toHaveCount(0)

  await page.goto('/#/bin')
  await page.reload()
  await page.getByRole('button', { name: 'שחזור book.pdf' }).click()
  await expect(page.getByText('סל המחזור ריק')).toBeVisible()
  await page.goto('/#/')
  await expect(page.locator('[data-doc]')).toHaveCount(1)
})

test('deleting for good asks first', async ({ page, isMobile }) => {
  await openDoc(page)
  await page.waitForTimeout(2200)
  await page.goto('/#/')
  await askDelete(page, isMobile)
  await page.getByRole('alertdialog').getByRole('button', { name: 'מחק' }).click()
  await expect(page.locator('[data-doc]')).toHaveCount(0)
  await page.goto('/#/bin')
  await page.getByRole('button', { name: 'ריקון הסל' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'ביטול' }).click()
  await expect(page.getByRole('button', { name: 'שחזור book.pdf' })).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'ריקון הסל' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'מחק לצמיתות' }).click()
  await expect(page.getByText('סל המחזור ריק')).toBeVisible()
})

test.describe('sheets under the finger', () => {
  test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'sheets are pulled on a phone'))

  /** A real finger, through the browser's own input, so scrolling is real too. */
  const swipe = async (page: Page, x: number, from: number, to: number, ms = 260) => {
    const cdp = await page.context().newCDPSession(page)
    const send = (type: string, y?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: y === undefined ? [] : [{ x, y }] })
    await send('touchStart', from)
    for (let i = 1; i <= 14; i++) { await send('touchMove', from + (to - from) * i / 14); await page.waitForTimeout(ms / 14) }
    await send('touchEnd')
  }
  const more = async (page: Page) => {
    await openDoc(page)
    await page.getByRole('button', { name: 'עוד', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'עוד' })
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700)
    return sheet
  }

  for (const [where, y] of [['a button', 230], ['a heading', 480], ['the drawings', 620]] as const) {
    test(`comes down from ${where}`, async ({ page }) => {
      const sheet = await more(page)
      await swipe(page, 200, y, y + 200)
      await expect(sheet).toHaveCount(0)
      // The finger that pulled did not also press what was under it
      expect(page.url()).toContain('/editor')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })
  }

  test('scrolls inside, and a short pull springs back', async ({ page }) => {
    const sheet = await more(page)
    await swipe(page, 200, 650, 250)
    await page.waitForTimeout(900)
    const top = await sheet.evaluate(el => el.scrollTop)
    expect(top).toBeGreaterThan(200)
    // Down again while there is something above: that scrolls, and stays open
    await swipe(page, 200, 300, 360, 400)
    await page.waitForTimeout(600)
    await expect(sheet).toBeVisible()
    expect(await sheet.evaluate(el => el.scrollTop)).toBeLessThan(top)

    await sheet.evaluate(el => { el.scrollTop = 0 })
    const before = (await sheet.boundingBox())!.y
    await swipe(page, 200, 300, 350, 500)
    await page.waitForTimeout(700)
    await expect(sheet).toBeVisible()
    expect(Math.abs((await sheet.boundingBox())!.y - before)).toBeLessThan(2)
  })
})
