import { test, expect, type Page } from '@playwright/test'
import { makePdf, makeTextPdf, trackErrors, upload, startEditing } from './fixtures'

const names = (page: Page) => page.locator('.tab [role=tab]').allInnerTexts()
/** What is kept in the list of documents. */
const kept = (page: Page) => page.evaluate(() => new Promise<Record<string, number>>(done => {
  const open = indexedDB.open('hebrew-pdf-editor')
  open.onsuccess = () => {
    const all = open.result.transaction('sessions').objectStore('sessions').getAll()
    all.onsuccess = () => { done(Object.fromEntries(all.result.filter(s => !s.trashed).map(s => [s.name, s.annotations.length]))); open.result.close() }
  }
}))
const drawn = (page: Page, n = 0) => expect(page.locator(`#page-${n} canvas[data-drawn]`)).toBeVisible()
async function open(page: Page, name: string, pdf: Buffer) {
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, name, pdf, 'application/pdf')
  await drawn(page)
}
/** Another file, from inside the editor. */
async function another(page: Page, isMobile: boolean, name: string, buffer: Buffer) {
  if (isMobile) {
    await page.getByRole('button', { name: 'עוד', exact: true }).click()
    await page.getByRole('button', { name: /מסמכים פתוחים|מסמך נוסף/ }).last().click()
  } else await page.getByRole('button', { name: 'פתיחת מסמך נוסף' }).click()
  await page.getByLabel('קובץ PDF נוסף').setInputFiles({ name, mimeType: 'application/pdf', buffer })
}
async function write(page: Page, isMobile: boolean, text: string) {
  await startEditing(page)
  await (isMobile ? page.locator('.bar, .ed nav').getByRole('button', { name: 'טקסט', exact: true }) : page.locator('.ed-tools').getByRole('button', { name: 'טקסט', exact: true })).click()
  const box = (await page.locator('#page-0').boundingBox())!
  await page.mouse.click(box.x + 120, box.y + 200)
  await page.keyboard.type(text)
  await page.keyboard.press('Escape')
  await expect(page.locator('#page-0').getByText(text)).toBeVisible()
}
const leave = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'חזור', exact: true }).click()
  await page.getByRole('button', { name: 'יציאה בלי לשמור' }).click()
  await expect(page).not.toHaveURL(/editor|create/)
  await expect.poll(async () => (await kept(page))[name], { timeout: 1500 }).toBe(1)
}

