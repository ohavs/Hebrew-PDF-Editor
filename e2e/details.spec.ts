import { test, expect, type Page } from '@playwright/test'
import { PDFDocument, PDFName } from 'pdf-lib'
import { readFileSync } from 'fs'
import { confirmDownload, makePdf, trackErrors, upload } from './fixtures'

const withDetails = async (pages = 2) => {
  const doc = await PDFDocument.load(await makePdf(pages))
  doc.setTitle('חוזה ישן'); doc.setAuthor('Dana'); doc.setCreator('Some Program')
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream('<x:xmpmeta>Dana wrote it</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })))
  return Buffer.from(await doc.save({ useObjectStreams: false }))
}
const openIn = async (page: Page, tool: string, name = 'contract.pdf') => {
  await page.goto(`/#/tools/${tool}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, name, await withDetails(), 'application/pdf')
  await expect(page.locator('[data-open-file]')).toContainText(name)
}
const saved = async (page: Page) => {
  await expect(page.locator('.view')).toHaveCount(1) // the screen before is gone
  await page.getByRole('button', { name: /הורד PDF/ }).click()
  const bytes = readFileSync((await (await confirmDownload(page)).path())!)
  return { bytes, doc: await PDFDocument.load(bytes, { updateMetadata: false }) }
}

test.describe('the name of a document and what it says about itself', () => {
  test('the details are read, changed, and are in the saved file under the new name', async ({ page }) => {
    const errors = trackErrors(page)
    await openIn(page, 'details')
    await expect(page.getByLabel('כותרת')).toHaveValue('חוזה ישן')
    await expect(page.getByLabel('מחבר')).toHaveValue('Dana')
    await expect(page.getByText('Some Program')).toBeVisible()
    const save = page.getByRole('button', { name: 'שמירת הפרטים' })
    await expect(save).toBeDisabled()
    await page.getByLabel('כותרת').fill('חוזה שכירות 2026')
    await page.getByLabel('שם המסמך').fill('שכירות')
    await save.click()
    await expect(page.locator('[data-open-file]')).toContainText('שכירות.pdf')
    await expect(save).toBeDisabled()
    // Still there after going to another tool and back
    await page.evaluate(() => { location.hash = '#/tools/reverse' })
    await page.waitForTimeout(500)
    await page.evaluate(() => { location.hash = '#/tools/details' })
    await expect(page.getByLabel('כותרת')).toHaveValue('חוזה שכירות 2026')

    const { doc, bytes } = await saved(page)
    expect([doc.getTitle(), doc.getAuthor(), doc.getPageCount()]).toEqual(['חוזה שכירות 2026', 'Dana', 2])
    expect(bytes.toString('latin1')).not.toContain('xmpmeta')
    await expect(page.getByRole('dialog', { name: 'הפעולה הסתיימה' })).toContainText('שכירות.pdf')
    expect(errors).toEqual([])
  })

  test('they can all be taken away', async ({ page }) => {
    await openIn(page, 'details')
    await expect(page.getByLabel('מחבר')).toHaveValue('Dana')
    await page.getByRole('button', { name: 'ניקוי כל הפרטים מהקובץ' }).click()
    await page.getByRole('button', { name: 'ניקוי', exact: true }).click()
    await expect(page.getByLabel('מחבר')).toHaveValue('')
    const { doc, bytes } = await saved(page)
    expect([doc.getTitle(), doc.getAuthor(), doc.getCreator()]).toEqual([undefined, undefined, undefined])
    expect(bytes.toString('latin1')).not.toMatch(/Dana|Some Program/)
  })

  test('a change of pages keeps them', async ({ page }) => {
    await openIn(page, 'organize')
    await page.locator('[data-page-cell]').first().getByLabel('מחק').click()
    await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
    await expect(page.locator('[data-page-cell]')).toHaveCount(1)
    const { doc } = await saved(page)
    expect([doc.getTitle(), doc.getAuthor(), doc.getCreator()]).toEqual(['חוזה ישן', 'Dana', 'Some Program'])
  })

  test('from the list: the star, the folder and the place in it go along', async ({ page, isMobile }) => {
    const errors = trackErrors(page)
    for (const name of ['other.pdf', 'contract.pdf']) { await openIn(page, 'details', name); await page.waitForTimeout(2200) }
    await page.goto('/#/')
    await page.evaluate(() => {
      localStorage.setItem('filing', JSON.stringify({ folders: [{ id: 'f', name: 'דירה' }], of: { 'sess_contract_pdf': { folder: 'f', tags: ['חשוב'] } } }))
      localStorage.setItem('starred', JSON.stringify(['sess_contract_pdf']))
      localStorage.setItem('bookmarks', JSON.stringify({ 'sess_contract_pdf': [{ page: 1, title: 'סוף' }] }))
    })
    await page.reload()
    const rename = async (from: string, to: string) => {
      if (isMobile) {
        await page.goto('/#/files')
        await expect(page.locator('.view')).toHaveCount(1) // the screen before is gone
        await page.getByRole('button', { name: `עוד על ${from}` }).click()
        await page.getByRole('button', { name: 'שינוי שם' }).click()
      } else {
        await page.getByRole('button', { name: `בחירת ${from}` }).click()
        await page.getByRole('toolbar', { name: 'פעולות על הנבחרים' }).getByRole('button', { name: 'שינוי שם' }).click()
      }
      const ask = page.getByRole('dialog', { name: 'שם המסמך' })
      await ask.getByRole('textbox').fill(to)
      await ask.getByRole('button', { name: 'שמירה' }).click()
    }
    await rename('contract.pdf', 'שכירות')
    const at = (name: string) => page.locator('[data-doc]').filter({ hasText: name })
    await expect(at('שכירות.pdf').first()).toContainText('#חשוב')
    await expect(at('contract.pdf')).toHaveCount(0)
    await expect(at('שכירות.pdf').first().getByRole('button', { name: 'מועדף' })).toHaveAttribute('aria-pressed', 'true')

    // A name that is taken replaces nothing
    await rename('other.pdf', 'שכירות')
    await expect(page.getByText('השם תפוס, המסמך נקרא "שכירות (2)"')).toBeVisible()
    await page.reload()
    await expect(at('שכירות.pdf').first()).toBeVisible()
    await expect(at('שכירות (2).pdf').first()).toBeVisible()
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('bookmarks')!)))).toEqual(['sess_שכירות_pdf'])
    await at('שכירות.pdf').first().locator('.open, button.row').first().click()
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(2)
    expect(errors).toEqual([])
  })

  test('a tab takes the new name, on the screen and behind another', async ({ page, isMobile }) => {
    test.skip(isMobile, 'tabs are on a PC')
    await page.goto('/#/editor', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'one.pdf', await makePdf(1), 'application/pdf')
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(1)
    await page.waitForTimeout(2200)
    await page.getByRole('tab', { name: 'one.pdf' }).dblclick()
    const ask = page.getByRole('dialog', { name: 'שם המסמך' })
    await ask.getByRole('textbox').fill('first')
    await ask.getByRole('button', { name: 'שמירה' }).click()
    await expect(page.getByRole('tab', { name: 'first.pdf' })).toBeVisible()
    await page.waitForTimeout(2000)
    // It did not come back under the old one
    await page.goto('/#/')
    await page.reload()
    await expect(page.locator('[data-doc]')).toHaveCount(1)
    await expect(page.locator('[data-doc]')).toContainText('first.pdf')
  })
})
