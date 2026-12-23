import { test, expect, type Page } from '@playwright/test'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, StandardFonts, decodePDFRawStream, type PDFObject } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readFileSync } from 'fs'
import { confirmDownload, trackErrors, upload } from './fixtures'

const N = (s: string) => PDFName.of(s), hex = (s: string) => Buffer.from(s).toString('hex').toUpperCase()

/**
 * Four pages, "SECRET1" to "SECRET4", with everything that leads from page to
 * page: a link to page 3, one by name to page 4, a table of contents, notes that
 * name their page, and a form whose fields are all under one top.
 */
async function book() {
  const doc = await PDFDocument.create(), { context } = doc, font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3, 4].map(n => { const p = doc.addPage([400, 500]); p.drawText(`SECRET${n}`, { x: 40, y: 400, size: 24, font }); return p })
  const to = (i: number) => context.obj([pages[i].ref, N('XYZ'), 0, 480, null])
  const note = (o: Record<string, PDFObject | string | number>, i: number) => context.register(context.obj({ Type: 'Annot', Rect: [40, 300, 200, 330], Border: [0, 0, 0], P: pages[i].ref, ...o }))
  const form = doc.getForm()
  ;[0, 1, 2, 3].forEach(i => { const f = form.createTextField(`form.page${i + 1}`); f.setText(`ANSWER${i + 1}`); f.addToPage(pages[i], { x: 40, y: 200, width: 200, height: 24 }) })
  pages.forEach((p, i) => p.node.Annots()!.push(note({ Subtype: 'Link', A: context.obj({ S: 'GoTo', D: i ? to(0) : to(2) }) }, i)))
  pages[0].node.Annots()!.push(note({ Subtype: 'Link', Dest: PDFString.of('last') }, 0))
  doc.catalog.set(N('Names'), context.obj({ Dests: { Names: [PDFString.of('last'), to(3)] } }))
  // One, with Three under it; Two; Four by its name
  const top = context.nextRef(), refs = [1, 2, 3, 4].map(() => context.nextRef())
  const line = (t: string, o: Record<string, PDFObject>) => context.obj({ Title: PDFHexString.fromText(t), ...o })
  context.assign(refs[0], line('ראשון', { Parent: top, Next: refs[1], First: refs[2], Last: refs[2], Count: context.obj(-1), Dest: to(0) }))
  context.assign(refs[1], line('שני', { Parent: top, Prev: refs[0], Next: refs[3], Dest: to(1) }))
  context.assign(refs[2], line('שלישי', { Parent: refs[0], A: context.obj({ S: 'GoTo', D: to(2) }) }))
  context.assign(refs[3], line('רביעי', { Parent: top, Prev: refs[1], Dest: PDFString.of('last') }))
  context.assign(top, context.obj({ Type: 'Outlines', First: refs[0], Last: refs[3], Count: 3 }))
  doc.catalog.set(N('Outlines'), top)
  return Buffer.from(await doc.save())
}

