import { test, expect, type Browser, type Page } from '@playwright/test'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { strFromU8, unzipSync } from 'fflate'
import { readFileSync } from 'fs'
import { makePdf, trackErrors, upload } from './fixtures'

/*
 * Photographs of paper. They are made here: a sheet lying on a table, seen from
 * the side with a shadow over it, so where its corners are is known exactly.
 */
interface Photo { file: Buffer; corners: Array<{ x: number; y: number }> }
const WORDS = 'the meeting of the committee began at ten and the minutes of the last one were read and approved by all of those present '

async function photograph(browser: Browser, { turn = 4, lean = 28, table = '#5b4636', mark = '#c0392b', shadow = .45, down = 0, sheet = `<p>${WORDS.repeat(22)}</p>` } = {}): Promise<Photo> {
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 1.6, isMobile: false })
  await page.setContent(`<style>
    body { margin: 0; height: 1200px; overflow: hidden; background: repeating-linear-gradient(94deg, #0000 0 34px, #0002 34px 37px), ${table}; display: grid; place-items: center; perspective: 960px }
    #sheet { position: relative; width: 620px; height: 877px; background: #f4f1ea; transform: translateY(${down}px) rotateX(${lean}deg) rotateZ(${turn}deg); font: 15px/1.6 serif; box-shadow: 0 3px 14px #0009 }
    #sheet p { position: absolute; inset: 150px 60px 60px; margin: 0; overflow: hidden; color: #222 }
    #sheet i { position: absolute; width: 0; height: 0 } #sheet b { position: absolute; top: 50px; left: 60px; width: 120px; height: 60px; background: ${mark} }
    #shadow { position: absolute; inset: 0; background: linear-gradient(115deg, #0000 45%, rgba(0,0,20,${shadow}) 52%) }
  </style><div id="sheet"><b></b>${sheet}${['left:0;top:0', 'right:0;top:0', 'right:0;bottom:0', 'left:0;bottom:0'].map(s => `<i style="${s}"></i>`).join('')}</div><div id="shadow"></div>`)
  const corners = await page.locator('#sheet i').evaluateAll(all => all.map(e => { const r = e.getBoundingClientRect(); return { x: r.x / 900, y: r.y / 1200 } }))
  // The browser itself now and then says it cannot, right after the page was made
  const take = () => page.screenshot({ type: 'jpeg', quality: 92 }), file = await take().catch(() => page.waitForTimeout(500).then(take))
  await page.close()
  return { file, corners }
}
const asFile = (name: string, { file }: Photo) => ({ name, mimeType: 'image/jpeg', buffer: file })
const pages = (page: Page) => page.locator('.scans [data-grid-cell]')
const made = async (page: Page, n: number) => {
  await expect(pages(page)).toHaveCount(n, { timeout: 40_000 })
  await expect(page.locator('.scans [role=status]')).toHaveCount(0, { timeout: 60_000 })
}
/** Opens the tool without the camera, and gives it the photographs. */
async function scan(page: Page, photos: Photo[]) {
  await page.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotFoundError') } })
  await page.goto('/#/tools/scan', { waitUntil: 'networkidle' })
  const camera = page.getByRole('dialog', { name: 'סריקה במצלמה' })
  if (await page.evaluate(() => innerWidth < 768)) { await expect(camera).toContainText('לא נמצאה כאן מצלמה'); await camera.locator('input[type=file]').setInputFiles(photos.map((p, i) => asFile(`p${i}.jpg`, p))) }
  else await page.locator('.panel input[type=file]').setInputFiles(photos.map((p, i) => asFile(`p${i}.jpg`, p)))
  await made(page, photos.length)
}
/** Reads the picture of a page: how light its paper is where the shadow was and where it was not, and where the red mark is. */
const look = (page: Page) => page.locator('.cam-page').evaluate(async (img: HTMLImageElement) => {
  await img.decode()
  const c = document.createElement('canvas'), w = c.width = img.naturalWidth, h = c.height = img.naturalHeight, g = c.getContext('2d')!
  g.drawImage(img, 0, 0)
  const mean = (x: number, y: number) => { const { data } = g.getImageData(Math.round(x * w), Math.round(y * h), 12, 12); let r = 0, gr = 0, b = 0; for (let i = 0; i < data.length; i += 4) { r += data[i]; gr += data[i + 1]; b += data[i + 2] } return [r, gr, b].map(v => Math.round(v / 144)) }
  const all = g.getImageData(0, 0, w, h).data, tones = new Set<number>()
  for (let i = 0; i < all.length; i += 4 * 37) tones.add(all[i])
  return { ratio: w / h, light: mean(.04, .3), shade: mean(.95, .9), mark: mean(.19, .09), beside: mean(.35, .09), tones: tones.size }
})
async function corners(page: Page) {
  await page.getByRole('button', { name: 'פינות' }).click()
  const at = await page.locator('.corner-hold').evaluateAll(all => all.map(e => ({ x: parseFloat((e as HTMLElement).style.left) / 100, y: parseFloat((e as HTMLElement).style.top) / 100 })))
  return at
}