test.describe('several open documents', () => {
  test('each is where it was left, with what can be undone in it', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'tabs are for the PC')
    const errors = trackErrors(page)
    await open(page, 'one.pdf', await makePdf(6))
    await startEditing(page)
    const box = page.locator('.pdf-scroll-container')
    await box.evaluate(el => { el.scrollTop = 2500 })
    await page.waitForTimeout(400)
    await another(page, false, 'two.pdf', await makeTextPdf([['Second document']]))
    await expect.poll(() => names(page)).toEqual(['one.pdf', 'two.pdf'])
    await drawn(page)
    // Another document is one to read, whatever is done in the first
    await expect(page.locator('.ed-tools')).toHaveCount(0)
    await write(page, false, 'written here')

    await page.getByRole('tab', { name: 'one.pdf' }).click()
    await expect(page.getByText('written here')).toHaveCount(0)
    await expect.poll(() => box.evaluate(el => Math.round(el.scrollTop))).toBe(2500)
    // The rail shows this document's own pages
    await expect(page.locator('[data-thumb-item]')).toHaveCount(6)

    await page.keyboard.press('Control+Tab')
    await expect(page.getByText('written here')).toBeVisible()
    await expect(page.locator('[data-thumb-item] canvas').first()).not.toHaveAttribute('width', '300')
    await page.keyboard.press('Control+z')
    await expect(page.getByText('written here')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('closing one asks about it, and shows the next', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'tabs are for the PC')
    await open(page, 'one.pdf', await makePdf(1))
    await write(page, false, 'not in a file')
    await another(page, false, 'two.pdf', await makePdf(2))
    await drawn(page, 1)
    // Asked over the document the question is about
    await page.getByRole('button', { name: 'סגירת one.pdf' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('one.pdf')
    await expect(page.getByRole('tab', { name: 'one.pdf' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', { name: 'להמשיך לערוך' }).click()
    expect(await names(page)).toEqual(['one.pdf', 'two.pdf'])
    await page.getByRole('button', { name: 'סגירת הלשונית' }).click()
    await page.getByRole('button', { name: 'יציאה בלי לשמור' }).click()
    await expect.poll(() => names(page)).toEqual(['two.pdf'])
    await drawn(page, 1)
    await page.getByRole('button', { name: 'סגירת הלשונית' }).click()
    await expect(page.locator('.side')).toBeVisible()
    expect(await kept(page)).toEqual({ 'one.pdf': 1, 'two.pdf': 0 })
  })

  test('going between them on the phone', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the PC has tabs')
    await open(page, 'one.pdf', await makePdf(3))
    await expect(page.getByRole('button', { name: /^\d מסמכים פתוחים/ })).toHaveCount(0)
    await another(page, true, 'two.pdf', await makePdf(1))
    await expect(page.locator('.ed header').getByText('two.pdf')).toBeVisible()
    await page.getByRole('button', { name: '2 מסמכים פתוחים' }).click()
    await page.getByRole('dialog', { name: 'מסמכים פתוחים' }).getByText('one.pdf').click()
    await expect(page.locator('.ed header').getByText('one.pdf')).toBeVisible()
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(3)
    await drawn(page)
  })

  test('opening an open document goes to its tab', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'tabs are for the PC')
    const one = await makePdf(2)
    await open(page, 'one.pdf', one)
    await another(page, false, 'two.pdf', await makePdf(1))
    await expect.poll(() => names(page)).toEqual(['one.pdf', 'two.pdf'])
    await another(page, false, 'one.pdf', one)
    await expect(page.getByRole('tab', { name: 'one.pdf' })).toHaveAttribute('aria-selected', 'true')
    expect(await names(page)).toEqual(['one.pdf', 'two.pdf'])
    // A different file of the same name is another document
    await another(page, false, 'one.pdf', await makePdf(5))
    await expect.poll(() => names(page)).toEqual(['one.pdf', 'two.pdf', 'one (2).pdf'])
  })
})

test.describe('work that is in no file', () => {
  test('comes back with the file it was done on', async ({ page, isMobile }) => {
    const pdf = await makePdf(1)
    await open(page, 'contract.pdf', pdf)
    await write(page, !!isMobile, 'my changes')
    await leave(page, 'contract.pdf')
    await page.reload()
    await upload(page, 'contract.pdf', pdf, 'application/pdf')
    await expect(page.getByText('my changes')).toBeVisible()
    await expect(page.getByText('נפתח עם השינויים שעוד לא שמרת לקובץ')).toBeVisible()
    // The file itself is one press away, beside the work and not over it
    await page.getByRole('button', { name: 'לפתוח בלעדיהם' }).click()
    await expect(page.getByText('my changes')).toHaveCount(0)
    await expect.poll(() => kept(page)).toEqual({ 'contract.pdf': 1, 'contract (2).pdf': 0 })
  })

  test('is not replaced by another file of the same name', async ({ page, isMobile }) => {
    await open(page, 'form.pdf', await makePdf(1))
    await write(page, !!isMobile, 'my changes')
    await leave(page, 'form.pdf')
    await page.reload()
    await upload(page, 'form.pdf', await makePdf(2), 'application/pdf')
    await drawn(page, 1)
    await expect(page.getByText('my changes')).toHaveCount(0)
    await expect.poll(() => kept(page)).toEqual({ 'form.pdf': 1, 'form (2).pdf': 0 })
  })

  test('a new document starts empty, beside the one before it', async ({ page, isMobile }) => {
    const make = async () => {
      await (isMobile ? page.getByRole('button', { name: 'מסמך חדש' }).filter({ visible: true }).first() : page.locator('.top').getByRole('button', { name: 'מסמך חדש' })).click()
      await page.getByRole('button', { name: 'צור מסמך' }).click()
      await drawn(page)
    }
    await page.goto(isMobile ? '/#/files' : '/#/', { waitUntil: 'networkidle' })
    await make()
    await write(page, !!isMobile, 'the first one')
    await leave(page, 'מסמך חדש.pdf')
    if (isMobile) await page.goto('/#/files')
    await make()
    await expect(page.getByText('the first one')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /הוסף עמוד|עמוד נוסף|דף נוסף/ }).first()).toBeVisible()
    await expect.poll(() => kept(page)).toEqual({ 'מסמך חדש.pdf': 1, 'מסמך חדש (2).pdf': 0 })
  })
})