/** All that is written anywhere in a file, seen or not. */
async function everything(bytes: Buffer) {
  const doc = await PDFDocument.load(bytes)
  return doc.context.enumerateIndirectObjects().map(([, o]) => o instanceof PDFRawStream ? (() => { try { return Buffer.from(decodePDFRawStream(o).decode()).toString('latin1') } catch { return '' } })() : String(o)).join('\n')
}
const holds = (all: string, word: string) => all.includes(hex(word)) || all.includes(word) || all.includes(PDFHexString.fromText(word).asString())
/** The table of contents as lines: depth, title, page. */
function contents(doc: PDFDocument) {
  const out: string[] = [], pages = doc.getPages().map(p => p.ref)
  const walk = (o: PDFDict | undefined, depth: number) => {
    for (let i = o?.lookup(N('First')); i instanceof PDFDict; i = i.lookup(N('Next'))) {
      const d = i.lookup(N('Dest'))
      out.push(`${'-'.repeat(depth)}${(i.lookup(N('Title')) as PDFHexString).decodeText()} ${d instanceof PDFArray ? pages.indexOf(d.get(0) as PDFRef) + 1 : ''}`)
      walk(i, depth + 1)
    }
  }
  walk(doc.catalog.lookup(N('Outlines')) as PDFDict | undefined, 0)
  return out
}
/** Where the links of a page lead: page numbers, 0 for nowhere. */
const links = (doc: PDFDocument, page: number) => doc.getPage(page).node.Annots()!.asArray().map(r => doc.context.lookup(r, PDFDict)).filter(a => a.lookup(N('Subtype')) === N('Link')).map(a => {
  const action = a.lookup(N('A')) as PDFDict | undefined, d = a.lookup(N('Dest')) ?? action?.lookup(N('D'))
  return d instanceof PDFArray ? doc.getPages().findIndex(p => p.ref === d.get(0)) + 1 : 0
})
const open = async (page: Page, tool: string) => {
  await page.goto(`/#/tools/${tool}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  await upload(page, 'book.pdf', await book(), 'application/pdf')
  await expect(page.locator('[data-open-file]')).toContainText('book.pdf')
}
const saved = async (page: Page, button: string | RegExp) => {
  await page.getByRole('button', { name: button }).click()
  return readFileSync((await (await confirmDownload(page)).path())!)
}

test.describe('a page that is out is out', () => {
  test('deleting a page leaves nothing of it, and the links and contents follow the others', async ({ page }) => {
    const errors = trackErrors(page)
    await open(page, 'organize')
    await page.locator('[data-page-cell]').nth(2).getByLabel('מחק').click()
    await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
    await expect(page.locator('[data-page-cell]')).toHaveCount(3)
    const bytes = await saved(page, /הורד PDF/), all = await everything(bytes), doc = await PDFDocument.load(bytes)
    for (const word of ['SECRET1', 'SECRET2', 'SECRET4', 'ANSWER1', 'ANSWER4']) expect(holds(all, word), word).toBe(true)
    for (const word of ['SECRET3', 'ANSWER3']) expect(holds(all, word), word).toBe(false)
    expect(contents(doc)).toEqual(['ראשון 1', 'שני 2', 'רביעי 3'])
    expect([links(doc, 0), links(doc, 1), links(doc, 2)]).toEqual([[0, 3], [1], [1]])
    expect(doc.getForm().getFields().map(f => f.getName())).toEqual(['form.page1', 'form.page2', 'form.page4'])
    expect(errors).toEqual([])
  })

  test('a page taken out alone brings no other', async ({ page }) => {
    await open(page, 'extract')
    await page.getByPlaceholder(/1-3/).fill('1')
    const bytes = await saved(page, /חלץ דפים/), all = await everything(bytes), doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
    expect([1, 2, 3, 4].map(n => holds(all, `SECRET${n}`) || holds(all, `ANSWER${n}`) && 'answer')).toEqual([true, false, false, false])
    expect(contents(doc)).toEqual(['ראשון 1'])
  })

  test('turning the order over takes the links and the contents along', async ({ page }) => {
    await open(page, 'reverse')
    await page.getByRole('button', { name: /^הפוך סדר/ }).click()
    await expect(page.getByText('סדר הדפים הופך')).toBeVisible()
    const doc = await PDFDocument.load(await saved(page, /הורד PDF/))
    expect(contents(doc)).toEqual(['ראשון 4', '-שלישי 2', 'שני 3', 'רביעי 1'])
    expect([0, 1, 2, 3].map(i => links(doc, i))).toEqual([[4], [4], [4], [2, 1]])
  })

  test('a long document whose pages all lead to each other can be changed', async ({ page }) => {
    const doc = await PDFDocument.create(), pages = Array.from({ length: 1500 }, () => doc.addPage([200, 200]))
    pages.forEach((p, i) => p.node.set(N('Annots'), doc.context.obj([doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [pages[(i + 1) % pages.length].ref, N('Fit')] }))])))
    await page.goto('/#/tools/reverse', { waitUntil: 'networkidle' })
    await page.waitForTimeout(500)
    await upload(page, 'long.pdf', Buffer.from(await doc.save()), 'application/pdf')
    await page.getByRole('button', { name: /^הפוך סדר 1500/ }).click()
    await expect(page.getByText('סדר הדפים הופך')).toBeVisible({ timeout: 30_000 })
    const out = await PDFDocument.load(await saved(page, /הורד PDF/))
    expect([out.getPageCount(), ...links(out, 0), ...links(out, 1), ...links(out, 1499)]).toEqual([1500, 1500, 1, 1499])
  })

  test('merging takes only the pages that are left in, with what they share once', async ({ page }) => {
    await page.goto('/#/tools/merge', { waitUntil: 'networkidle' })
    await page.waitForTimeout(400)
    const file = { name: 'book.pdf', mimeType: 'application/pdf', buffer: await book() }
    await page.locator('.drop input[type=file]').setInputFiles([file])
    await expect(page.getByText(/4 עמודים/).first()).toBeVisible()
    const bytes = await saved(page, /הורד|מזג והורד/), doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(4)
    expect(links(doc, 0)).toEqual([3, 4])
    const fonts = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.get(N('Type')) === N('Font') && String(o.get(N('BaseFont'))) === '/Helvetica')
    expect(fonts.length).toBeLessThanOrEqual(3)
    expect(contents(doc)).toEqual(['ראשון 1', '-שלישי 3', 'שני 2', 'רביעי 4'])
  })

  test('a merged file has a line for each of its files, with their contents under it, and what they call their pages', async ({ page }) => {
    await page.goto('/#/tools/merge', { waitUntil: 'networkidle' })
    await page.waitForTimeout(400)
    const sheets = await PDFDocument.create()
    for (let i = 0; i < 3; i++) sheets.addPage([400, 500])
    sheets.catalog.set(N('PageLabels'), sheets.context.obj({ Nums: [0, { P: PDFString.of('S-10'), S: 'D' }] }))
    // Its contents are under its own name already
    const line = sheets.context.nextRef(), top = sheets.context.register(sheets.context.obj({ Type: 'Outlines', First: line, Last: line, Count: 1 }))
    sheets.context.assign(line, sheets.context.obj({ Title: PDFHexString.fromText('גיליונות'), Parent: top, Dest: [sheets.getPage(0).ref, 'Fit'] }))
    sheets.catalog.set(N('Outlines'), top)
    const plain = await PDFDocument.create()
    plain.addPage([400, 500])
    const file = async (name: string, buffer: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(buffer) })
    await page.locator('.drop input[type=file]').setInputFiles([await file('ספר.pdf', await book()), await file('גיליונות.pdf', await sheets.save()), await file('מכתב.pdf', await plain.save())])
    await expect(page.locator('[data-merge-page]')).toHaveCount(8)
    const bytes = await saved(page, /הורד|מזג והורד/), doc = await PDFDocument.load(bytes)
    expect(contents(doc)).toEqual(['ספר 1', '-ראשון 1', '--שלישי 3', '-שני 2', '-רביעי 4', 'גיליונות 5', 'מכתב 8'])
    const top2 = doc.catalog.lookup(N('Outlines'), PDFDict)
    expect(String(top2.get(N('Count')))).toBe('6')
    expect(await (await getDocument({ data: new Uint8Array(bytes) }).promise).getPageLabels()).toEqual(['1', '2', '3', '4', 'S-101', 'S-102', 'S-103', '8'])
  })
})
