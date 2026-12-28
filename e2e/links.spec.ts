import { test, expect, type Page } from '@playwright/test'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { readFileSync } from 'fs'
import { confirmDownload, makeTextPdf, trackErrors, upload, startEditing } from './fixtures'

const N = (s: string) => PDFName.of(s)
const open = async (page: Page, bytes: Buffer, name = 'links.pdf') => {
  await page.goto('about:blank')
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, name, bytes, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
}
/** The links of a page: where to, and where they are. */
const linksOf = (doc: PDFDocument, i: number) => (doc.getPage(i).node.Annots()?.asArray() ?? []).map(r => doc.context.lookup(r, PDFDict)).filter(a => a.lookup(N('Subtype')) === N('Link')).map(a => {
  const act = a.lookup(N('A')) as PDFDict | undefined, d = a.lookup(N('Dest'))
  return { to: act ? (act.lookup(N('URI')) as PDFString).decodeText() : d instanceof PDFArray ? doc.getPages().findIndex(p => p.ref === d.get(0)) + 1 : null, at: (a.lookup(N('Rect'), PDFArray)).asArray().map(n => Math.round(Number(String(n)))) }
})
const answer = async (page: Page, text: string) => {
  const ask = page.getByRole('dialog', { name: 'לאן הקישור מוביל?' })
  await ask.getByRole('textbox').fill(text)
  await ask.getByRole('button', { name: 'שמירה' }).click()
}
const select = async (page: Page, x: number, y: number, touch: boolean) => {
  const box = (await page.locator('#page-0').boundingBox())!, at = [box.x + x * box.width, box.y + y * box.height] as const
  if (!touch) return page.mouse.dblclick(...at)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] })
  await page.waitForTimeout(700)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test('words lead to an address or a page, in the saved file and when it is opened again', async ({ page, isMobile }) => {
  const errors = trackErrors(page)
  await open(page, await makeTextPdf([['Contract here', 'Second line'], ['Page two']]))
  const y1 = 1 - 764 / 842, y2 = 1 - 736 / 842
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 })
  await page.waitForTimeout(300)
  await select(page, 0.13, y1, isMobile)
  for (const name of ['העתקת הטקסט', 'קישור על הטקסט', ...(isMobile ? ['ביטול הסימון'] : [])]) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'קישור על הטקסט' }).click()
  await answer(page, 'javascript:alert(1)')
  await expect(page.getByText(/זו לא כתובת/)).toBeVisible()
  await answer(page, 'example.org/a b'.replace(' ', '-'))
  await select(page, 0.13, y2, isMobile)
  await page.getByRole('button', { name: 'קישור על הטקסט' }).click()
  await answer(page, '9')
  await expect(page.getByText(/זו לא כתובת/)).toBeVisible()
  await answer(page, 'דף 2')
  await page.keyboard.press('Control+s')
  const bytes = readFileSync((await (await confirmDownload(page)).path())!), [one, two] = linksOf(await PDFDocument.load(bytes), 0)
  expect([one.to, two.to]).toEqual(['https://example.org/a-b', 2])
  // On the words: the first line is written at 760 points up
  expect(one.at[1]).toBeGreaterThan(745); expect(one.at[3]).toBeLessThan(785); expect(one.at[2] - one.at[0]).toBeGreaterThan(30)
  expect(two.at[3]).toBeLessThan(one.at[3])
  await open(page, bytes, 'again.pdf')
  await expect(page.locator('#page-0 .doc-link').first()).toHaveAttribute('href', 'https://example.org/a-b')
  expect(errors).toEqual([])
})

test('any object can lead somewhere, and stop', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the panel at the side is on a PC')
  await open(page, await makeTextPdf([['Contract here'], ['Two'], ['Three']]))
  await startEditing(page)
  await page.getByRole('button', { name: 'צורות', exact: true }).first().click()
  const box = (await page.locator('#page-0').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3); await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4, { steps: 5 }); await page.mouse.up()
  if (!await page.getByRole('button', { name: 'הוספת קישור' }).isVisible()) await page.getByRole('button', { name: 'כל ההגדרות' }).click()
  await page.getByRole('button', { name: 'הוספת קישור' }).click()
  await answer(page, 'dana@example.org')
  await expect(page.getByRole('button', { name: 'dana@example.org' })).toBeVisible()
  // To a page, which then moves
  await page.getByRole('button', { name: 'dana@example.org' }).click()
  await answer(page, '3')
  await expect(page.getByRole('button', { name: 'דף 3' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/tools/reverse' })
  await page.getByRole('button', { name: /^הפוך סדר/ }).click()
  await expect(page.getByText('סדר הדפים הופך')).toBeVisible()
  await expect(page.locator('.view')).toHaveCount(1)
  await page.getByRole('button', { name: /הורד PDF/ }).click()
  const doc = await PDFDocument.load(readFileSync((await (await confirmDownload(page)).path())!))
  expect([0, 1, 2].map(i => linksOf(doc, i).map(l => l.to))).toEqual([[], [], [1]])
  // Without the page it leads to, it leads nowhere, and says so
  await page.keyboard.press('Escape')
  await expect(page.locator('.scrim')).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/tools/organize' })
  await page.locator('[data-page-cell]').first().getByLabel('מחק').click()
  await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
  await expect(page.locator('[data-page-cell]')).toHaveCount(2)
  await page.evaluate(() => { location.hash = '#/editor' })
  await startEditing(page)
  const shape = page.locator('[data-object][data-kind=shape]')
  await shape.scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  // It is empty inside, and is taken by its line, which has some room around it
  const line = (await shape.boundingBox())!
  await page.mouse.click(line.x + 14, line.y + line.height / 2)
  if (!await page.getByRole('button', { name: 'דף שנמחק' }).isVisible()) await page.getByRole('button', { name: 'כל ההגדרות' }).click()
  await expect(page.getByRole('button', { name: 'דף שנמחק' })).toBeVisible()
})
