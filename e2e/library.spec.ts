import { test, expect, type Locator, type Page } from '@playwright/test'
import { makePdf, upload, confirmDownload, openToolWithPdf } from './fixtures'

const openDoc = async (page: Page) => {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, 'book.pdf', await makePdf(8), 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
}
/** The page in the middle of the window, counting from 1. */
const inView = (page: Page) => page.evaluate(() => {
  const box = document.querySelector('.pdf-scroll-container')!.getBoundingClientRect()
  const middle = (box.top + box.bottom) / 2
  return [...document.querySelectorAll('.pdf-page-wrapper')].findIndex(p => {
    const r = p.getBoundingClientRect()
    return r.top <= middle && r.bottom >= middle
  }) + 1
})

test.describe('my documents', () => {
  test('a document opens again at the page where reading stopped', async ({ page }) => {
    await openDoc(page)
    await page.locator('.pdf-scroll-container').evaluate(el => {
      el.scrollTop = (document.querySelector('#page-4') as HTMLElement).offsetTop
    })
    await page.waitForTimeout(2500) // the page is noted, and the document put away
    expect(await inView(page)).toBe(5)

    await page.goto('/#/')
    await page.reload() // nothing left in memory
    await page.locator('[data-doc]').first().locator('.open, button.row').first().click()
    await expect(page.locator('#page-4 canvas[data-drawn]')).toBeVisible()
    await expect(page.locator('.hero-img')).toHaveCount(0)
    expect(await inView(page)).toBe(5)
  })

  test('home is for opening and reading: the document that was left, its page, and then the tools', async ({ page }) => {
    await page.goto('/#/')
    // With nothing to go on reading, the way in comes first
    const open = page.locator('.view').last().getByRole('button', { name: /פתיחת PDF/ }), tools = page.locator('.shelf').first()
    const above = async (a: Locator, b: Locator) => expect((await a.boundingBox())!.y).toBeLessThan((await b.boundingBox())!.y)
    await above(open, tools)
    await expect(page.locator('[data-doc]')).toHaveCount(0)

    await openDoc(page)
    await page.locator('.pdf-scroll-container').evaluate(el => { el.scrollTop = (document.querySelector('#page-4') as HTMLElement).offsetTop })
    await page.waitForTimeout(2500)
    await page.goto('/#/')
    const going = page.locator('.going')
    await expect(going).toContainText('ממשיכים לקרוא')
    await expect(going).toContainText('book.pdf')
    await expect(going).toContainText('עמוד 5 מתוך 8')
    await above(open, tools)
    await above(going, tools)
    await expect(page.getByText(/מועדפים|המסמכים שלי/)).toHaveCount(0)
    // A press on the picture itself, whatever lies over it
    await page.waitForTimeout(700)
    const picture = (await going.locator('.pg').boundingBox())!
    await page.mouse.click(picture.x + picture.width / 2, picture.y + picture.height / 2)
    await expect(page.locator('#page-4 canvas[data-drawn]')).toBeVisible()
  })

  test('the first tools at home follow use', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a PC has the room for a fixed row')
    for (let i = 0; i < 2; i++) {
      await openToolWithPdf(page, 'reverse', 2)
      await page.getByRole('button', { name: /הורד PDF/ }).click()
      await confirmDownload(page)
      await expect(page.getByRole('dialog', { name: 'הפעולה הסתיימה' })).toBeVisible()
      await page.reload()
    }
    await page.goto('/#/')
    await expect(page.locator('.shelf .tool-go b').first()).toHaveText('היפוך סדר')
  })
})
