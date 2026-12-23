import { test, expect, type Page } from '@playwright/test'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, StandardFonts, decodePDFRawStream, type PDFObject } from 'pdf-lib'
import { readFileSync } from 'fs'
import { strFromU8, unzipSync } from 'fflate'
import { confirmDownload, makeTextPdf, trackErrors, upload, startEditing } from './fixtures'

/** What is covered is not in the file any more, in any of the places a file may say it. */
const N = (s: string) => PDFName.of(s), hex = (s: string) => Buffer.from(s).toString('hex').toUpperCase()

/** The first page says everything twice: once under the place that is covered (60, 60, to 300, 120 from the top), once below. */
async function secrets() {
  const doc = await PDFDocument.create(), { context } = doc, font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([500, 440]), other = doc.addPage([500, 440])
  page.setCropBox(0, 40, 500, 400)
  page.drawText('SECRETWORD', { x: 80, y: 350, size: 20, font })
  page.drawText('PLAINWORD', { x: 80, y: 200, size: 20, font })
  other.drawText('OTHERPAGE', { x: 80, y: 200, size: 20, font })
  const note = (rect: number[], o: Record<string, any>) => context.register(context.obj({ Type: 'Annot', Rect: rect, Border: [0, 0, 0], ...o }))
  const under = [80, 345, 220, 370], away = [80, 195, 220, 220], T = PDFHexString.fromText
  const form = doc.getForm()
  for (const [name, y] of [['UNDERANSWER', 340], ['KEPTANSWER', 100]] as const) { const f = form.createTextField(`${name}.name`); f.setText(name); f.addToPage(page, { x: 230, y, width: 60, height: 20 }) }
  const comment = note(under, { Subtype: 'Text', Contents: T('NOTETEXT') })
  const list = [
    note(under, { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('https://example.org/UNDERLINK') } }), note(away, { Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('https://example.org/KEPTLINK') } }),
    comment, note([400, 60, 480, 100], { Subtype: 'Popup', Parent: comment, Contents: T('POPUPTEXT') }), note([400, 120, 420, 140], { Subtype: 'Text', IRT: comment, Contents: T('REPLYTEXT') }),
  ]
  list.forEach(r => page.node.Annots()!.push(r))
  // The font comes from the group of pages, with something of the page beside it
  const group = doc.catalog.Pages(), own = page.node.Resources()!
  group.set(N('Resources'), own.clone(context)); (group.lookup(N('Resources')) as PDFDict).set(N('Properties'), context.obj({ X: { Said: PDFString.of('GROUPWORD') } }))
  page.node.delete(N('Resources'))
  const said = context.register(context.obj({ Type: 'StructElem', S: 'P', Pg: page.ref, ActualText: T('SPOKENWORD') }))
  doc.catalog.set(N('StructTreeRoot'), context.register(context.obj({ Type: 'StructTreeRoot', K: [said] })))
  return Buffer.from(await doc.save())
}
async function everything(doc: PDFDocument) {
  const all = doc.context.enumerateIndirectObjects().map(([, o]: [unknown, PDFObject]) => o instanceof PDFRawStream ? (() => { try { return Buffer.from(decodePDFRawStream(o).decode()).toString('latin1') } catch { return '' } })() + o.dict : String(o)).join('\n')
  return (word: string) => all.includes(hex(word)) || all.includes(word) || all.includes(PDFHexString.fromText(word).asString())
}
async function cover(page: Page, isMobile: boolean, [x1, y1, x2, y2]: number[], width: number) {
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
  await startEditing(page)
  await (isMobile ? page.getByRole('navigation', { name: 'כלים' }) : page.getByRole('toolbar', { name: 'כלים' })).getByRole('button', { name: 'כיסוי', exact: true }).click()
  const box = (await page.locator('#page-0').boundingBox())!, k = box.width / width
  await page.mouse.move(box.x + x1 * k, box.y + y1 * k); await page.mouse.down(); await page.mouse.move(box.x + x2 * k, box.y + y2 * k, { steps: 6 }); await page.mouse.up()
  await expect(page.locator('[data-object]')).toHaveCount(1)
}
async function save(page: Page) {
  await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
  return readFileSync((await (await confirmDownload(page)).path())!)
}

