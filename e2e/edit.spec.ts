import { test, expect, type Page } from '@playwright/test'
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, StandardFonts } from 'pdf-lib'
import { readFileSync } from 'fs'
import { groupIntoLines, pageRuns } from '../src/utils/textEdit'
import { readLine } from '../src/read/order'
import { confirmDownload, makeTextPdf, trackErrors, upload, startEditing } from './fixtures'

/** Working on the page itself: taking hold of things, writing, marking, and what reaches the file. */

const objects = (page: Page, kind?: string) => page.locator(kind ? `[data-object][data-kind=${kind}]` : '[data-object]')
const undo = (page: Page) => page.getByRole('button', { name: /^בטל/ }).first()

async function open(page: Page, bytes: Buffer) {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'edit.pdf', bytes, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await page.evaluate(() => document.fonts.ready)
  await startEditing(page)
}
/** Points of the page to points of the window. */
async function onPage(page: Page, width = 595) {
  const box = (await page.locator('#page-0').boundingBox())!, k = box.width / width
  return (x: number, y: number) => [box.x + x * k, box.y + y * k] as const
}
async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 8 })
  await page.mouse.up()
}
async function tool(page: Page, name: string, isMobile: boolean) {
  const bar = page.getByRole('navigation', { name: 'כלים' })
  const names: Record<string, string> = { הדגשה: 'סימון', ציור: 'עט' }
  await startEditing(page)
  if (!isMobile) return page.getByRole('toolbar', { name: 'כלים' }).getByRole('button', { name, exact: true }).click()
  const there = bar.getByRole('button', { name: names[name] ?? name, exact: true })
  if (await there.count()) return there.click()
  await page.getByRole('button', { name: 'עוד', exact: true }).click()
  await page.getByRole('dialog', { name: 'עוד' }).getByRole('button', { name, exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'עוד' })).toBeHidden()
}
async function save(page: Page) {
  await page.getByRole('button', { name: /^(שמירה|הורד)$/ }).first().click()
  const download = await confirmDownload(page)
  return readFileSync((await download.path())!)
}
/** A colour of the page as it is drawn, at a point of it. */
const colourAt = (page: Page, x: number, y: number, width = 595) => page.evaluate(([x, y, width]) => {
  const c = document.querySelector<HTMLCanvasElement>('#page-0 canvas')!, k = c.width / width
  return [...c.getContext('2d')!.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data].slice(0, 3)
}, [x, y, width])
async function rectangle(page: Page, isMobile: boolean, from: [number, number], to: [number, number]) {
  await tool(page, 'צורות', isMobile)
  const at = await onPage(page)
  await drag(page, at(...from), at(...to))
  await expect(page.locator('[data-frame]')).toBeVisible()
}

