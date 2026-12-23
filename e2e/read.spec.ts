import { test, expect, type Browser, type Page } from '@playwright/test'
import { makeTextPdf, startEditing, trackErrors, upload } from './fixtures'

/** Reading: marking words and taking them along, in the order they are read. */

async function hebrewPdf(browser: Browser, body: string): Promise<Buffer> {
  const page = await browser.newPage()
  await page.setContent(`<html dir="rtl"><body style="margin:0;font:16px/2 Arial, 'DejaVu Sans', sans-serif">${body}</body></html>`)
  const bytes = await page.pdf({ width: '595px', height: '842px', margin: { top: '40px', left: '40px', right: '40px', bottom: '40px' } })
  await page.close()
  return bytes
}
async function open(page: Page, bytes: Buffer) {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'read.pdf', bytes, 'application/pdf')
  await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
}
const marked = (page: Page) => page.locator('.selected-text i')
/** Where a point of the page, from 0 to 1, is on the window. */
async function onPage(page: Page, n = 0) {
  const box = (await page.locator(`#page-${n}`).boundingBox())!
  return (x: number, y: number) => [box.x + x * box.width, box.y + y * box.height] as const
}
async function copied(page: Page) {
  // Not every machine that runs these has a clipboard to read
  return page.evaluate(() => {
    const data = new DataTransfer()
    document.body.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
    return data.getData('text/plain')
  })
}
async function drag(page: Page, from: readonly [number, number], to: readonly [number, number]) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 10 })
  await page.mouse.up()
}
const LINES = '<div>שלום לכולם וברוכים הבאים</div><div>החוזה נחתם ב־12/2026 עם Adobe Acrobat בתל אביב</div><div>סוף דבר</div>'