test('the page is found on the photograph, straightened, and freed of the shadow', async ({ page, browser }) => {
  const errors = trackErrors(page), photo = await photograph(browser)
  await scan(page, [photo])
  await pages(page).getByRole('button').first().click()
  const color = await look(page)
  expect(Math.abs(color.ratio / (210 / 297) - 1)).toBeLessThan(.02)
  for (const v of [...color.light, ...color.shade, ...color.beside]) expect(v).toBeGreaterThan(238)
  expect(color.mark[0] - color.mark[1]).toBeGreaterThan(90)

  const one = page.getByRole('dialog', { name: 'דף 1' })
  await one.getByRole('button', { name: 'שחור־לבן' }).click()
  await expect.poll(async () => (await look(page)).tones, { timeout: 30_000 }).toBeLessThanOrEqual(2)
  await one.getByRole('button', { name: 'צילום', exact: true }).click()
  await expect.poll(async () => (await look(page)).shade[0], { timeout: 30_000 }).toBeLessThan(180)

  const at = await corners(page)
  photo.corners.forEach((c, i) => expect(Math.hypot(at[i].x - c.x, (at[i].y - c.y) * 4 / 3), `corner ${i}`).toBeLessThan(.006))
  expect(errors).toEqual([])
})

test('a page that goes on out of the photograph is not cut short, and its lines are straight', async ({ page, browser }) => {
  const photo = await photograph(browser, { turn: 9, lean: 14, down: 330, shadow: .2 })
  await scan(page, [photo])
  await pages(page).getByRole('button').first().click()
  // Beyond the photograph all is white, with no line where it ends
  const edge = await page.locator('.cam-page').evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const c = document.createElement('canvas'), w = c.width = img.naturalWidth, h = c.height = img.naturalHeight, g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const { data } = g.getImageData(Math.round(w * .955), Math.round(h * .5), 8, Math.floor(h * .5))
    return Math.min(...data.filter((_, i) => i % 4 !== 3))
  })
  expect(edge).toBeGreaterThan(215)
  const at = await corners(page), [tl, tr, br, bl] = photo.corners.map(c => ({ x: c.x, y: c.y * 4 / 3 })), [a, b, c, d] = at.map(p => ({ x: p.x, y: p.y * 4 / 3 }))
  type P = typeof a
  const off = (p: P, u: P, v: P) => Math.abs((v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x)) / Math.hypot(v.x - u.x, v.y - u.y), leans = (u: P, v: P) => Math.atan2(v.y - u.y, v.x - u.x) * 180 / Math.PI
  expect(Math.hypot(a.x - tl.x, a.y - tl.y)).toBeLessThan(.01)
  expect(Math.hypot(b.x - tr.x, b.y - tr.y)).toBeLessThan(.01)
  // The lower side is where the photograph no longer is, on the page's own long sides and nearly as the page lies
  expect(Math.min(at[2].y, at[3].y)).toBeGreaterThan(.99)
  expect(off(c, tr, br)).toBeLessThan(.015)
  expect(off(d, tl, bl)).toBeLessThan(.015)
  expect(Math.abs(leans(d, c) - leans(bl, br))).toBeLessThan(4)
  // Every corner can be taken hold of
  for (const hold of await page.locator('.corner-hold').all()) await expect(hold).toBeInViewport()
})