test('what is covered is nowhere in the saved file, and the rest is as it was', async ({ page, isMobile }) => {
  const errors = trackErrors(page), before = await secrets()
  const gone = ['SECRETWORD', 'UNDERLINK', 'UNDERANSWER', 'NOTETEXT', 'POPUPTEXT', 'REPLYTEXT', 'SPOKENWORD', 'GROUPWORD'], kept = ['OTHERPAGE', 'KEPTLINK', 'KEPTANSWER']
  const was = await everything(await PDFDocument.load(before))
  expect([...gone, ...kept].filter(w => !was(w))).toEqual([])
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'secrets.pdf', before, 'application/pdf')
  await page.getByRole('button', { name: 'לא עכשיו' }).click({ timeout: 3000 }).catch(() => {}) // the form is offered
  await cover(page, isMobile, [60, 60, 300, 120], 500)
  const bytes = await save(page), doc = await PDFDocument.load(bytes), has = await everything(doc)
  expect(gone.filter(has)).toEqual([])
  expect(kept.filter(w => !has(w))).toEqual([])
  // Text that was not covered went into the picture with its page
  expect(has('PLAINWORD')).toBe(false)
  const p = doc.getPage(0), c = p.getCropBox()
  expect([p.getWidth(), p.getHeight(), c.y, c.height, doc.getPageCount()]).toEqual([500, 440, 40, 400, 2])
  expect((p.node.Annots() as PDFArray).size()).toBe(2)
  expect(doc.getForm().getFields().map(f => f.getName())).toEqual(['KEPTANSWER.name'])

  await page.goto('about:blank'); await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'after.pdf', bytes, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
  /** How much of a part of the page is dark */
  const dark = (x: number, y: number, w: number, h: number) => page.evaluate(([x, y, w, h]) => {
    const c = document.querySelector<HTMLCanvasElement>('#page-0 canvas')!, k = c.width / 500, d = c.getContext('2d')!.getImageData(Math.round(x * k), Math.round(y * k), Math.round(w * k), Math.round(h * k)).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++
    return n / (d.length / 4)
  }, [x, y, w, h])
  expect(await dark(64, 64, 230, 50)).toBeGreaterThan(0.99)
  expect(await dark(64, 126, 230, 40)).toBe(0)
  const words = await dark(80, 225, 125, 16) // PLAINWORD, where it was
  expect(words).toBeGreaterThan(0.1); expect(words).toBeLessThan(0.6)
  expect(errors).toEqual([])
})

test('only hiding is there for whoever asks for it, and is remembered', async ({ page, isMobile }) => {
  const bytes = await makeTextPdf([['Hidden here']])
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'hide.pdf', bytes, 'application/pdf')
  await cover(page, isMobile, [50, 60, 250, 90], 595)
  if (isMobile) await page.getByRole('button', { name: 'הגדרות כלי' }).click()
  const only = page.getByRole('radio', { name: 'הסתרה בלבד' }).or(page.getByRole('button', { name: 'הסתרה בלבד' })).first()
  await only.click()
  await expect(page.getByText(/ומי שמחפש ימצא אותו/)).toBeVisible()
  if (isMobile) await page.keyboard.press('Escape')
  const has = await everything(await PDFDocument.load(await save(page)))
  expect(has('Hidden here')).toBe(true)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('toolStyles')!).redact.erase)).toBe(false)
})

test('a covered page still goes to Word, without what is covered', async ({ page, isMobile }) => {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'word.pdf', await makeTextPdf([['Covered words', 'Words in the open'], ['Second page']]), 'application/pdf')
  await cover(page, isMobile, [50, 65, 250, 90], 595)
  await page.evaluate(() => { location.hash = '#/tools/to-word' })
  await page.getByRole('button', { name: 'המר ל-Word והורד' }).click()
  const text = strFromU8(unzipSync(readFileSync((await (await confirmDownload(page)).path())!))['word/document.xml'])
  expect(['Words in the open', 'Second page', 'Covered'].map(w => text.includes(w))).toEqual([true, true, false])
})