test.describe('with the mouse', () => {
  test.beforeEach(({ isMobile }) => test.skip(!!isMobile, 'there is no mouse on a phone'))

  test('Hebrew, English and numbers of one line are copied in the order they are read', async ({ page, browser }) => {
    const errors = trackErrors(page)
    await open(page, await hebrewPdf(browser, LINES))
    await page.keyboard.press('Control+a')
    expect(await copied(page)).toBe('שלום לכולם וברוכים הבאים\nהחוזה נחתם ב־12/2026 עם Adobe Acrobat בתל אביב\nסוף דבר')
    await page.keyboard.press('Escape')
    await expect(marked(page)).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('dragging marks from letter to letter, twice takes a word and three times the line', async ({ page }) => {
    await open(page, await makeTextPdf([['First line of words', 'Second line here']]))
    const at = await onPage(page), y1 = 1 - 764 / 842, y2 = 1 - 736 / 842
    await drag(page, at(0.05, y1), at(0.9, y2))
    expect(await copied(page)).toBe('')   // It began on empty paper
    await drag(page, at(0.102, y1), at(0.9, y2))
    expect(await copied(page)).toBe('First line of words\nSecond line here')
    await expect(page.getByRole('toolbar', { name: 'פעולות על הטקסט' })).toBeVisible()
    await page.mouse.click(...at(0.5, 0.6))
    await expect(marked(page)).toHaveCount(0)
    await page.mouse.dblclick(...at(0.115, y1))
    expect(await copied(page)).toBe('First')
    await page.waitForTimeout(500)
    await page.mouse.click(...at(0.115, y1), { clickCount: 3 })
    expect(await copied(page)).toBe('First line of words')
  })

  test('from one page on to the next', async ({ page }) => {
    await open(page, await makeTextPdf([['Page one'], ['Page two']]))
    const one = await onPage(page), y = 1 - 764 / 842
    await page.mouse.move(...one(0.102, y))
    await page.mouse.down()
    // Down to the edge, where the pages roll on by themselves
    const view = page.viewportSize()!
    await page.mouse.move(700, view.height - 12, { steps: 6 })
    await expect.poll(async () => (await page.locator('#page-1').boundingBox())!.y, { timeout: 15_000 }).toBeLessThan(view.height - 260)
    const at = await onPage(page, 1)
    await page.mouse.move(...at(0.6, y), { steps: 4 })
    await page.mouse.up()
    expect(await copied(page)).toBe('Page one\nPage two')
  })

  test('marked words can be highlighted from where they are', async ({ page }) => {
    await open(page, await makeTextPdf([['Mark these words']]))
    await page.mouse.dblclick(...(await onPage(page))(0.12, 1 - 764 / 842))
    await page.getByRole('button', { name: 'הדגשת הטקסט' }).click()
    await expect(page.locator('[data-marks] [data-object], [data-marks] *').first()).toBeAttached()
    await expect(marked(page)).toHaveCount(0)
  })

  test('the cells of a table are copied apart, row by row', async ({ page, browser }) => {
    await open(page, await hebrewPdf(browser, '<table style="width:100%"><tr><td>שם<td>עיר<td>סכום</tr><tr><td>דנה<td>חיפה<td>250</tr></table>'))
    await page.keyboard.press('Control+a')
    expect(await copied(page)).toBe('שם\tעיר\tסכום\nדנה\tחיפה\t250')
  })
})

test('a finger that rests takes the word, and its ends can be pulled', async ({ page, browser, isMobile, context }) => {
  test.skip(!isMobile, 'for fingers')
  const errors = trackErrors(page)
  await open(page, await hebrewPdf(browser, LINES))
  const cdp = await context.newCDPSession(page), at = await onPage(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...p: Array<readonly [number, number]>) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y]) => ({ x, y })) })
  const right = 1 - 45 / 595, first = 57 / 842
  await touch('touchStart', at(right, first))
  await expect(marked(page)).toHaveCount(1)
  await touch('touchEnd')
  expect(await copied(page)).toBe('שלום')

  const pin = (await page.locator('[data-grip=to]').boundingBox())!, from = [pin.x + pin.width / 2, pin.y + 10] as const
  // At the pace of a hand: the browser ignores the tap that follows a finger faster than any
  await touch('touchStart', from)
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [from[0] - i * 30, from[1]]); await page.waitForTimeout(16) }
  await touch('touchEnd')
  await expect.poll(() => copied(page)).toBe('שלום לכולם וברוכים הבאים')
  await page.getByRole('button', { name: 'ביטול הסימון' }).tap()
  await expect(marked(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test.describe('searching', () => {
  async function openSearch(page: Page, isMobile: boolean) {
    if (!isMobile) return page.keyboard.press('Control+f')
    await page.getByRole('button', { name: 'עוד', exact: true }).click()
    await page.getByRole('dialog', { name: 'עוד' }).getByRole('button', { name: 'חיפוש' }).click()
  }
  const field = (page: Page) => page.getByLabel('חיפוש במסמך', { exact: true })
  const status = (page: Page) => page.getByRole('search').getByRole('status')
  const found = (page: Page) => page.locator('.found i')

  test('finds words across lines and without points, and marks only them', async ({ page, browser, isMobile }) => {
    const errors = trackErrors(page)
    await open(page, await hebrewPdf(browser, '<div>שָׁלוֹם לכולם וברוכים</div><div>הבאים אל צה״ל ואל בית־הספר</div><div>שלום ולהתראות</div>'))
    await openSearch(page, isMobile)
    await field(page).fill('שלום')
    await expect(status(page)).toHaveText('1 מתוך 2')
    await expect(found(page)).toHaveCount(2)
    const word = (await found(page).nth(1).boundingBox())!, sheet = (await page.locator('#page-0').boundingBox())!
    expect(word.width).toBeLessThan(sheet.width * 0.12)
    await field(page).fill('וברוכים הבאים')
    await expect(status(page)).toHaveText('1 מתוך 1')
    await expect(found(page)).toHaveCount(2)   // One piece on each line
    await field(page).fill('צה"ל')
    await expect(status(page)).toHaveText('1 מתוך 1')
    await field(page).fill('בית-הספר')
    await expect(status(page)).toHaveText('1 מתוך 1')
    await field(page).fill('אין כזה')
    await expect(status(page)).toHaveText('לא נמצא')
    expect(errors).toEqual([])
  })

  test('the list goes to each place, page by page', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['A cat and a dog'], ['Nothing here'], ['The cat again', 'catalogue']]))
    await openSearch(page, isMobile)
    await field(page).fill('cat')
    await expect(status(page)).toHaveText('1 מתוך 3')
    const hits = page.locator('.hits')
    await expect(hits.getByRole('heading')).toHaveText(['דף 1', 'דף 3'])
    await hits.getByRole('button', { name: 'The cat again' }).click()
    await expect(status(page)).toHaveText('2 מתוך 3')
    await expect(page.locator('#page-2 .found [data-chosen]')).toBeInViewport()
    if (isMobile) return expect(hits).toBeHidden()   // Out of the way of what was found
    await field(page).press('Enter')
    await expect(status(page)).toHaveText('3 מתוך 3')
    await page.getByRole('switch', { name: 'מילים שלמות בלבד' }).click()
    await expect(hits.getByRole('button')).toHaveCount(2)
    await page.getByRole('button', { name: 'סגירת החיפוש' }).click()
    await expect(found(page)).toHaveCount(0)
    await expect(page.locator('.left')).toHaveCSS('width', '0px')
  })

  test('what was written here is found too, and the marked words can be looked for', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'with the mouse')
    await open(page, await makeTextPdf([['Invoice for Dana', 'Dana signed']]))
    await startEditing(page)
    await page.waitForTimeout(700) // the page has come to rest
    await page.keyboard.press('t')
    const at = await onPage(page)
    await page.mouse.click(...at(0.4, 0.5))
    await page.keyboard.type('Dana was here')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.mouse.dblclick(...at(0.13, 1 - 736 / 842))
    await page.keyboard.press('Control+f')
    await expect(field(page)).toHaveValue('Dana')
    await expect(status(page)).toHaveText(/מתוך 3/)
  })
})