test('scanned pages become a PDF, or join the open one', async ({ page, browser }) => {
  const errors = trackErrors(page)
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'have.pdf', await makePdf(2), 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
  await scan(page, [await photograph(browser), await photograph(browser, { turn: -6, table: '#2c3e50', mark: '#1f5fc0' })])
  await page.getByRole('group', { name: 'איך הדפים ייראו' }).getByRole('button', { name: 'שחור־לבן' }).click()
  const wait = page.waitForEvent('download')
  await page.getByRole('button', { name: /יצירת PDF/ }).click()
  const ask = page.getByRole('dialog', { name: /שם הקובץ/ })
  await expect(ask.getByRole('textbox')).toHaveValue(/^סריקה \d\d\.\d\d\.\d{4}$/)
  await ask.getByRole('button', { name: 'הורד' }).click()
  const file = await wait
  const { readFile } = await import('node:fs/promises'), doc = await PDFDocument.load(await readFile((await file.path())!))
  expect(doc.getPages().map(p => [Math.round(p.getWidth()), Math.round(p.getHeight())])).toEqual([[595, 842], [595, 842]])
  const bits = doc.context.enumerateIndirectObjects().flatMap(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image') ? [String(o.dict.get(PDFName.of('BitsPerComponent')))] : [])
  expect(bits).toEqual(['1', '1'])

  await expect(page.getByRole('dialog', { name: 'הפעולה הסתיימה' })).toContainText('הסריקה מוכנה')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /הוספה לסוף/ }).click()
  await expect(page.locator('.pdf-page-wrapper')).toHaveCount(4)
  await expect(page.locator('#page-2 canvas[data-drawn]')).toBeVisible()
  const ink = await page.locator('#page-2 canvas.pdf-canvas').evaluate((c: HTMLCanvasElement) => {
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    let dark = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark++
    return dark / (data.length / 4)
  })
  expect(ink).toBeGreaterThan(.02)
  expect(ink).toBeLessThan(.3)
  expect(errors).toEqual([])
})

test('pages can be put in order, moved at the corners, taken away and brought back, and wait for the next time', async ({ page, browser }) => {
  await scan(page, [await photograph(browser), await photograph(browser, { turn: -5, table: '#3a3f44', mark: '#1f5fc0' })])
  const first = pages(page).first().locator('img')
  // The second is dragged to be the first
  const grip = page.getByRole('img', { name: 'גרירה לשינוי הסדר' }), from = (await grip.nth(1).boundingBox())!, to = (await grip.nth(0).boundingBox())!
  const was = await first.getAttribute('src')
  await page.mouse.move(from.x + 20, from.y + 20); await page.mouse.down()
  await page.mouse.move(to.x + 20, to.y + 20, { steps: 8 }); await page.mouse.up()
  await expect(first).not.toHaveAttribute('src', was!)

  await pages(page).getByRole('button').first().click()
  await corners(page)
  const corner = page.locator('.corner-hold').first(), box = (await corner.boundingBox())!, before = await corner.evaluate(e => (e as HTMLElement).style.left)
  await page.mouse.move(box.x + 24, box.y + 24); await page.mouse.down()
  await page.mouse.move(box.x + 54, box.y + 54, { steps: 5 })
  await expect(page.locator('.glass')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('.glass')).toHaveCount(0)
  expect(await corner.evaluate(e => (e as HTMLElement).style.left)).not.toBe(before)
  const src = await first.getAttribute('src')
  await page.getByRole('button', { name: 'זהו' }).click()
  await expect(page.locator('.cam-page')).not.toHaveAttribute('src', src!, { timeout: 30_000 })

  await page.getByRole('button', { name: 'מחיקה' }).click()
  await page.getByRole('button', { name: 'חזרה לכל הדפים' }).click()
  await expect(pages(page)).toHaveCount(1)
  await page.locator('.toast').getByRole('button').first().click()
  await expect(pages(page)).toHaveCount(2)

  await page.waitForTimeout(500)
  await page.reload({ waitUntil: 'networkidle' })
  await made(page, 2)
  await page.getByRole('button', { name: 'התחלה מחדש' }).click()
  await expect(pages(page)).toHaveCount(0)
})

