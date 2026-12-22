import { test, expect, type Page, type Download } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { readFileSync } from 'fs'
import { lock, unlock } from '../src/utils/lock'
import { makePdf, trackErrors } from './fixtures'

const file = (name: string, bytes: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) })
const add = async (page: Page, files: ReturnType<typeof file>[]) => {
  await page.goto('/#/tools/batch', { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  await page.locator('.drop input[type=file]').setInputFiles(files)
  await expect(page.locator('.panel .f')).toHaveCount(files.length)
}
/** Runs the action and gives what was saved, in order. */
const run = async (page: Page, count: number) => {
  const got: Download[] = []
  page.on('download', d => got.push(d))
  await page.getByRole('button', { name: /^ביצוע/ }).click()
  await expect.poll(() => got.length, { timeout: 30_000 }).toBe(count)
  return Promise.all(got.map(async d => new Uint8Array(readFileSync((await d.path())!))))
}
const row = (page: Page, name: string) => page.locator('.panel .f').filter({ hasText: name })
const choose = (page: Page, name: RegExp) => page.getByRole('radio', { name }).click()

test.describe('one action on many files', () => {
  test('every file gets it, and one that cannot be read does not stop the others', async ({ page }) => {
    const errors = trackErrors(page)
    await add(page, [file('a.pdf', await makePdf(1)), file('bad.pdf', Buffer.from('not a pdf')), file('b.pdf', await makePdf(3))])
    await choose(page, /^גודל A4/)
    const files = await run(page, 2)
    const docs = await Promise.all(files.map(f => PDFDocument.load(f)))
    expect(docs.map(d => d.getPageCount())).toEqual([1, 3])
    for (const d of docs) for (const p of d.getPages()) expect([p.getWidth(), p.getHeight()].map(Math.round).sort()).toEqual([595, 842])
    await expect(page.getByRole('dialog', { name: 'הפעולה הסתיימה' })).toContainText('2 קבצים')
    await page.keyboard.press('Escape')
    await expect(row(page, 'bad.pdf')).toContainText('הקובץ לא נקרא')
    await expect(row(page, 'a.pdf')).toContainText('מוכן')
    expect(errors.filter(e => !/bad\.pdf|Failed to parse|No PDF header/.test(e))).toEqual([])
  })

  test('a password is asked once for files that share it, and stays on them', async ({ page }) => {
    const [one, two, other] = await Promise.all([lock(await makePdf(1), 'סוד'), lock(await makePdf(2), 'סוד'), lock(await makePdf(1), 'אחר')])
    await add(page, [file('one.pdf', one), file('two.pdf', two), file('other.pdf', other)])
    await choose(page, /^מספור עמודים/)
    const saving = run(page, 2)
    const ask = (name: string) => page.getByRole('dialog', { name: `הסיסמה של ${name}` })
    await ask('one.pdf').getByRole('textbox').or(ask('one.pdf').locator('input')).first().fill('סוד')
    await page.getByRole('button', { name: 'פתח', exact: true }).click()
    await expect(ask('other.pdf')).toBeVisible()
    await ask('other.pdf').getByRole('button', { name: 'ביטול' }).click()
    const files = await saving
    await expect(unlock(files[0], '')).rejects.toThrow()
    const counts = await Promise.all(files.map(async f => (await PDFDocument.load(await unlock(f, 'סוד'))).getPageCount()))
    expect(counts).toEqual([1, 2])
    await page.keyboard.press('Escape')
    await expect(row(page, 'other.pdf')).toContainText('דולג')
  })

  test('a password goes on all, and off all', async ({ page }) => {
    await add(page, [file('a.pdf', await makePdf(1)), file('b.pdf', await makePdf(2))])
    await choose(page, /^הוספת סיסמה/)
    await expect(page.getByRole('button', { name: /^ביצוע/ })).toBeDisabled()
    await page.getByLabel('הסיסמה').fill('1234')
    const files = await run(page, 2)
    for (const f of files) { await expect(unlock(f, '')).rejects.toThrow(); await unlock(f, '1234') }
    await page.reload()
    await add(page, files.map((f, i) => file(`${i}.pdf`, f)))
    await choose(page, /^הסרת סיסמה/)
    const open = run(page, 2)
    await page.getByRole('dialog', { name: 'הסיסמה של 0.pdf' }).locator('input').fill('1234')
    await page.getByRole('button', { name: 'פתח', exact: true }).click()
    expect((await Promise.all((await open).map(f => PDFDocument.load(f)))).map(d => d.getPageCount())).toEqual([1, 2])
  })

  test('compressing leaves alone what is small already, and keeps the size of the page', async ({ page }) => {
    // A page that is one big noisy picture, as a scan is
    await page.goto('/')
    const jpeg = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 1800; c.height = 2400
      const x = c.getContext('2d')!, d = x.createImageData(1800, 2400)
      for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : 128 + (i * 2654435761 % 127)
      x.putImageData(d, 0, 0)
      return c.toDataURL('image/jpeg', 0.95)
    })
    const scan = await PDFDocument.create()
    scan.addPage([600, 800]).drawImage(await scan.embedJpg(jpeg), { x: 0, y: 0, width: 600, height: 800 })
    const big = await scan.save()
    await add(page, [file('small.pdf', await makePdf(1)), file('scan.pdf', big)])
    await choose(page, /^דחיסה/)
    const [out] = await run(page, 1)
    expect(out.length).toBeLessThan(big.length / 2)
    const p = (await PDFDocument.load(out)).getPage(0)
    expect([p.getWidth(), p.getHeight()].map(Math.round)).toEqual([600, 800])
    await page.keyboard.press('Escape')
    await expect(row(page, 'small.pdf')).toContainText('אין בו מה להקטין')
  })

  test('merging goes on in the merge tool with the same files', async ({ page }) => {
    await add(page, [file('a.pdf', await makePdf(1)), file('b.pdf', await makePdf(2))])
    await page.getByRole('button', { name: 'המשך לסידור הדפים' }).click()
    await expect(page).toHaveURL(/tools\/merge/)
    await expect(page.getByText('a.pdf').first()).toBeVisible()
    await expect(page.getByText('b.pdf').first()).toBeVisible()
  })

  test('documents chosen in the list go there together', async ({ page, isMobile }) => {
    test.skip(isMobile, 'choosing several is on a PC')
    for (const name of ['x.pdf', 'y.pdf']) {
      await page.goto('/#/tools/details', { waitUntil: 'networkidle' })
      await page.waitForTimeout(500)
      await page.locator('input[type="file"][accept*="pdf"]').first().setInputFiles(file(name, await makePdf(1)))
      await expect(page.locator('[data-open-file]')).toContainText(name)
      await page.waitForTimeout(2200)
    }
    await page.goto('/#/')
    for (const name of ['x.pdf', 'y.pdf']) await page.getByRole('button', { name: `בחירת ${name}` }).click()
    await page.getByRole('button', { name: 'פעולה על כולם' }).click()
    await expect(page.locator('.panel .f')).toHaveCount(2)
  })
})