test.describe('one search for everything', () => {
  const field = (page: Page) => page.getByRole('combobox', { name: 'חיפוש בכל מקום' })
  const found = (page: Page) => page.getByRole('dialog', { name: 'חיפוש בכל מקום' }).getByRole('option')

  test('finds a document, a tool by another name, and a word in the document', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'by the keyboard')
    await open(page, 'lease.pdf', await makeTextPdf([['The needle is here']]))
    await page.waitForTimeout(1800)
    await page.keyboard.press('Control+k')
    await field(page).fill('needle')
    await expect(found(page)).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(page.locator('#page-0 .found [data-chosen]')).toBeVisible()
    await expect(page.getByLabel('חיפוש במסמך', { exact: true })).toBeFocused()

    // A tool comes to the document that is open
    await page.keyboard.press('Control+k')
    await field(page).fill('לכווץ')
    await expect(found(page)).toHaveText([/דחיסה/, /חיפוש ״לכווץ״ בטקסט/])
    await page.keyboard.press('Enter')
    await expect(page.locator('.pdf-page-wrapper')).toBeVisible()
    await expect(page.getByText('דחיסה').first()).toBeVisible()
    expect(page.url()).toContain('/editor')

    await page.goto('/#/settings')
    await page.keyboard.press('Control+k')
    await field(page).fill('lea')
    await expect(found(page).first()).toContainText('lease.pdf')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/editor/)
    await drawn(page)
  })

  test('leads from the printing page to another document, and the first stays open', async ({ page, isMobile }) => {
    test.skip(!!isMobile, 'by the keyboard')
    const errors = trackErrors(page)
    await open(page, 'lease.pdf', await makePdf(1))
    await another(page, false, 'other.pdf', await makePdf(3))
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(3)
    await drawn(page)
    await page.getByRole('button', { name: 'הדפסה', exact: true }).click()
    await expect(page.locator('.paper img').first()).toBeVisible()
    await page.waitForTimeout(600)
    await page.keyboard.press('Control+k')
    await field(page).fill('lease')
    await expect(found(page).first()).toContainText('lease.pdf')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/editor/)
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(1)
    await drawn(page)
    expect(await names(page)).toEqual(['lease.pdf', 'other.pdf'])
    expect(errors).toEqual([])
  })

  test('is at hand on the phone too', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the PC has the keyboard')
    await page.goto('/#/', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'חיפוש', exact: true }).click()
    await field(page).fill('סיסמה')
    await found(page).filter({ hasText: 'הסרת הגנה' }).click()
    await expect(page).toHaveURL(/tools\/unlock/)
  })
})

test.describe('what is open, and what is put away', () => {
  test('a file that cannot be opened leaves the one on the screen', async ({ page, isMobile }) => {
    await open(page, 'good.pdf', await makePdf(2))
    await another(page, !!isMobile, 'broken.pdf', Buffer.from('not a pdf at all'))
    await expect(page.locator('.toast')).toContainText('אינו PDF תקין')
    await expect(page).toHaveURL(/editor/)
    await drawn(page)
    await expect(page.locator('.pdf-page-wrapper')).toHaveCount(2)
  })

  test('on the phone, a document opened from the home page stands alone', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the PC shows its tabs')
    await open(page, 'one.pdf', await makePdf(1))
    await page.waitForTimeout(1800)
    await page.getByRole('button', { name: 'חזור', exact: true }).click()
    await expect(page).not.toHaveURL(/editor/)
    await upload(page, 'two.pdf', await makePdf(1), 'application/pdf')
    await expect(page.locator('.ed header').getByText('two.pdf')).toBeVisible()
    await drawn(page)
    await expect(page.getByRole('button', { name: /^\d מסמכים פתוחים/ })).toHaveCount(0)
    await expect.poll(() => kept(page)).toEqual({ 'one.pdf': 0, 'two.pdf': 0 })
  })
})