test.describe('editing on the page', () => {
  test('a shape is moved, stretched and turned, and every step can be taken back', async ({ page, isMobile }) => {
    const errors = trackErrors(page)
    await open(page, await makeTextPdf([['One line']]))
    await rectangle(page, isMobile, [150, 200], [300, 320])
    const shape = objects(page, 'shape'), frame = page.locator('[data-frame]'), k = (await page.locator('#page-0').boundingBox())!.width / 595
    const first = (await frame.boundingBox())!
    expect(first.width / k).toBeCloseTo(150, -1)

    const middle = [first.x + first.width / 2, first.y + first.height / 2] as const
    // Away from the middle of the page, which it would be drawn to
    await drag(page, middle, [middle[0] - 30, middle[1] + 40])
    const moved = (await frame.boundingBox())!
    expect(moved.x - first.x).toBeCloseTo(-30, -1)
    expect(moved.y - first.y).toBeCloseTo(40, -1)
    expect(moved.width).toBeCloseTo(first.width, 0)

    const grip = async (name: string) => { const b = (await page.locator(`[data-handle=${name}]`).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const }
    const corner = await grip('se')
    await drag(page, corner, [corner[0] + 30, corner[1] + 20])
    const larger = (await frame.boundingBox())!
    expect(larger.width - moved.width).toBeCloseTo(30, -1)
    expect(larger.x).toBeCloseTo(moved.x, 0)

    const top = async () => (await shape.boundingBox())!.y, tops = [await top()]
    for (let i = 0; i < 2; i++) { await undo(page).click(); tops.push(await top()) }
    expect(tops[1]).toBeCloseTo(tops[0], 0)
    expect(tops[1] - tops[2]).toBeCloseTo(40, -1)
    await undo(page).click()
    await expect(shape).toHaveCount(0)

    await tool(page, 'חותמת', isMobile)
    const at = await onPage(page)
    await page.mouse.click(...at(300, 400))
    const round = await grip('rotate')
    await drag(page, round, [round[0] - 60, round[1] - 40])
    await expect.poll(() => frame.evaluate(el => el.style.transform)).toMatch(/rotate\(-?[1-9]/)
    await undo(page).click()
    await undo(page).click()
    await expect(objects(page)).toHaveCount(0)
    await expect(undo(page)).toBeDisabled()
    expect(errors).toEqual([])
  })

  test('several things at once: chosen with a frame, copied, and deleted', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a keyboard and a mouse')
    await open(page, await makeTextPdf([['One line']]))
    await rectangle(page, false, [100, 200], [180, 260])
    await rectangle(page, false, [220, 200], [300, 260])
    await tool(page, 'בחר', false)
    const at = await onPage(page)
    await page.mouse.click(...at(450, 500))
    await expect(page.locator('[data-frame]')).toHaveCount(0)
    await drag(page, at(80, 180), at(330, 300))
    await expect(page.locator('[data-frame]')).toHaveCount(2)
    await page.keyboard.press('Control+c')
    await page.mouse.move(...at(250, 450))
    await page.keyboard.press('Control+v')
    await expect(objects(page, 'shape')).toHaveCount(4)
    await page.keyboard.press('Delete')
    await expect(objects(page, 'shape')).toHaveCount(2)
    // The message offers it back, for as long as its line runs
    const toast = page.locator('.toast', { hasText: 'נמחקו' })
    await expect(toast.locator('.left-to-undo')).toBeVisible()
    await toast.getByRole('button', { name: 'ביטול' }).click()
    await expect(objects(page, 'shape')).toHaveCount(4)
    await page.keyboard.press('Control+z')
    await expect(objects(page, 'shape')).toHaveCount(2)
  })

  test('the options have a place of their own beside the page', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a sheet there')
    await open(page, await makeTextPdf([['One line']]))
    const still = (await page.locator('#page-0').boundingBox())!
    await tool(page, 'טקסט', false)
    const panel = page.getByRole('complementary', { name: 'הגדרות הכלי' }), sheet = page.locator('#page-0')
    await expect(panel).toBeVisible()
    const p = (await panel.boundingBox())!, s = (await sheet.boundingBox())!
    expect(p.x + p.width).toBeLessThan(s.x)
    // And the page does not jump when they come and go
    expect(s.x).toBe(still.x)
    await page.getByLabel('גודל התצוגה').selectOption('fit-width')
    await expect.poll(async () => { const s = (await sheet.boundingBox())!; return s.x - p.x - p.width }).toBeGreaterThan(0)
  })

  test('marking follows the lines of the text', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['First line of the page', 'Second line of the page']]))
    await tool(page, 'הדגשה', isMobile)
    const at = await onPage(page)
    // makeTextPdf writes from x = 60, with baselines 82 and 110 down the page
    await drag(page, at(100, 78), at(110, 106))
    const marks = page.locator('[data-marks] [data-object]')
    await expect(marks).toHaveCount(1)
    await expect(marks.locator('.hit')).toHaveCount(2)
    const k = (await page.locator('#page-0').boundingBox())!.width / 595
    // Only as high as the letters
    expect((await marks.locator('.hit').first().boundingBox())!.height / k).toBeLessThan(22)
    expect(String(await (await PDFDocument.load(await save(page))).getPage(0).node.Resources()!.lookup(PDFName.of('ExtGState')))).toContain('Multiply')
  })

  test('a text box: written in, left, entered again where it is pressed, and gone when empty', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['One line']]))
    const at = await onPage(page), box = page.locator('textarea[data-typing]')
    await tool(page, 'טקסט', isMobile)
    await page.mouse.click(...at(400, 300))
    await expect(box).toBeFocused()
    await page.keyboard.type('שלום')
    const short = (await box.boundingBox())!.width
    await page.keyboard.type(' וברכה לכולם')
    // It grows with what is written, away from the side it is read from
    await expect.poll(async () => (await box.boundingBox())!.width).toBeGreaterThan(short + 10)
    await page.keyboard.press('Escape')
    await expect(box).toHaveCount(0)
    await expect(objects(page, 'textbox')).toHaveText('שלום וברכה לכולם')

    const words = (await objects(page, 'textbox').boundingBox())!
    await page.mouse.click(words.x + words.width / 2, words.y + words.height / 2)
    if (!await box.count()) await page.mouse.click(words.x + words.width / 2, words.y + words.height / 2)
    await expect(box).toBeFocused()
    const caret = await box.evaluate((el: HTMLTextAreaElement) => el.selectionStart)
    expect(caret).toBeGreaterThan(3)
    expect(caret).toBeLessThan(14)
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Delete')
    await page.keyboard.press('Escape')
    await expect(objects(page, 'textbox')).toHaveCount(0)
  })

  test('the words of a box are found in the file in the order they are read', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['One line']]))
    const at = await onPage(page), box = page.locator('textarea[data-typing]')
    await tool(page, 'טקסט', isMobile)
    await page.mouse.click(...at(500, 300))
    await expect(box).toBeFocused()
    await page.keyboard.type('קובץ report-79.pdf נשלח עם HDMI 2.0 (כבל) ב-5% הנחה')
    await page.keyboard.press('Escape')
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await getDocument({ data: new Uint8Array(await save(page)) }).promise
    const { runs } = await pageRuns(doc, 0), line = groupIntoLines(runs).map(l => readLine(l).text).find(t => t.includes('report'))
    expect(line).toBe('קובץ report-79.pdf נשלח עם HDMI 2.0 (כבל) ב-5% הנחה')
  })

  test('the date of today is one press away, in either calendar', async ({ page, isMobile }) => {
    await page.clock.setFixedTime(new Date(2026, 8, 26, 12)) // the fifteenth of Tishrei
    const box = page.locator('textarea[data-typing]')
    for (const [calendar, says] of [['לועזי', 'היום 26.9.2026'], ['עברי', 'היום ט״ו בתשרי תשפ״ז']]) {
      await page.goto('/#/settings')
      await page.getByRole('button', { name: calendar, exact: true }).click()
      await open(page, await makeTextPdf([['One line']]))
      await tool(page, 'טקסט', isMobile)
      await page.mouse.click(...(await onPage(page))(400, 300))
      await expect(box).toBeFocused()
      await page.keyboard.type('היום ')
      await page.getByRole('button', { name: 'התאריך של היום' }).click()
      await expect(box).toHaveValue(says)
      await expect(box).toBeFocused()
      await page.keyboard.press('Escape')
    }
  })

  test('a signature is made in the settings out of a photo, and waits in the editor', async ({ page, isMobile }) => {
    await page.goto('/#/settings', { waitUntil: 'networkidle' })
    // Ink on paper that the light falls on unevenly
    const photo = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 600; c.height = 300
      const x = c.getContext('2d')!, light = x.createLinearGradient(0, 0, 600, 0)
      light.addColorStop(0, '#f0ede4'); light.addColorStop(1, '#8d8b85')
      x.fillStyle = light; x.fillRect(0, 0, 600, 300)
      x.strokeStyle = '#1a2a70'; x.lineWidth = 8
      x.beginPath(); x.moveTo(150, 150); x.bezierCurveTo(250, 50, 350, 250, 450, 150); x.stroke()
      return c.toDataURL('image/jpeg', 0.9).split(',')[1]
    })
    await page.getByRole('button', { name: 'חתימה חדשה' }).click()
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: 'תמונה', exact: true }).click()
    await sheet.locator('input[type=file]').setInputFiles({ name: 's.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') })
    await expect(sheet.getByAltText('החתימה מהתמונה')).toBeVisible()
    await sheet.getByRole('button', { name: 'שמירה', exact: true }).click()
    const saved = page.getByText('חתימה 1', { exact: true }).locator('xpath=ancestor::*[.//img][1]').locator('img')
    await expect(saved).toBeVisible()
    // Only the ink is left, cut close around it
    const seen = await saved.evaluate(async (img: HTMLImageElement) => {
      await img.decode()
      const c = document.createElement('canvas'), w = c.width = img.naturalWidth, h = c.height = img.naturalHeight, x = c.getContext('2d')!
      x.drawImage(img, 0, 0)
      const d = x.getImageData(0, 0, w, h).data
      let inked = 0
      for (let i = 3; i < d.length; i += 4) if (d[i] > 40) inked++
      return { w, h, share: inked / (w * h) }
    })
    expect(seen.w).toBeLessThan(360)
    expect(seen.h).toBeLessThan(160)
    expect(seen.share).toBeGreaterThan(0.02)
    expect(seen.share).toBeLessThan(0.3)

    await open(page, await makeTextPdf([['One line']]))
    await tool(page, 'חתימה', isMobile)
    await expect(page.getByRole('button', { name: 'הוספת החתימה חתימה 1' })).toBeVisible()
  })

  test('a comment is written to the file as a comment, and can be read from it', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['One line']]))
    const at = await onPage(page)
    await tool(page, 'הערה', isMobile)
    await page.mouse.click(...at(300, 300))
    await page.getByRole('textbox', { name: 'ההערה' }).fill('לבדוק עם יעל')
    await page.getByRole('button', { name: 'סיום', exact: true }).last().click()
    const bytes = await save(page)
    const out = await PDFDocument.load(bytes), notes = out.getPage(0).node.Annots() as PDFArray
    const note = notes.lookup(0, PDFDict)
    expect(String(note.get(PDFName.of('Subtype')))).toBe('/Text')
    expect((note.get(PDFName.of('Contents')) as PDFHexString).decodeText()).toBe('לבדוק עם יעל')

    await page.reload()
    await open(page, bytes)
    await page.getByRole('button', { name: 'הערה: לבדוק עם יעל' }).click()
    await expect(page.getByRole('dialog', { name: 'הערה שהגיעה עם הקובץ' })).toContainText('לבדוק עם יעל')
  })

  test('looking at a line of the page without changing it leaves nothing behind', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['Only line']]))
    const at = await onPage(page)
    await tool(page, 'ערוך טקסט', isMobile)
    await page.mouse.click(...at(90, 78))
    await expect(page.locator('textarea[data-typing]')).toHaveValue('Only line')
    await page.keyboard.press('Escape')
    await expect(objects(page)).toHaveCount(0)
    await expect(page.locator('[data-cover]')).toHaveCount(0)
    await expect(undo(page)).toBeDisabled()
  })

  test('what is put on a cropped, turned page is in the same place in the file', async ({ page, isMobile }) => {
    const doc = await PDFDocument.create(), sheet = doc.addPage([900, 700])
    sheet.drawText('Cropped', { x: 200, y: 200, size: 20, font: await doc.embedFont(StandardFonts.Helvetica) })
    sheet.setCropBox(50, 40, 700, 500)
    sheet.setRotation({ type: 'degrees', angle: 90 } as any)
    await open(page, Buffer.from(await doc.save()))
    // Shown 500 wide and 700 high
    const at = await onPage(page, 500)
    await tool(page, 'כיסוי', isMobile)
    await drag(page, at(120, 300), at(220, 340))
    await expect(objects(page, 'shape')).toHaveCount(1)
    const bytes = await save(page)
    await page.reload()
    await open(page, bytes)
    const dark = async (x: number, y: number) => (await colourAt(page, x, y, 500))[0] < 60
    expect([await dark(124, 304), await dark(216, 336), await dark(114, 304), await dark(226, 336), await dark(170, 346)]).toEqual([true, true, false, false, false])
  })

  test('pictures of every kind reach the file the way they were seen', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['One line']]))
    const [webp, jpeg] = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 60; c.height = 30
      const x = c.getContext('2d')!
      x.fillStyle = '#c00'; x.fillRect(0, 0, 60, 30)
      return [c.toDataURL('image/webp'), c.toDataURL('image/jpeg')].map(d => d.split(',')[1])
    })
    // The same photo, with a note from the camera that it was held on its side
    const plain = Buffer.from(jpeg, 'base64')
    const exif = Buffer.from('ffe1002245786966000049492a00080000000100120103000100000006000000' + '00000000', 'hex')
    const photo = Buffer.concat([plain.subarray(0, 2), exif, plain.subarray(2)])
    const input = page.locator('input[type=file][accept="image/*"]').first()
    await input.setInputFiles({ name: 'a.webp', mimeType: 'image/webp', buffer: Buffer.from(webp, 'base64') })
    await expect(objects(page, 'image')).toHaveCount(1)
    await input.setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: photo })
    await expect(objects(page, 'image')).toHaveCount(2)
    const seen = await objects(page, 'image').last().evaluate((el: HTMLImageElement) => el.naturalHeight > el.naturalWidth)
    expect(seen).toBe(true)
    const pictures = (await PDFDocument.load(await save(page))).getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict)
    const sizes = pictures.keys().map(k => { const d = (pictures.lookup(k) as any).dict as PDFDict; return ['Width', 'Height'].map(n => Number(String(d.get(PDFName.of(n))))).join('x') })
    expect(sizes.sort()).toEqual(['30x60', '60x30'])
  })

  test('the eraser rubs out where it passes, or the whole stroke', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['One line']]))
    const at = await onPage(page), strokes = objects(page, 'draw')
    await tool(page, 'ציור', isMobile)
    await drag(page, at(100, 250), at(300, 250))
    await drag(page, at(100, 350), at(300, 350))
    await expect(strokes).toHaveCount(2)
    await tool(page, 'מחק', isMobile)
    await drag(page, at(200, 230), at(200, 275))
    // The upper one is in two now, with a gap; the lower was not touched
    await expect(strokes).toHaveCount(3)
    await undo(page).click()
    await expect(strokes).toHaveCount(2)
    await page.getByRole('button', { name: 'קו שלם' }).first().click()
    await drag(page, at(200, 230), at(200, 275))
    await expect(strokes).toHaveCount(1)
    await undo(page).click()
    await expect(strokes).toHaveCount(2)
  })
})

