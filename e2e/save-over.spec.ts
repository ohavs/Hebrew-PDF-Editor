import { test, expect, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { makePdf, makeTextPdf, trackErrors, startEditing } from './fixtures'

declare global { interface Window { __over?: Array<{ opened: string; bytes: Blob }>; __busy?: boolean; __disk?: FileSystemFileHandle } }

// Runs only with NATIVE=1, and as on Windows: there is no file to save over anywhere else
test.describe('saving over the file it was opened from', () => {
  test.beforeEach(({ isMobile }) => test.skip(!!isMobile || !process.env.NATIVE, 'the app for Windows only'))

  const change = async (page: Page) => {
    // Any change will do
    await page.locator('#page-0 canvas[data-drawn]').waitFor()
    await page.waitForTimeout(400)
    await startEditing(page)
    await page.getByRole('button', { name: 'כיסוי', exact: true }).first().click()
    const box = (await page.locator('#page-0').boundingBox())!
    await page.mouse.move(box.x + 100, box.y + 100); await page.mouse.down(); await page.mouse.move(box.x + 220, box.y + 160, { steps: 4 }); await page.mouse.up()
    await page.keyboard.press('Escape')
  }
  const ask = (page: Page) => page.getByRole('alertdialog', { name: 'לשמור על הקובץ המקורי?' })
  const save = (page: Page) => page.getByRole('button', { name: 'שמירה', exact: true }).click()
  const inBin = async (page: Page) => { await page.goto('/#/bin'); return page.getByRole('button', { name: /^שחזור / }) }

  test('a file that was opened from its folder: what was there before waits in the bin', async ({ page }) => {
    const errors = trackErrors(page)
    let disk = await makePdf(2), reads = 0
    await page.route('**/__opened/**', route => { reads++; return route.fulfill({ contentType: 'application/pdf', body: disk }) })
    await page.addInitScript(() => { window.__opened = { id: 'f1', name: 'מכתב.pdf', folder: 'חוזים' } as any })
    await page.goto('/')
    await change(page)
    await save(page)
    await expect(ask(page)).toContainText('"מכתב.pdf" שבתיקייה "חוזים"')
    await ask(page).getByRole('button', { name: 'שמירה על המקור' }).click()
    await expect(page.getByText('השינויים נשמרו ב"מכתב.pdf"')).toBeVisible()
    const written = async (n: number) => Buffer.from(await page.evaluate(async i => Array.from(new Uint8Array(await window.__over![i].bytes.arrayBuffer())), n))
    disk = await written(0)
    expect((await PDFDocument.load(disk)).getPageCount()).toBe(2)
    expect(await page.evaluate(() => window.__over![0].opened)).toBe('f1')

    // Again: only what we wrote ourselves was there, and it needs no copy
    await change(page); await save(page)
    await ask(page).getByRole('button', { name: 'שמירה על המקור' }).click()
    await expect.poll(() => page.evaluate(() => window.__over!.length)).toBe(2)
    disk = await written(1)

    // Someone else wrote there meanwhile
    disk = await makePdf(5)
    await page.waitForTimeout(500)
    await save(page)
    await ask(page).getByRole('button', { name: 'שמירה על המקור' }).click()
    const changed = page.getByRole('alertdialog', { name: 'הקובץ השתנה מאז שפתחת אותו' })
    await changed.getByRole('button', { name: 'ביטול' }).click()
    await expect(changed).toHaveCount(0)
    expect(await page.evaluate(() => window.__over!.length)).toBe(2)

    // It cannot be written: nothing is lost, and nothing is said to be saved
    await page.evaluate(() => { window.__busy = true })
    await save(page)
    await ask(page).getByRole('button', { name: 'שמירה על המקור' }).click()
    await changed.getByRole('button', { name: 'להחליף בכל זאת' }).click()
    await expect(page.getByText(/לא ניתן לכתוב אל "מכתב.pdf"/)).toBeVisible()

    const bin = await inBin(page)
    await expect(bin).toHaveCount(1)
    await bin.click()
    await page.goto('/#/files')
    await page.locator('[data-doc]').filter({ hasText: 'מכתב (גרסה קודמת).pdf' }).first().locator('.open, button.row').first().click()
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(2)
    await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
    expect(reads).toBeGreaterThan(1)
    expect(errors.filter(e => !/not saved over the file/.test(e))).toEqual([])
  })

  test('a file that was picked here, or left alone and saved as another', async ({ page }) => {
    await page.goto('/')
    const bytes = await makeTextPdf([['Picked']])
    // A real file handle, of the browser's own disk; the picker itself is the system's
    await page.evaluate(async data => {
      const handle = window.__disk = await (await navigator.storage.getDirectory()).getFileHandle('נבחר.pdf', { create: true })
      const out = await handle.createWritable(); await out.write(new Uint8Array(data)); await out.close()
      ;(window as any).showOpenFilePicker = async () => [handle]
    }, [...bytes])
    const disk = () => page.evaluate(async () => (await window.__disk!.getFile()).size)
    await page.getByRole('button', { name: /פתיחת קובץ|פתיחת PDF/ }).first().click()
    await change(page)
    await save(page)
    await expect(ask(page)).toContainText('"נבחר.pdf" שממנו פתחת')
    await ask(page).getByRole('button', { name: 'שמירה כקובץ חדש' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'הורד', exact: true }).click()
    await download
    expect(await disk()).toBe(bytes.length)

    await save(page)
    await ask(page).getByRole('button', { name: 'שמירה על המקור' }).click()
    await expect(page.getByText('השינויים נשמרו ב"נבחר.pdf"')).toBeVisible()
    expect(await disk()).not.toBe(bytes.length)
  })
})
