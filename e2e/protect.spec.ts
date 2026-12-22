import { test, expect, type Download, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { confirmDownload, makePdf, openToolWithPdf, trackErrors, upload } from './fixtures'

const here = dirname(fileURLToPath(import.meta.url))
const asset = (name: string) => readFileSync(join(here, 'assets', name))
const bytesOf = async (d: Download) => readFileSync((await d.path())!)

/** What is written on each page, as another reader finds it. */
async function read(bytes: Buffer, password?: string) {
  const doc = await getDocument({ data: new Uint8Array(bytes), password, verbosity: 0 }).promise
  const pages: string[] = []
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(t => 'str' in t ? t.str : '').join('').trim())
  return pages
}
const answer = async (page: Page, password: string) => {
  const ask = page.getByRole('dialog', { name: 'הקובץ מוגן בסיסמה' })
  await ask.locator('input').fill(password)
  await ask.locator('input').press('Enter')
}

test.describe('adding a password', () => {
  test('the file opens only with it', async ({ page }) => {
    const errors = trackErrors(page)
    await openToolWithPdf(page, 'protect', 2)
    const lock = page.getByRole('button', { name: 'נעל והורד' })
    await expect(lock).toBeDisabled()
    await page.getByLabel('סיסמה', { exact: true }).fill('שלום 123')
    await lock.click()
    const bytes = await bytesOf(await confirmDownload(page))
    expect(bytes.toString('latin1')).toContain('/AESV3')
    await expect(read(bytes)).rejects.toThrow(/password/i)
    await expect(read(bytes, 'שלום 124')).rejects.toThrow(/password/i)
    expect(await read(bytes, 'שלום 123')).toHaveLength(2)

    const done = page.getByRole('dialog', { name: 'הפעולה הסתיימה' })
    await expect(done).toContainText('test-מוגן.pdf')
    await done.getByRole('button', { name: 'פתיחה' }).click()
    await answer(page, 'שלום 124')
    await expect(page.getByText('הסיסמה שגויה')).toBeVisible()
    await answer(page, 'שלום 123')
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(2)
    expect(errors).toEqual([])
  })
})

test.describe('working on a file that has a password', () => {
  test('its pages stay whole through a change, and the password stays on it', async ({ page }) => {
    const errors = trackErrors(page)
    await page.goto('/#/tools/organize', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'locked-user.pdf', asset('locked-user.pdf'), 'application/pdf')
    await answer(page, 'sod1234')
    await expect(page.locator('[data-page-cell]')).toHaveCount(3)
    await page.locator('[data-page-cell]').first().getByLabel('מחק').click()
    await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
    // Not asked again
    await expect(page.locator('[data-page-cell]')).toHaveCount(2)
    await page.getByRole('button', { name: /הורד PDF/ }).click()
    const bytes = await bytesOf(await confirmDownload(page))
    await expect(read(bytes)).rejects.toThrow(/password/i)
    expect(await read(bytes, 'sod1234')).toEqual(['PAGE 2', 'PAGE 3'])

    // Nor is it kept open on the device
    await page.waitForTimeout(2500)
    await page.goto('/#/')
    await page.reload()
    await page.getByRole('button', { name: /locked-user\.pdf/ }).first().click()
    await answer(page, 'sod1234')
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(2)
    expect(errors).toEqual([])
  })

  test('a file that only forbids printing and copying comes out whole', async ({ page }) => {
    await page.goto('/#/tools/reverse', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'restricted.pdf', asset('restricted.pdf'), 'application/pdf')
    await page.getByRole('button', { name: /הפוך סדר/ }).click()
    await page.waitForTimeout(1500)
    await page.getByRole('button', { name: /הורד PDF/ }).click()
    expect(await read(await bytesOf(await confirmDownload(page)))).toEqual(['PAGE 3', 'PAGE 2', 'PAGE 1'])
  })

  test('from the list of documents it is merged whole, and asks', async ({ page, isMobile }) => {
    test.skip(isMobile, 'several documents are chosen on a PC')
    await page.goto('/#/editor', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'locked-user.pdf', asset('locked-user.pdf'), 'application/pdf')
    await answer(page, 'sod1234')
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(3)
    await page.waitForTimeout(2500)
    await openToolWithPdf(page, 'reverse', 1)
    await page.waitForTimeout(2500)
    await page.goto('/#/')
    await page.reload()
    for (const name of ['test.pdf', 'locked-user.pdf']) await page.getByRole('button', { name: `בחירת ${name}` }).click()
    await page.getByRole('toolbar', { name: 'פעולות על הנבחרים' }).getByRole('button', { name: 'מיזוג' }).click()
    await answer(page, 'sod1234')
    await page.getByRole('button', { name: 'מזג 4 עמודים והורד' }).click()
    expect((await read(await bytesOf(await confirmDownload(page)))).sort()).toEqual(['PAGE 1', 'PAGE 1', 'PAGE 2', 'PAGE 3'])
  })

  test('it can be merged, for whoever knows the password', async ({ page }) => {
    await page.goto('/#/tools/merge', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await page.locator('input[type="file"][accept=".pdf"]').last().setInputFiles([
      { name: 'plain.pdf', mimeType: 'application/pdf', buffer: await makePdf(1) },
      { name: 'locked-user.pdf', mimeType: 'application/pdf', buffer: asset('locked-user.pdf') },
    ])
    await answer(page, 'sod1234')
    await page.getByRole('button', { name: 'מזג 4 עמודים והורד' }).click()
    expect(await read(await bytesOf(await confirmDownload(page)))).toEqual(['PAGE 1', 'PAGE 1', 'PAGE 2', 'PAGE 3'])
  })
})