test('leaving in the middle loses nothing', async ({ page, browser }) => {
  await scan(page, [await photograph(browser)])
  await page.locator('.panel input[type=file]').first().setInputFiles([asFile('later.jpg', await photograph(browser, { turn: -5, table: '#3a3f44' }))])
  await page.evaluate(() => { location.hash = '#/' })
  await expect(pages(page)).toHaveCount(0)
  await page.waitForTimeout(6000)
  await page.evaluate(() => { location.hash = '#/tools/scan' })
  await made(page, 2)
})

test.describe('the camera', () => {
  test.beforeEach(({ isMobile }) => test.skip(!isMobile, 'on a phone'))

  test('takes a page by itself once it is still, and then the next one', async ({ page, browser }) => {
    const errors = trackErrors(page), photos = [await photograph(browser), await photograph(browser, { turn: -4, lean: 20, table: '#24384a', mark: '#1f5fc0' })]
    await page.addInitScript(files => {
      const c = document.createElement('canvas'), g = c.getContext('2d')!, pictures = files.map(f => { const i = new Image(); i.src = `data:image/jpeg;base64,${f}`; return i })
      c.width = 900; c.height = 1200
      const w = window as unknown as { __show: number }
      w.__show = 0
      setInterval(() => { const i = pictures[w.__show]; g.fillStyle = '#5b4636'; g.fillRect(0, 0, 900, 1200); if (i?.complete) g.drawImage(i, 0, 0, 900, 1200) }, 40)
      navigator.mediaDevices.getUserMedia = async () => c.captureStream(25)
      // Not there in every web view: then what the camera shows is taken
      delete (window as unknown as { ImageCapture?: unknown }).ImageCapture
    }, photos.map(p => p.file.toString('base64')))
    await page.goto('/', { waitUntil: 'networkidle' })
    await page.locator('.drop', { hasText: 'סריקה' }).click()
    const camera = page.getByRole('dialog', { name: 'סריקה במצלמה' }), done = camera.getByRole('button', { name: /סיום/ })
    await expect(done).toHaveAccessibleName('סיום, דף אחד', { timeout: 30_000 })
    // The same page is not taken again
    await page.waitForTimeout(2500)
    await expect(done).toHaveAccessibleName('סיום, דף אחד')
    await expect(camera.getByRole('status')).toHaveText('אפשר לעבור לדף הבא')
    await page.evaluate(() => { (window as unknown as { __show: number }).__show = 9 })
    await expect(camera.getByRole('status')).toHaveText('מכוונים את המצלמה אל הדף')
    await page.evaluate(() => { (window as unknown as { __show: number }).__show = 1 })
    await expect(done).toHaveAccessibleName('סיום, 2 דפים', { timeout: 30_000 })
    await done.click()
    await expect(camera).toHaveCount(0)
    await made(page, 2)
    expect(errors).toEqual([])
  })

  test('says what to do when it may not be used', async ({ page }) => {
    await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotAllowedError') } })
    await page.goto('/#/tools/scan', { waitUntil: 'networkidle' })
    const camera = page.getByRole('dialog', { name: 'סריקה במצלמה' })
    await expect(camera).toContainText('אין לאפליקציה גישה למצלמה')
    await expect(camera.getByRole('button', { name: 'בחירת תמונות' })).toBeVisible()
    await camera.getByRole('button', { name: 'סגירת המצלמה' }).click()
    await expect(page.getByRole('button', { name: 'צילום מסמך' })).toBeVisible()
  })
})

