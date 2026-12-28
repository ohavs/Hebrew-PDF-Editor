import { test, expect, type Page } from '@playwright/test'
import { makePdf, startEditing, trackErrors, upload } from './fixtures'

/** Something is put on the page and deleted, and a message says so. */
async function deleteSomething(page: Page, isMobile: boolean) {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, 'a.pdf', await makePdf(1), 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await startEditing(page)
  const tools = isMobile ? page.getByRole('navigation', { name: 'כלים' }) : page.getByRole('toolbar', { name: 'כלים' })
  await tools.getByRole('button', { name: isMobile ? 'עט' : 'ציור', exact: true }).click()
  const box = (await page.locator('#page-0').boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 120, { steps: 5 }); await page.mouse.up()
  await expect(page.locator('[data-object]')).toHaveCount(1)
  // On a phone the same button puts the tool down
  await tools.getByRole('button', { name: isMobile ? 'עט' : 'בחר', exact: true }).click()
  await page.mouse.click(box.x + 100, box.y + 90)
  await expect(page.locator('[data-frame]')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(page.locator('[data-object]')).toHaveCount(0)
  const message = page.locator('.toast', { hasText: 'נמחק' })
  await expect(message).toBeVisible()
  await page.waitForTimeout(500) // it has come to rest
  return message
}
/** Push it sideways, holding it where `from` is: with a finger on a phone, with the mouse on a PC. */
async function push(page: Page, from: { x: number; y: number }, by: number, isMobile: boolean) {
  const cdp = isMobile ? await page.context().newCDPSession(page) : null
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => cdp!.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: from.y }] })
  if (cdp) await send('touchStart', from.x); else { await page.mouse.move(from.x, from.y); await page.mouse.down() }
  for (let i = 1; i <= 8; i++) { const x = from.x + by * i / 8; if (cdp) await send('touchMove', x); else await page.mouse.move(x, from.y); await page.waitForTimeout(30) }
  await page.waitForTimeout(120)
  if (cdp) await send('touchEnd'); else await page.mouse.up()
}
const middle = async (l: ReturnType<Page['locator']>) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }

test.describe('messages', () => {
  test('on a phone one lies right above the bar, and not on the page', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a PC has them at the bottom already')
    const errors = trackErrors(page), message = await deleteSomething(page, true)
    const at = (await message.boundingBox())!, bar = (await page.getByRole('navigation', { name: 'כלים' }).boundingBox())!, sheet = (await page.locator('#page-0').boundingBox())!
    expect(at.y + at.height).toBeLessThanOrEqual(bar.y)
    expect(bar.y - at.y - at.height).toBeLessThan(20)
    expect(at.y).toBeGreaterThan(sheet.y + sheet.height)
    expect(errors).toEqual([])
  })

  test('on a phone one does not lie on the button of a question', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a PC has them at the bottom already')
    await page.goto('/#/tools/organize', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'a.pdf', await makePdf(4), 'application/pdf')
    for (const left of [3, 2]) {
      await page.locator('[data-page-cell]').first().getByLabel('מחק').click()
      const yes = page.getByRole('button', { name: 'מחק', exact: true }).last()
      await expect(yes).toBeVisible()
      await page.waitForTimeout(700)
      // The second time, the message about the first page is still there
      const said = page.locator('.toast')
      if (left === 2) {
        await expect(said).toHaveCount(1)
        const m = (await said.boundingBox())!, s = (await page.locator('.sheet').last().boundingBox())!
        expect(m.y + m.height).toBeLessThanOrEqual(s.y + 1)
      }
      await yes.click()
      await expect(page.locator('[data-page-cell]')).toHaveCount(left)
    }
  })

  test('one pushed aside is gone at once, and takes nothing back', async ({ page, isMobile }) => {
    const message = await deleteSomething(page, isMobile)
    // Held by its button, which must not be pressed by it
    await push(page, await middle(message.getByRole('button', { name: 'ביטול' })), 150, isMobile)
    await expect(message).toHaveCount(0, { timeout: 1500 })
    await page.waitForTimeout(300)
    await expect(page.locator('[data-object]')).toHaveCount(0)
  })

  test('one that was hardly moved comes back, and can still be used', async ({ page, isMobile }) => {
    const message = await deleteSomething(page, isMobile), before = (await message.boundingBox())!
    await push(page, await middle(message.locator('span')), -30, isMobile)
    // It swings back, on a busy machine a little longer
    await expect.poll(async () => Math.abs((await message.boundingBox())!.x - before.x), { timeout: 2500 }).toBeLessThan(2)
    await message.getByRole('button', { name: 'ביטול' }).click()
    await expect(page.locator('[data-object]')).toHaveCount(1)
  })
})
