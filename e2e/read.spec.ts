import { test, expect, type Browser, type Page } from '@playwright/test'
import { makeTextPdf, trackErrors, upload } from './fixtures'

/** Reading: marking words and taking them along, in the order they are read. */

async function hebrewPdf(browser: Browser, body: string): Promise<Buffer> {
  const page = await browser.newPage()
  await page.setContent(`<html dir="rtl"><body style="margin:0;font:16px/2 Arial, 'DejaVu Sans', sans-serif">${body}</body></html>`)
  const bytes = await page.pdf({ width: '595px', height: '842px', margin: { top: '40px', left: '40px', right: '40px', bottom: '40px' } })
  await page.close()
  return bytes
}
async function open(page: Page, bytes: Buffer) {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'read.pdf', bytes, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
}
const marked = (page: Page) => page.locator('.selected-text i')
/** Where a point of the page, from 0 to 1, is on the window. */
async function onPage(page: Page, n = 0) {
  const box = (await page.locator(`#page-${n}`).boundingBox())!
  return (x: number, y: number) => [box.x + x * box.width, box.y + y * box.height] as const
}
async function copied(page: Page) {
  // Not every machine that runs these has a clipboard to read
  return page.evaluate(() => {
    const data = new DataTransfer()
    document.body.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
    return data.getData('text/plain')
  })
}
async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 10 })
  await page.mouse.up()
}
const LINES = '<div>שלום לכולם וברוכים הבאים</div><div>החוזה נחתם ב־12/2026 עם Adobe Acrobat בתל אביב</div><div>סוף דבר</div>'

test.describe('with the mouse', () => {
  test.beforeEach(({ isMobile }) => test.skip(!!isMobile, 'there is no mouse on a phone'))

  test('Hebrew, English and numbers of one line are copied in the order they are read', async ({ page, browser }) => {
    const errors = trackErrors(page)
    await open(page, await hebrewPdf(browser, LINES))
    await page.keyboard.press('Control+a')
    expect(await copied(page)).toBe('שלום לכולם וברוכים הבאים\nהחוזה נחתם ב־12/2026 עם Adobe Acrobat בתל אביב\nסוף דבר')
    await page.keyboard.press('Escape')
    await expect(marked(page)).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('dragging marks from letter to letter, twice takes a word and three times the line', async ({ page }) => {
    await open(page, await makeTextPdf([['First line of words', 'Second line here']]))
    const at = await onPage(page), y1 = 1 - 764 / 842, y2 = 1 - 736 / 842
    await drag(page, at(0.05, y1), at(0.9, y2))
    expect(await copied(page)).toBe('')   // It began on empty paper
    await drag(page, at(0.102, y1), at(0.9, y2))
    expect(await copied(page)).toBe('First line of words\nSecond line here')
    await expect(page.getByRole('toolbar', { name: 'פעולות על הטקסט' })).toBeVisible()
    await page.mouse.click(...at(0.5, 0.6))
    await expect(marked(page)).toHaveCount(0)
    await page.mouse.dblclick(...at(0.115, y1))
    expect(await copied(page)).toBe('First')
    await page.waitForTimeout(500)
    await page.mouse.click(...at(0.115, y1), { clickCount: 3 })
    expect(await copied(page)).toBe('First line of words')
  })

  test('from one page on to the next', async ({ page }) => {
    await open(page, await makeTextPdf([['Page one'], ['Page two']]))
    const one = await onPage(page), y = 1 - 764 / 842
    await page.mouse.move(...one(0.102, y))
    await page.mouse.down()
    // Down to the edge, where the pages roll on by themselves
    const view = page.viewportSize()!
    await page.mouse.move(700, view.height - 12, { steps: 6 })
    await expect.poll(async () => (await page.locator('#page-1').boundingBox())!.y, { timeout: 15_000 }).toBeLessThan(view.height - 260)
    const at = await onPage(page, 1)
    await page.mouse.move(...at(0.6, y), { steps: 4 })
    await page.mouse.up()
    expect(await copied(page)).toBe('Page one\nPage two')
  })

  test('marked words can be highlighted from where they are', async ({ page }) => {
    await open(page, await makeTextPdf([['Mark these words']]))
    await page.mouse.dblclick(...(await onPage(page))(0.12, 1 - 764 / 842))
    await page.getByRole('button', { name: 'הדגשת הטקסט' }).click()
    await expect(page.locator('[data-marks] [data-object], [data-marks] *').first()).toBeAttached()
    await expect(marked(page)).toHaveCount(0)
  })

  test('the cells of a table are copied apart, row by row', async ({ page, browser }) => {
    await open(page, await hebrewPdf(browser, '<table style="width:100%"><tr><td>שם<td>עיר<td>סכום</tr><tr><td>דנה<td>חיפה<td>250</tr></table>'))
    await page.keyboard.press('Control+a')
    expect(await copied(page)).toBe('שם\tעיר\tסכום\nדנה\tחיפה\t250')
  })
})

test('a finger that rests takes the word, and its ends can be pulled', async ({ page, browser, isMobile, context }) => {
  test.skip(!isMobile, 'for fingers')
  const errors = trackErrors(page)
  await open(page, await hebrewPdf(browser, LINES))
  const cdp = await context.newCDPSession(page), at = await onPage(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...p: Array<readonly [number, number]>) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y]) => ({ x, y })) })
  const right = 1 - 45 / 595, first = 57 / 842
  await touch('touchStart', at(right, first))
  await expect(marked(page)).toHaveCount(1)
  await touch('touchEnd')
  expect(await copied(page)).toBe('שלום')

  const pin = (await page.locator('[data-grip=to]').boundingBox())!, from = [pin.x + pin.width / 2, pin.y + 10] as const
  // At the pace of a hand: the browser ignores the tap that follows a finger faster than any
  await touch('touchStart', from)
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [from[0] - i * 30, from[1]]); await page.waitForTimeout(16) }
  await touch('touchEnd')
  await expect.poll(() => copied(page)).toBe('שלום לכולם וברוכים הבאים')
  await page.getByRole('button', { name: 'ביטול הסימון' }).tap()
  await expect(marked(page)).toHaveCount(0)
  expect(errors).toEqual([])
})