/** A page such as is typed in an office: a title, paragraphs, a table with lines, and words under it. */
const LETTER = `<style>#sheet div { position: absolute; inset: 130px 60px 40px; color: #222 } #sheet h2 { margin: 0 0 12px; font-size: 24px } #sheet div p { position: static; margin: 0 0 14px; overflow: visible }
  #sheet table { border-collapse: collapse; width: 100%; margin-bottom: 14px } #sheet td { border: 1px solid #333; padding: 5px 8px }</style>
  <div><h2>Minutes of the meeting</h2><p>The committee began at ten and the minutes of the last meeting were read and approved by all of those present. The next one will be held in the spring.</p>
  <table>${[['Item', 'Amount', 'Price'], ['Office chair', '12', '340'], ['Paper', '55', '27']].map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>
  <p>All prices include delivery to the office, and the order will be paid by the end of the month.</p></div>`
const boxes = (page: Page) => page.locator('[data-kind=textbox]')
const box = (page: Page, says: string) => boxes(page).filter({ hasText: says }).first()
/** How far down the page it stands, wherever the page was scrolled to */
const top = (page: Page, says: string) => box(page, says).evaluate(e => e.getBoundingClientRect().top - e.closest('.pdf-page-wrapper')!.getBoundingClientRect().top)
/** On which page it stands. Asked in one go: while a page is added, what was found may be gone a moment later */
const pageOf = (page: Page, says: string) => page.evaluate(says => {
  const own = [...document.querySelectorAll('[data-kind=textbox]')].find(e => e.textContent!.toLowerCase().includes(says.toLowerCase()))
  return +(own?.closest('[id^=page-]')?.id.slice(5) ?? -1)
}, says)
/** Adds words at the end of a box of the made document. */
async function write(page: Page, says: string, words: string) {
  await box(page, says).click()
  await expect(page.locator('textarea[data-typing]')).toBeVisible()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(words)
  await page.keyboard.press('Escape')
  await expect(page.locator('textarea[data-typing]')).toHaveCount(0)
}
async function saveAs(page: Page, kind: 'Word' | 'PDF', isMobile: boolean): Promise<Buffer> {
  await page.getByRole('button', { name: isMobile ? 'הורד' : 'שמירה', exact: true }).first().click()
  const ask = page.getByRole('dialog', { name: /שם הקובץ/ }), wait = page.waitForEvent('download', { timeout: 60_000 })
  await expect(ask.getByRole('textbox')).toHaveValue(/^סריקה \d\d\.\d\d\.\d{4}$/)
  await ask.getByText(kind, { exact: true }).click()
  await expect(ask).toContainText(kind === 'Word' ? '.docx' : '.pdf')
  await ask.getByRole('button', { name: 'הורד' }).click()
  return readFileSync((await (await wait).path())!)
}
const toEditor = async (page: Page) => {
  await page.getByRole('button', { name: 'מסמך Word לעריכה' }).click()
  await expect(page).toHaveURL(/editor/, { timeout: 90_000 })
  await expect(boxes(page).first()).toBeVisible()
}