test.describe('a document on a PC opens to be read', () => {
  test.beforeEach(({ isMobile }) => test.skip(!!isMobile, 'on a phone the page fills the screen anyway'))
  const tools = (page: Page) => page.getByRole('toolbar', { name: 'כלים' })
  const edit = (page: Page) => page.getByRole('button', { name: 'עריכה', exact: true })

  test('and the tools come and go at the press of a button', async ({ page }) => {
    const errors = trackErrors(page)
    await open(page, await makeTextPdf([['One'], ['Two'], ['Three']]))
    await expect(edit(page)).toHaveAttribute('aria-pressed', 'false')
    await expect(tools(page)).toHaveCount(0)
    await expect(page.locator('[data-thumb-item]')).toHaveCount(0)
    // Nothing is kept free beside the page, which stands in the middle
    const middle = async (what: string) => { const b = (await page.locator(what).boundingBox())!; return b.x + b.width / 2 }
    expect(Math.abs(await middle('#page-0') - await middle('.pdf-scroll-container'))).toBeLessThan(10)
    await page.getByRole('button', { name: 'הבא', exact: true }).click()
    await expect(page.getByLabel('עמוד', { exact: true })).toHaveValue('2')

    await edit(page).click()
    await expect(tools(page)).toBeVisible()
    await expect(page.locator('[data-thumb-item]')).toHaveCount(3)
    await tools(page).getByRole('button', { name: 'ציור', exact: true }).click()
    // Done with it: the tool is put down too
    await edit(page).click()
    await expect(tools(page)).toHaveCount(0)
    await expect(page.locator('[data-thumb-item]')).toHaveCount(0)
    const at = await onPage(page, 1)
    await drag(page, at(0.3, 0.4), at(0.6, 0.6))
    await expect(page.locator('[data-object]')).toHaveCount(0)
    // The key of a tool brings them all
    await page.keyboard.press('h')
    await expect(tools(page).getByRole('button', { name: 'הדגשה', exact: true })).toHaveAttribute('aria-pressed', 'true')
    expect(errors).toEqual([])
  })

  test('its pages stand beside it for whoever asked for them, the next time too', async ({ page }) => {
    await open(page, await makeTextPdf([['One'], ['Two']]))
    await page.getByRole('button', { name: 'דפים ותוכן' }).click()
    await expect(page.locator('[data-thumb-item]')).toHaveCount(2)
    await page.keyboard.press('Control+f')
    await expect(page.locator('[data-thumb-item]')).toHaveCount(0)
    await page.getByRole('button', { name: 'דפים ותוכן' }).click()
    await expect(page.locator('[data-thumb-item]')).toHaveCount(2)
    await page.reload()
    await open(page, await makeTextPdf([['Another'], ['Two'], ['Three']]))
    await expect(tools(page)).toHaveCount(0)
    await expect(page.locator('[data-thumb-item]')).toHaveCount(3)
  })

  for (const width of [1000, 1300]) test(`a page seen in its whole width stays so when the tools come, in a window of ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await open(page, await makeTextPdf([['One']]))
    await page.getByLabel('גודל התצוגה').selectOption('fit-width')
    await edit(page).click()
    const box = page.locator('.pdf-scroll-container')
    await page.waitForTimeout(700)
    await expect.poll(() => box.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    const [page0, view] = [(await page.locator('#page-0').boundingBox())!, (await box.boundingBox())!]
    expect(page0.x).toBeGreaterThanOrEqual(view.x)
    expect(page0.x + page0.width).toBeLessThanOrEqual(view.x + view.width)
  })
})

test.describe('contents, bookmarks and links', () => {
  const P = `<p>${'מילים של פסקה רגילה שממלאות את הדף. '.repeat(30)}</p>`
  const book = async (browser: Browser, outline: boolean) => {
    const page = await browser.newPage()
    await page.setContent(`<html lang="he" dir="rtl"><body style="font:15px/1.8 Arial, 'DejaVu Sans', sans-serif"><h1>המדריך</h1><p><a href="#two">לפרק השני</a> <a href="https://example.com/x">אתר</a></p>${P}
      <div style="break-before:page"><h2>פרק ראשון</h2>${P}</div><div style="break-before:page"><h2 id="two">פרק שני</h2>${P}<h3>תת פרק</h3><p>סוף.</p></div></body></html>`)
    const bytes = await page.pdf({ width: '595px', height: '842px', outline, tagged: outline, margin: { top: '40px', left: '40px', right: '40px', bottom: '40px' } })
    await page.close()
    return bytes
  }
  async function contents(page: Page, isMobile: boolean) {
    if (!isMobile) { if (!await page.locator('.left .seg').count()) await page.getByRole('button', { name: 'דפים ותוכן' }).click(); return page.getByRole('button', { name: 'תוכן', exact: true }).click() }
    await page.getByRole('button', { name: 'עוד', exact: true }).click()
    await page.getByRole('dialog', { name: 'עוד' }).getByRole('button', { name: 'תוכן וסימניות' }).click()
  }
  const pageShown = (page: Page) => page.locator('.contents .add')

  for (const own of [true, false]) test(own ? 'the contents of the file lead to their places' : 'a file without contents gets them from its headings', async ({ page, browser, isMobile }) => {
    const errors = trackErrors(page)
    await open(page, await book(browser, own))
    await contents(page, isMobile)
    const list = page.getByRole('region', { name: 'תוכן העניינים' })
    await expect(list.getByRole('heading')).toHaveText(own ? 'תוכן העניינים' : 'הכותרות במסמך')
    await expect(list.locator('.go-to')).toHaveText(['המדריך1', 'פרק ראשון2', 'פרק שני3', 'תת פרק3'])
    await list.getByRole('button', { name: /תת פרק/ }).click()
    await expect(page.locator('#page-2')).toBeInViewport()
    if (isMobile) await contents(page, isMobile)
    await expect(pageShown(page)).toContainText('דף 3')
    await expect(list.locator('[aria-current]')).toHaveText('תת פרק3')
    expect(errors).toEqual([])
  })

  test('a page is marked, named and gone back to, also after the document was closed', async ({ page, browser, isMobile }) => {
    const bytes = await book(browser, true)
    await open(page, bytes)
    await contents(page, isMobile)
    await page.getByRole('button', { name: 'סימנייה בדף 1', exact: true }).click()
    const mine = page.getByRole('region', { name: 'הסימניות שלי' })
    await expect(mine.locator('.go-to')).toHaveText(['המדריך1'])
    await expect(page.locator('#page-0 .page-ribbon')).toBeAttached()
    if (!isMobile) await mine.getByRole('button', { name: /^המדריך/ }).hover()
    await mine.getByRole('button', { name: 'שינוי השם: המדריך' }).click()
    await page.getByLabel('שם הסימנייה').fill('להתחלה')
    await page.keyboard.press('Enter')
    await page.reload()
    await open(page, bytes)
    await contents(page, isMobile)
    await expect(mine.locator('.go-to')).toHaveText(['להתחלה1'])
    if (!isMobile) await mine.getByRole('button', { name: /^להתחלה/ }).hover()
    await mine.getByRole('button', { name: 'הסרת הסימנייה: להתחלה' }).click()
    await expect(mine).toHaveCount(0)
    await page.locator('.toast').getByRole('button', { name: 'ביטול' }).click()
    await expect(mine.locator('.go-to')).toHaveText(['להתחלה1'])
  })

  test('links work, and there is a way back', async ({ page, browser, isMobile }) => {
    await open(page, await book(browser, false))
    const press = (l: ReturnType<Page['locator']>) => isMobile ? l.tap() : l.click()
    await press(page.locator('.doc-link').first())
    await expect(page.locator('#page-2')).toBeInViewport()
    await press(page.getByRole('button', { name: 'חזרה לדף 1' }))
    await expect(page.locator('#page-0 .doc-link').first()).toBeInViewport()
    await expect(page.locator('.doc-link').nth(1)).toHaveAttribute('href', 'https://example.com/x')
  })
})

test.describe('how the document is shown', () => {
  async function display(page: Page, isMobile: boolean) {
    if (isMobile) await page.getByRole('button', { name: 'עוד', exact: true }).click()
    await page.getByRole('button', { name: 'תצוגה' }).click()
  }
  const paperAt = (page: Page) => page.locator('.pdf-scroll-container').getAttribute('data-paper')
  const shown = (page: Page) => page.locator('.pdf-page-wrapper').evaluateAll(all => all.flatMap(el => el.getBoundingClientRect().width ? [+el.id.slice(5) + 1] : []))

  test('one page at a time is turned by hand, and the choice is remembered', async ({ page, isMobile, context }) => {
    const errors = trackErrors(page), bytes = await makeTextPdf([['One'], ['Two'], ['Three']])
    await open(page, bytes)
    await display(page, isMobile)
    await page.getByRole('button', { name: 'לילה' }).click()
    await page.getByRole('button', { name: 'דף אחר דף' }).click()
    await page.keyboard.press('Escape')
    await expect.poll(() => shown(page)).toEqual([1])
    if (isMobile) {
      const cdp = await context.newCDPSession(page)
      const swipe = async (from: number, to: number) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y: 420 }] })
        for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + (to - from) * i / 6, y: 420 }] }); await page.waitForTimeout(16) }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await page.waitForTimeout(600)
      // English is turned to the left
      await swipe(320, 90)
      await expect.poll(() => shown(page)).toEqual([2])
      await swipe(90, 320)
      await expect.poll(() => shown(page)).toEqual([1])
    } else {
      await page.mouse.move(700, 600)
      await page.mouse.wheel(0, 120)
      await expect.poll(() => shown(page)).toEqual([2])
      await page.waitForTimeout(500)
      await page.keyboard.press('PageDown')
      await expect.poll(() => shown(page)).toEqual([3])
      await page.keyboard.press('Home')
      await expect.poll(() => shown(page)).toEqual([1])
    }
    await page.reload()
    await open(page, bytes)
    expect(await paperAt(page)).toBe('night')
    await expect.poll(async () => (await shown(page)).length).toBe(1)
    expect(errors).toEqual([])
  })

  test('a search and the contents reach pages that are not on the screen', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'the same code')
    await open(page, await makeTextPdf([['One'], ['Two'], ['Needle']]))
    await display(page, false)
    await page.getByRole('button', { name: 'דף אחר דף' }).click()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+f')
    await page.getByLabel('חיפוש במסמך', { exact: true }).fill('needle')
    await expect.poll(() => shown(page)).toEqual([3])
    await expect(page.locator('#page-2 .found [data-chosen]')).toBeInViewport()
  })

  test('the cover stands alone when asked', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['1'], ['2'], ['3'], ['4']]))
    await display(page, isMobile)
    await page.getByRole('button', { name: 'שני דפים' }).click()
    await page.getByRole('switch', { name: 'הדף הראשון לבד, כמו כריכה' }).click()
    const y = (n: number) => page.locator(`#page-${n}`).evaluate(el => Math.round(el.getBoundingClientRect().top))
    await expect.poll(async () => await y(1) === await y(2) && await y(0) < await y(1) && await y(3) > await y(2)).toBe(true)
  })

  test('the words alone: lines become paragraphs, and closing returns to the page that was read', async ({ page, browser, isMobile }) => {
    const errors = trackErrors(page), long = 'מילים של פסקה ארוכה שנשברת לכמה שורות בדף ונקראת כאן ברצף אחד. '.repeat(4).trim()
    await open(page, await hebrewPdf(browser, `<h1>כותרת</h1><p>${long}</p><p>פסקה קצרה.</p><div style="break-before:page"><h2>המשך</h2><p>${long}</p></div>`))
    await display(page, isMobile)
    await page.getByRole('button', { name: /רק הטקסט/ }).click()
    const view = page.getByRole('dialog', { name: 'רק הטקסט' }), first = view.getByRole('region', { name: 'דף 1' })
    await expect(first.getByRole('heading')).toHaveText('כותרת')
    await expect(first.locator('p')).toHaveText([long, 'פסקה קצרה.'])
    const size = () => first.locator('p').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize)), was = await size()
    await view.getByRole('button', { name: 'עוד אחד' }).click()
    expect(await size()).toBe(was + 1)
    // Nothing is wider than the screen
    expect(await view.locator('.scr').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    await view.getByRole('region', { name: 'דף 2' }).evaluate(el => el.scrollIntoView({ block: 'start' }))
    await page.waitForTimeout(200)
    await view.getByRole('button', { name: 'חזרה לדף' }).click()
    await expect(view).toHaveCount(0)
    await expect(page.locator('#page-1')).toBeInViewport({ ratio: 0.7 })
    expect(errors).toEqual([])
  })

  test('as large as the words allow', async ({ page, isMobile }) => {
    await open(page, await makeTextPdf([['A line that is long enough to be measured here, with room at its sides', 'and another']]))
    await display(page, isMobile)
    const width = () => page.locator('#page-0').evaluate(el => el.getBoundingClientRect().width), was = await width()
    await page.getByRole('button', { name: /הגדלה לרוחב הטקסט/ }).click()
    await expect.poll(width).toBeGreaterThan(was * 1.1)
  })
})
