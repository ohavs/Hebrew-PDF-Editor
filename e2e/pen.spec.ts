import { test, expect, type CDPSession, type Page } from '@playwright/test'
import { makeTextPdf, trackErrors, upload } from './fixtures'

/** Writing with a pen on a screen: the hand rests on it, and a finger moves the page. */

test.skip(({ isMobile }) => !isMobile, 'a screen that is touched')

type At = { x: number; y: number }
const drawings = (page: Page) => page.locator('[data-object][data-kind=draw]')
const scrolled = (page: Page) => page.locator('.pdf-scroll-container').evaluate(e => e.scrollTop)
const pen = (cdp: CDPSession, type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', { x, y }: At) =>
  cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen' })
const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', at: At[], radius = 10) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map((p, id) => ({ ...p, id, radiusX: radius, radiusY: radius })) })

async function open(page: Page) {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'pen.pdf', await makeTextPdf([['One'], ['Two'], ['Three']]), 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('navigation', { name: 'כלים' }).getByRole('button', { name: 'עט', exact: true }).click()
  await page.waitForTimeout(500)
  return page.context().newCDPSession(page)
}
async function stroke(cdp: CDPSession, from: At, during?: () => Promise<unknown>) {
  await pen(cdp, 'mousePressed', from)
  for (let i = 1; i <= 10; i++) { await pen(cdp, 'mouseMoved', { x: from.x + i * 8, y: from.y + i % 3 * 4 }); if (i === 5) await during?.() }
  await pen(cdp, 'mouseReleased', { x: from.x + 80, y: from.y + 4 })
}
async function swipe(page: Page, cdp: CDPSession, from: At, by: number, radius?: number) {
  await touch(cdp, 'touchStart', [from], radius)
  for (let i = 1; i <= 8; i++) { await touch(cdp, 'touchMove', [{ x: from.x, y: from.y + by * i / 8 }], radius); await page.waitForTimeout(16) }
  await touch(cdp, 'touchEnd', [])
}

test('the hand that rests on the screen takes nothing from the pen, and leaves nothing', async ({ page }) => {
  const errors = trackErrors(page), cdp = await open(page)
  await stroke(cdp, { x: 100, y: 260 }, async () => {
    await touch(cdp, 'touchStart', [{ x: 260, y: 460 }], 35)
    await touch(cdp, 'touchMove', [{ x: 262, y: 474 }], 35)
  })
  await expect(drawings(page)).toHaveCount(1)
  // The whole stroke, as far as it went
  expect((await drawings(page).boundingBox())!.width).toBeGreaterThan(70)
  await touch(cdp, 'touchEnd', [])
  // The hand moves on between two words
  await touch(cdp, 'touchStart', [{ x: 250, y: 470 }], 35)
  await touch(cdp, 'touchMove', [{ x: 250, y: 440 }], 35)
  await touch(cdp, 'touchEnd', [])
  expect(await scrolled(page)).toBe(0)
  await stroke(cdp, { x: 100, y: 320 })
  await expect(drawings(page)).toHaveCount(2)
  expect(errors).toEqual([])
})

test('once a pen wrote, a finger moves the page, and may be asked to write again', async ({ page }) => {
  const errors = trackErrors(page), cdp = await open(page)
  // Without a pen a finger draws, as always
  await swipe(page, cdp, { x: 120, y: 300 }, 60)
  await expect(drawings(page)).toHaveCount(1)
  await stroke(cdp, { x: 100, y: 260 })
  await expect(drawings(page)).toHaveCount(2)
  await page.waitForTimeout(900)
  await swipe(page, cdp, { x: 200, y: 500 }, -200)
  await expect.poll(() => scrolled(page)).toBeGreaterThan(150)
  await expect(drawings(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'לכתוב גם באצבע' }).click()
  await page.waitForTimeout(900)
  const at = await scrolled(page)
  await swipe(page, cdp, { x: 200, y: 400 }, -60)
  await expect(drawings(page)).toHaveCount(3)
  expect(await scrolled(page)).toBe(at)
  expect(errors).toEqual([])
})
