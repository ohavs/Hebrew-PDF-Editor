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

  test.describe('folders and tags', () => {
    const names = ['alpha.pdf', 'beta.pdf']
    /** Two documents, on the screen that lists them. */
    const two = async (page: Page, isMobile: boolean | undefined) => {
      for (const name of names) {
        await page.goto('/#/', { waitUntil: 'networkidle' })
        await page.waitForTimeout(600) // the screen before is gone
        await upload(page, name, await makePdf(1), 'application/pdf')
        await expect(page.getByText(name).first()).toBeVisible()
        await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
        await page.waitForTimeout(2000)
      }
      await page.goto(isMobile ? '/#/files' : '/#/')
      await expect(card(page, 'alpha.pdf')).toBeVisible()
    }
    const card = (page: Page, name: string) => page.locator('[data-doc]').filter({ hasText: name })
    const sheet = (page: Page) => page.getByRole('dialog', { name: 'תיקייה ותגיות' })
    const file = async (page: Page, name: string, isMobile: boolean | undefined) => {
      if (isMobile) await page.getByRole('button', { name: `עוד על ${name}` }).click()
      else { await card(page, name).hover(); await page.getByRole('button', { name: `בחירת ${name}` }).click() }
      await page.getByRole('button', { name: 'תיקייה ותגיות' }).click()
      await expect(sheet(page)).toBeVisible()
    }
    const done = async (page: Page, isMobile: boolean | undefined) => {
      await sheet(page).getByRole('button', { name: 'סיום' }).click()
      await expect(sheet(page)).toHaveCount(0)
      if (!isMobile) await page.getByRole('button', { name: 'ביטול הבחירה' }).click()
    }
    const name = async (page: Page, title: string, text: string) => {
      const ask = page.getByRole('dialog', { name: title })
      await ask.getByRole('textbox').fill(text)
      await ask.getByRole('textbox').press('Enter')
      await expect(ask).toHaveCount(0)
    }

    test('a folder holds a document, and the list still has it', async ({ page, isMobile }) => {
      await two(page, isMobile)
      await file(page, 'alpha.pdf', isMobile)
      await sheet(page).getByRole('button', { name: 'תיקייה חדשה' }).click()
      await name(page, 'שם התיקייה', 'דירה')
      await expect(sheet(page).getByRole('button', { name: 'דירה' })).toHaveAttribute('aria-pressed', 'true')
      await done(page, isMobile)
      await expect(card(page, 'alpha.pdf')).toBeVisible()

      await page.reload()
      await page.getByRole('button', { name: /^דירה\s*מסמך אחד$/ }).click()
      await expect(page.getByRole('heading', { name: 'דירה' })).toBeVisible()
      await expect(page.locator('.view').last().locator('[data-doc]')).toHaveCount(1)
      await expect(page.locator('.view').last().locator('[data-doc]')).toContainText('alpha.pdf')

      await page.getByRole('button', { name: 'שינוי שם התיקייה' }).click()
      await name(page, 'שם התיקייה', 'הבית')
      await expect(page.getByRole('heading', { name: 'הבית' })).toBeVisible()
      // Without it, the documents are where they were; and it can be taken back
      await page.getByRole('button', { name: 'מחיקת התיקייה' }).click()
      await expect(page.getByRole('button', { name: /^הבית/ })).toHaveCount(0)
      await expect(card(page, 'alpha.pdf')).toBeVisible()
      await page.locator('.toast').getByRole('button', { name: 'ביטול' }).click()
      await expect(page.getByRole('button', { name: /^הבית\s*מסמך אחד$/ })).toBeVisible()
    })

    test('a tag narrows the list, is found by the search, and goes with its last document', async ({ page, isMobile }) => {
      await two(page, isMobile)
      await file(page, 'beta.pdf', isMobile)
      await sheet(page).getByLabel('תגית חדשה').fill('#חשבונות')
      await sheet(page).getByLabel('תגית חדשה').press('Enter')
      await expect(sheet(page).getByRole('button', { name: 'חשבונות' })).toHaveAttribute('aria-pressed', 'true')
      await done(page, isMobile)
      await expect(card(page, 'beta.pdf')).toContainText('#חשבונות')

      const only = page.getByRole('button', { name: /^חשבונות\s*1$/ })
      await only.click()
      await expect(card(page, 'alpha.pdf')).toHaveCount(0)
      await expect(card(page, 'beta.pdf')).toBeVisible()
      await only.click()
      await expect(card(page, 'alpha.pdf')).toBeVisible()

      await page.getByLabel(isMobile ? 'חיפוש בקבצים' : 'חיפוש במסמכים ובכלים').fill('חשבונות')
      await expect(card(page, 'alpha.pdf')).toHaveCount(0)
      await expect(card(page, 'beta.pdf')).toBeVisible()
      await page.getByRole('button', { name: 'ניקוי החיפוש' }).click()

      await file(page, 'beta.pdf', isMobile)
      await sheet(page).getByRole('button', { name: 'חשבונות' }).click()
      await done(page, isMobile)
      await expect(only).toHaveCount(0)
    })

    test('a document that comes back from the bin is in its folder', async ({ page, isMobile }) => {
      await two(page, isMobile)
      await page.evaluate(() => localStorage.setItem('filing', JSON.stringify({ folders: [{ id: 'f', name: 'עבודה' }], of: { sess_alpha_pdf: { folder: 'f', tags: ['חוזים'] } } })))
      await page.reload()
      await expect(page.getByRole('button', { name: /^עבודה\s*מסמך אחד$/ })).toBeVisible()
      if (isMobile) await page.getByRole('button', { name: 'עוד על alpha.pdf' }).click()
      else { await card(page, 'alpha.pdf').hover(); await page.getByRole('button', { name: 'בחירת alpha.pdf' }).click() }
      await page.getByRole('button', { name: 'מחיקה', exact: true }).click()
      await page.getByRole('button', { name: 'מחק', exact: true }).click()
      await expect(page.getByRole('button', { name: /^עבודה\s*ריקה$/ })).toBeVisible()
      await page.goto('/#/bin')
      await page.getByRole('button', { name: 'שחזור alpha.pdf' }).click()
      await page.goto('/#/folder/f')
      await expect(card(page, 'alpha.pdf').last()).toContainText('#חוזים')
    })

    test('on a PC documents are dropped into a folder, all the chosen ones together', async ({ page, isMobile }) => {
      test.skip(!!isMobile, 'a mouse')
      await two(page, isMobile)
      await file(page, 'alpha.pdf', isMobile)
      await sheet(page).getByRole('button', { name: 'תיקייה חדשה' }).click()
      await name(page, 'שם התיקייה', 'עבודה')
      await sheet(page).getByRole('button', { name: 'בלי תיקייה' }).click()
      await done(page, isMobile)
      for (const n of names) { await card(page, n).hover(); await page.getByRole('button', { name: `בחירת ${n}` }).click() }
      await card(page, 'beta.pdf').dragTo(page.getByRole('button', { name: /^עבודה/ }))
      await expect(page.getByRole('button', { name: /^עבודה\s*2 מסמכים$/ })).toBeVisible()
      await page.locator('.toast').getByRole('button', { name: 'ביטול' }).click()
      await expect(page.getByRole('button', { name: /^עבודה\s*ריקה$/ })).toBeVisible()
    })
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
