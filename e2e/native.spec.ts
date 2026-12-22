import { test, expect, type Page } from '@playwright/test'
import { makePdf, upload } from './fixtures'

const open = async (page: Page, pages: number) => {
  await upload(page, 'doc.pdf', await makePdf(pages), 'application/pdf')
  await expect(page.locator('canvas').first()).toBeVisible()
}

declare global {
  interface Window { __update?: { version: string; notes: string }; __nativeCalls: string[]; __printed: number }
}

// Runs only with NATIVE=1: what the installed app adds to the website
test.describe('inside the app', () => {
  test('starts without a network, a blocked resource or a missing command', async ({ page }) => {
    const problems: string[] = []
    page.on('console', m => { if (m.type() === 'error') problems.push(m.text()) })
    page.on('pageerror', e => problems.push(String(e)))
    page.on('request', r => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(r.url())) problems.push(r.url()) })
    await page.goto('/')
    await expect(page.getByText('פועל מקומית במכשיר')).toBeVisible()
    await open(page, 2)
    expect(problems).toEqual([])
  })

  test('carries its own fonts, Hebrew included', async ({ page }) => {
    await page.goto('/')
    const loaded = await page.evaluate(async () => {
      const faces = ['Heebo', 'Frank Ruhl Libre', 'Assistant', 'Noto Sans Hebrew']
        .map(f => document.fonts.load(`400 16px '${f}'`, 'שלום'))
      return (await Promise.all(faces)).map(f => f.length)
    })
    expect(loaded.every(n => n > 0)).toBe(true)
  })

  test('offers an update and installs it on request', async ({ page }) => {
    await page.addInitScript(() => { window.__update = { version: '9.9.9', notes: 'מה חדש' } })
    await page.goto('/')
    await page.getByRole('button', { name: 'עדכון לגרסה 9.9.9' }).click()
    await expect(page.getByText('מה חדש')).toBeVisible()
    await page.getByRole('button', { name: 'עדכן עכשיו' }).click()
    await expect.poll(() => page.evaluate(() => window.__nativeCalls)).toContain('install_update')
  })

  test('says so when there is nothing newer', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'בדוק עדכונים' }).click()
    await expect(page.getByText('מותקנת הגרסה האחרונה')).toBeVisible()
  })

  test('prints every page on a sheet of its own', async ({ page }, info) => {
    await page.addInitScript(() => {
      window.__printed = 0
      window.print = () => { window.__printed = document.querySelectorAll('#print-sheets img').length }
    })
    await page.goto('/')
    await open(page, 3)
    await page.locator('[title="הדפס"]:visible, [aria-label="הדפס"]:visible').click()
    await expect.poll(() => page.evaluate(() => window.__printed)).toBe(3)
    if (info.project.name === 'desktop') {
      const { PDFDocument } = await import('pdf-lib')
      const sheets = await PDFDocument.load(await page.pdf({ format: 'A4' }))
      expect(sheets.getPageCount()).toBe(3)
    }
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
    await expect(page.locator('#print-sheets')).toHaveCount(0)
  })
})
