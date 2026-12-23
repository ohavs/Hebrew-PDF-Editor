import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { confirmDownload, makePdf, trackErrors, upload } from './fixtures'

/*
 * Working on a file that is closed with a password, or that only forbids
 * printing and copying: 3 pages, "PAGE n". Any change used to give empty pages.
 */
const here = dirname(fileURLToPath(import.meta.url))
const asset = (name: string) => readFileSync(join(here, 'assets', name))

/** The words of each page, as another program would find them. */
async function read(bytes: Buffer, password?: string): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), password, verbosity: 0 }).promise
  const out: string[] = []
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map(t => 'str' in t ? t.str : '').join('').trim())
  return out
}
const saved = async (page: Page) => readFileSync((await (await confirmDownload(page)).path())!)
const answer = async (page: Page, password: string) => {
  await page.locator('input[type="password"]').fill(password)
  await page.getByRole('button', { name: 'פתח', exact: true }).click()
}
const open = async (page: Page, where: string, name: string) => {
  await page.goto(`/#/${where}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(700)
  await upload(page, name, asset(name), 'application/pdf')
}

test.describe('working on a file that has a password', () => {
  test('its pages stay whole through a change, and the password stays on it', async ({ page }) => {
    const errors = trackErrors(page)
    await open(page, 'tools/organize', 'locked-user.pdf')
    await answer(page, 'sod1234')
    await expect(page.locator('[data-page-cell]')).toHaveCount(3)
    await page.locator('[data-page-cell]').first().getByLabel('מחק').click()
    await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
    // Not asked again
    await expect(page.locator('[data-page-cell]')).toHaveCount(2)
    await page.getByRole('button', { name: /הורד PDF/ }).click()
    const bytes = await saved(page)
    await expect(read(bytes)).rejects.toThrow(/password/i)
    expect(await read(bytes, 'sod1234')).toEqual(['PAGE 2', 'PAGE 3'])
    expect(errors).toEqual([])
  })

  test('saving from the editor keeps the pages and the password', async ({ page, isMobile }) => {
    await open(page, 'editor', 'locked-user.pdf')
    await answer(page, 'sod1234')
    await expect(page.locator('canvas.pdf-canvas').first()).toBeVisible()
    if (isMobile) await page.getByRole('button', { name: 'הורד', exact: true }).click()
    else await page.keyboard.press('Control+s')
    expect(await read(await saved(page), 'sod1234')).toEqual(['PAGE 1', 'PAGE 2', 'PAGE 3'])
  })

  test('a file that only forbids printing and copying comes out whole', async ({ page }) => {
    await open(page, 'tools/reverse', 'restricted.pdf')
    await page.getByRole('button', { name: /^הפוך סדר 3/ }).click()
    await expect(page.getByText('סדר הדפים הופך')).toBeVisible()
    await page.getByRole('button', { name: /הורד PDF/ }).click()
    expect(await read(await saved(page))).toEqual(['PAGE 3', 'PAGE 2', 'PAGE 1'])
  })

  test('it can be merged, for whoever knows the password', async ({ page }) => {
    await page.goto('/#/tools/merge', { waitUntil: 'networkidle' })
    await page.waitForTimeout(700)
    await page.locator('input[type="file"][accept=".pdf"]').last().setInputFiles([
      { name: 'plain.pdf', mimeType: 'application/pdf', buffer: await makePdf(1) },
      { name: 'locked-user.pdf', mimeType: 'application/pdf', buffer: asset('locked-user.pdf') },
    ])
    await answer(page, 'sod1234')
    await page.getByRole('button', { name: /מזג 4 עמודים/ }).click()
    expect(await read(await saved(page))).toEqual(['PAGE 1', 'PAGE 1', 'PAGE 2', 'PAGE 3'])
  })
})