test.describe('a photographed page as a document to write in', () => {
  test('a page that is full goes on in a new one, and nothing done to the pages takes the words away', async ({ page, browser, isMobile }) => {
    const errors = trackErrors(page)
    await scan(page, [await photograph(browser, { turn: 2, lean: 8, sheet: LETTER })])
    await toEditor(page)
    const on = (says: string) => pageOf(page, says)
    const count = await boxes(page).count(), last = await top(page, 'All prices')
    const more = page.getByRole('button', { name: 'להמשיך בדף חדש' })
    await box(page, 'The committee began').click()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(' and again.'.repeat(200))
    await expect(more).toBeVisible()
    // It is about to go when the writing ends, and stays for as long again
    await page.waitForTimeout(5000)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(2500)
    await more.click({ timeout: 2000 })
    await expect(page.locator('#page-1')).toBeVisible()
    // The table went whole, with what is under it, and starts at the top of the page
    await expect.poll(() => on('All prices')).toBe(1)
    expect([await on('Minutes'), await on('The committee began'), await on('Office chair'), await on('Paper'), await on('340')]).toEqual([0, 0, 1, 1, 1])
    expect(await top(page, 'All prices')).toBeLessThan(last)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/full-${isMobile ? 'm' : 'd'}.png` })

    // It is one step to take back, page and all
    await page.getByRole('button', { name: 'ביטול', exact: true }).click()
    await expect(page.locator('#page-1')).toHaveCount(0)
    expect(await boxes(page).count()).toBe(count)
    expect(await on('All prices')).toBe(0)

    // It is said again when more is written, and there it can be written on
    await write(page, 'All prices', ' Thank you.')
    await more.click()
    await expect.poll(() => on('All prices')).toBe(1)
    const was = await top(page, 'All prices')
    await write(page, '340', ' with a warranty for five years')
    expect(await top(page, 'All prices') - was).toBeGreaterThan(5)

    // The first page is taken out: the other is still words, and still a Word document
    await page.evaluate(() => { location.hash = '#/tools/organize' })
    await page.locator('[data-page-cell]').first().getByLabel('מחק').click()
    await page.getByRole('button', { name: 'מחק', exact: true }).last().click()
    await expect(page.locator('[data-page-cell]')).toHaveCount(1)
    await page.evaluate(() => { location.hash = '#/editor' })
    await expect(box(page, 'All prices')).toBeVisible()
    const xml = strFromU8(unzipSync(await saveAs(page, 'Word', isMobile))['word/document.xml'])
    const says = [...xml.matchAll(/<w:t[ >][^<]*/g)].map(m => m[0].replace(/^[^>]*>/, '')).join('')
    expect(says).toContain('Thank you.')
    expect(says).not.toContain('Minutes')
    expect(xml.match(/<w:tbl>/g)).toHaveLength(1)
    expect(errors).toEqual([])
  })

  test('it opens in the editor, makes room for what is written, and is saved as Word or as a PDF', async ({ page, browser, isMobile }) => {
    const errors = trackErrors(page)
    await scan(page, [await photograph(browser, { turn: 2, lean: 8, sheet: LETTER })])
    await toEditor(page)
    // Nothing is asked before there is something to look at
    await expect(page.getByRole('dialog', { name: /שם הקובץ/ })).toHaveCount(0)
    await expect(box(page, 'Office chair')).toBeVisible()
    // Its table has lines, and the red mark is a picture
    expect(await page.locator('[data-fixed]').count()).toBeGreaterThan(5)
    await expect(page.locator('[data-kind=image]')).toHaveCount(1)
    if (!isMobile) await expect(page.locator('[data-thumb-item] canvas[data-added]')).toBeVisible()

    const was = { chair: await top(page, 'Office chair'), last: await top(page, 'All prices') }
    await write(page, 'The committee began', ' Two more members joined the committee this year and were welcomed by everyone.')
    const line = await top(page, 'All prices') - was.last
    expect(line).toBeGreaterThan(5)
    expect(Math.abs(await top(page, 'Office chair') - was.chair - line)).toBeLessThan(2)
    // In the table the row grows, and what is above it stays
    await write(page, '340', ' with a warranty for five years')
    expect(Math.abs(await top(page, 'Office chair') - was.chair - line)).toBeLessThan(2)
    expect(await top(page, 'All prices') - was.last - line).toBeGreaterThan(5)
    await page.keyboard.press('Control+z')
    await expect.poll(async () => await top(page, 'All prices') - was.last - line).toBeLessThan(2)

    const word = unzipSync(await saveAs(page, 'Word', isMobile)), xml = strFromU8(word['word/document.xml'])
    const says = [...xml.matchAll(/<w:t[ >][^<]*/g)].map(m => m[0].replace(/^[^>]*>/, '')).join('')
    expect(says).toContain('Two more members joined the committee this year')
    expect(says.match(/Office chair/g)).toHaveLength(1)
    expect(xml.match(/<w:tbl>/g)).toHaveLength(1)
    expect(xml.match(/<w:tc>/g)).toHaveLength(9)
    expect(Object.keys(word).filter(f => f.startsWith('word/media/'))).toHaveLength(1)

    // As a PDF it looks the same, and its words are found
    const pdf = await saveAs(page, 'PDF', isMobile)
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await getDocument({ data: new Uint8Array(pdf) }).promise
    const found = (await (await doc.getPage(1)).getTextContent()).items.map(i => 'str' in i ? i.str : '').join(' ').replace(/\s+/g, ' ')
    expect(doc.numPages).toBe(1)
    expect(found).toContain('Two more members joined')
    expect(found.match(/Office chair/g)).toHaveLength(1)
    expect(errors).toEqual([])
  })

  test('a long table on a full page is parted between two rows, with its lines', async ({ page, browser }) => {
    const errors = trackErrors(page), rows = ['Chair', 'Desk', 'Lamp', 'Shelf', 'Cable', 'Screen', 'Phone', 'Printer', 'Folder', 'Clock', 'Carpet', 'Window']
    await scan(page, [await photograph(browser, { turn: 2, lean: 8, sheet: LETTER.replace(/<table>.*<\/table>/, `<table>${rows.map((r, i) => `<tr><td>${r}</td><td>${i + 21}</td><td>${i * 7 + 130}</td></tr>`).join('')}</table>`) })])
    await toEditor(page)
    const on = (says: string) => pageOf(page, says), count = await boxes(page).count()
    await write(page, 'The committee began', ' and again.'.repeat(130))
    await page.getByRole('button', { name: 'להמשיך בדף חדש' }).click()
    await expect.poll(() => on('Window')).toBe(1)
    expect([await on('Chair'), await on('Desk'), await on('All prices')]).toEqual([0, 0, 1])
    expect(await boxes(page).count()).toBe(count)
    // Lines all around on both of the pages, and the words between them
    for (const n of [0, 1]) {
      const { lines, words } = await page.locator(`#page-${n}`).evaluate((e, rows) => {
        const at = (el: Element) => el.getBoundingClientRect(), lines = [...e.querySelectorAll('[data-fixed]')].map(at)
        return { lines: { top: Math.min(...lines.map(r => r.top)), bottom: Math.max(...lines.map(r => r.bottom)), sides: lines.filter(r => r.height > 20).length }, words: [...e.querySelectorAll('[data-kind=textbox]')].filter(b => rows.includes(b.textContent!.trim())).map(at).map(r => [r.top, r.bottom]) }
      }, rows)
      expect(words.length).toBeGreaterThan(1)
      expect(lines.sides).toBeGreaterThanOrEqual(4)
      expect(Math.min(...words.map(w => w[0]))).toBeGreaterThan(lines.top - 2)
      expect(Math.max(...words.map(w => w[1]))).toBeLessThan(lines.bottom + 2)
    }
    expect(errors).toEqual([])
  })

  test('two of them on one day are two documents, and the work is there after a restart', async ({ page, browser }) => {
    const errors = trackErrors(page)
    await scan(page, [await photograph(browser, { turn: 2, lean: 8, sheet: LETTER })])
    await toEditor(page)
    await write(page, 'The committee began', ' Seven came.')
    await page.goto('/#/tools/scan')
    await toEditor(page)
    await expect(box(page, 'The committee began')).not.toContainText(/Seven\s*came/)
    await page.waitForTimeout(2500)
    await page.goto('/#/')
    await page.reload({ waitUntil: 'networkidle' })
    const first = page.getByRole('button', { name: /^(פתיחת )?סריקה \d\d\.\d\d\.\d{4}($| עמוד)/ })
    await expect(first).toHaveCount(1)
    await first.click()
    // The words may stand on two lines
    await expect(box(page, 'The committee began')).toContainText(/Seven\s*came/, { timeout: 20_000 })
    expect(errors).toEqual([])
  })
})