test.describe('with a finger', () => {
  test.skip(({ isMobile }) => !isMobile, 'touch')

  const finger = async (page: Page) => {
    const touch = await page.context().newCDPSession(page)
    return async (from: readonly [number, number], to: readonly [number, number]) => {
      const send = (type: string, p?: readonly [number, number]) => touch.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
      await send('touchStart', from)
      for (let i = 1; i <= 10; i++) { await send('touchMove', [from[0] + (to[0] - from[0]) * i / 10, from[1] + (to[1] - from[1]) * i / 10]); await page.waitForTimeout(16) }
      await send('touchEnd')
    }
  }

  test('a text box that was just written follows the finger, and the bars stay when the work is done', async ({ page }) => {
    await open(page, await makeTextPdf([['One line'], ['Two']]))
    await tool(page, 'טקסט', true)
    const swipe = await finger(page), at = await onPage(page), words = objects(page, 'textbox')
    await page.touchscreen.tap(...at(400, 300))
    await page.keyboard.type('שלום לכולם')
    await page.keyboard.press('Escape')
    const before = (await words.boundingBox())!, middle = [before.x + before.width / 2, before.y + before.height / 2] as const
    await swipe(middle, [middle[0] - 40, middle[1] + 90])
    await expect.poll(async () => (await words.boundingBox())!.y - before.y).toBeGreaterThan(60)
    await expect(page.locator('textarea[data-typing]')).toHaveCount(0)
    await page.getByRole('button', { name: 'סיום', exact: true }).click()
    await expect(page.locator('[data-frame]')).toHaveCount(0)
    await expect(page.locator('.ed.quiet')).toHaveCount(0)
  })

  test('a chosen thing follows the finger, and the page scrolls when nothing is chosen', async ({ page }) => {
    await open(page, await makeTextPdf([['One line'], ['Two'], ['Three']]))
    await rectangle(page, true, [150, 300], [350, 450])
    const swipe = await finger(page)
    const scrolled = () => page.locator('.pdf-scroll-container').evaluate(el => el.scrollTop)
    const at = await onPage(page), before = (await objects(page, 'shape').boundingBox())!, top = await scrolled()
    await swipe(at(250, 380), at(270, 520))
    const after = (await objects(page, 'shape').boundingBox())!
    expect(after.y - before.y).toBeGreaterThan(60)
    expect(await scrolled()).toBe(top)

    await page.getByRole('button', { name: 'סיום', exact: true }).click()
    await expect(page.locator('[data-frame]')).toHaveCount(0)
    await swipe([200, 600], [200, 300])
    await expect.poll(scrolled).toBeGreaterThan(top + 100)
    expect((await objects(page, 'shape').count())).toBe(1)
  })
})

test('a tap right after a quick stroke of the pen is not lost', async ({ page, context, isMobile }) => {
  test.skip(!isMobile, 'for fingers')
  await open(page, await makeTextPdf([['One line']]))
  await tool(page, 'ציור', true)
  const cdp = await context.newCDPSession(page)
  for (let round = 0; round < 3; round++) {
    const from = { x: 330, y: 320 + round * 50 }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x - i * 30, y: from.y + i }] })
      await page.waitForTimeout(16)
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(objects(page, 'draw')).toHaveCount(1)
    await undo(page).tap()
    await expect(objects(page, 'draw')).toHaveCount(0)
  }
})
