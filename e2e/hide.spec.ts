import fs from 'fs'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { detailsIn, KINDS, rightId } from '../src/privacy/details'
import { trackErrors, upload } from './fixtures'

/*
 * Personal details: found in the text, shown, and covered to the last digit. All of the numbers are made up.
 */
const face = (['hebrew', 'latin'] as const).map(s => `@font-face{font-family:H;src:url(data:font/woff2;base64,${fs.readFileSync(`node_modules/@fontsource/heebo/files/heebo-${s}-400-normal.woff2`).toString('base64')})}`).join('')
/** A document with letters of its own, as a word processor makes it */
async function printed(browser: Browser, pages: string[][]) {
  const page = await browser.newPage({ isMobile: false })
  await page.setContent(`<style>${face} body{margin:0;font:13px/1.9 H} section{break-after:page}</style><body dir="rtl">${pages.map(p => `<section>${p.map(l => `<p>${l}</p>`).join('')}</section>`).join('')}`)
  await page.evaluate(() => document.fonts.ready)
  const file = await page.pdf({ format: 'A4', margin: { top: '60px', bottom: '60px', left: '50px', right: '50px' } })
  await page.close()
  return Buffer.from(file)
}
const ID = [...Array(10).keys()].map(k => `03456781${k}`).find(rightId)!
const LETTER = [
  ['הסכם שכירות', `בין נועה שדה, ת"ז ${ID}, טלפון 050-1234567, לבין איתי ברק`, 'לפרטים: noa@demo-firm.co.il או 03-7654321', 'סך הכול 1,234,567.89 ₪ לפי הזמנה 48213 מיום 12/03/2024'],
  ['נספח', 'רשימת הציוד בדירה: שולחן, ארבעה כיסאות ומקרר'],
]
async function textOf(bytes: Buffer): Promise<string[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs'), doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise, out: string[] = []
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map(t => 'str' in t ? t.str : '').join(' ').replace(/\s+/g, ' '))
  return out
}
const tick = (page: Page, value: string) => page.getByRole('checkbox', { name: value, exact: true })
async function open(page: Page, bytes: Buffer) {
  await page.goto('/#/tools/hide', { waitUntil: 'networkidle' })
  await upload(page, 'letter.pdf', bytes, 'application/pdf')
  await expect(page.locator('.tick').first()).toBeVisible({ timeout: 20_000 })
}

test('what is a personal detail, and what is only a number', ({ isMobile }) => {
  test.skip(!!isMobile, 'nothing here is drawn')
  const found = (s: string) => detailsIn(s).map(f => `${f.kind} ${s.slice(f.from, f.to)}`)
  const one: Array<[string, keyof typeof KINDS, string]> = [
    [`ת"ז: ${ID}`, 'id', ID], ['ת.ז. של השוכר 12345678', 'id', '12345678'], [`המספר ${ID} מופיע`, 'id', ID], ['תעודת זהות מספר 1234567-8', 'id', '1234567-8'],
    ['נייד 052 123 45 67', 'phone', '052 123 45 67'], ['+972-50-1234567', 'phone', '+972-50-1234567'], ['טל\' 1234567-050', 'phone', '1234567-050'], ['בטלפון 057- .8235177 אין', 'phone', '057- .8235177'], ['1-800-123-456', 'phone', '1-800-123-456'],
    ['dana.levi+x@demo-firm.co.il.', 'mail', 'dana.levi+x@demo-firm.co.il'], ['חשבון מס\' 1234567 בבנק 12', 'bank', '1234567'], ['12-345-678901', 'bank', '12-345-678901'], ['כרטיס 4111 1111 1111 1111', 'card', '4111 1111 1111 1111'], ['ח.פ. 512345678', 'company', '512345678'],
  ]
  for (const [text, kind, it] of one) expect(found(text), text).toEqual([`${kind} ${it}`])
  // As a scan may leave them, a letter or a digit away from what was printed
  const read: typeof one = [
    ['ת": 304252681', 'id', '304252681'], ['טלפון: _056-4174328_', 'phone', '056-4174328'], ['טלפון: 098-1151942', 'phone', '098-1151942'], ['דוא"ל: info@demo-firm,com', 'mail', 'info@demo-firm,com'], ['דוא"ל: service@d emo-firm.com כתובת', 'mail', 'service@d emo-firm.com'], ['מספר 123456789', 'maybe', '123456789'],
  ]
  for (const [text, kind, it] of read) expect(found(text), text).toEqual([`${kind} ${it}`])
  // And one that another page told the meaning of
  expect(detailsIn('עוד פעם 304252681 כאן', [], new Map([['304252681', 'id']])).map(f => f.kind)).toEqual(['id'])
  for (const text of ['פנו במייל או בטלפון של המשרד', 'מייל: יישלח בהמשך', 'ביום 12/03/2024 בשעה 10:30', 'סך 1,234,567.89 ₪', 'הזמנה 48213 מיום 1/2/2023', 'חשבונית מס 28923', 'חשבון על סך 12345 ₪', 'דגם ab123456782', 'גרסה 2.4.1234567', 'ת"ז מיום 12/3/2020', 'סעיף 03 - 12 ימים']) expect(found(text), text).toEqual([])
})

test('the details are listed, covered, and gone from the saved file', async ({ page, browser }) => {
  const errors = trackErrors(page)
  await open(page, await printed(browser, LETTER))
  await expect(page.locator('.tick')).toHaveCount(4)
  await expect(tick(page, ID)).toBeChecked()
  // What is ticked and not covered yet cannot be saved from here as if it was
  const save = page.getByRole('button', { name: 'הורד PDF' }).filter({ visible: true })
  await expect(save).toHaveCount(0)
  // One that is left as it is, and a name that is added
  await tick(page, '03-7654321').click()
  await page.getByLabel('שם או מילה נוספת לכיסוי').fill('נועה שדה')
  await page.getByRole('button', { name: 'הוספה' }).click()
  await expect(tick(page, 'נועה שדה')).toBeChecked()
  await page.getByRole('button', { name: 'כיסוי 4 מקומות' }).click()
  await expect(page.locator('.tick')).toHaveCount(1, { timeout: 15_000 })
  await expect(tick(page, '03-7654321')).not.toBeChecked()
  await expect(save).toHaveCount(1)

  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), (async () => {
    await page.getByRole('button', { name: 'הורד PDF' }).filter({ visible: true }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: /הורד|שמור|שמירה/ }).first().click()
  })()])
  const bytes = fs.readFileSync((await file.path())!), [first, second] = await textOf(bytes)
  expect(first.trim()).toBe('')
  expect(second).toContain('הציוד')
  for (const it of [ID, '050-1234567', 'noa@demo-firm.co.il']) expect(bytes.includes(it)).toBe(false)
  expect(errors).toEqual([])
})

test('covered words are not found or read any more, and the rest of their line is', async ({ page, browser, isMobile }) => {
  await open(page, await printed(browser, LETTER))
  await page.getByRole('button', { name: 'כיסוי 4 מקומות' }).click()
  await expect(page.getByText('כל מה שנמצא כוסה')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'פתח בעורך' }).filter({ visible: true }).click()
  await expect(page.locator('[data-kind="shape"]')).toHaveCount(4, { timeout: 15_000 })
  await expect(page.locator('.screen')).toHaveCount(1)
  if (isMobile) await page.getByRole('button', { name: 'עוד', exact: true }).click()
  await page.getByRole('button', { name: /חיפוש/ }).filter({ visible: true }).first().click()
  const box = page.locator('input[placeholder="חיפוש במסמך…"]')
  await box.fill('איתי ברק')
  await expect(page.locator('.hits mark')).toHaveCount(1, { timeout: 10_000 })
  await box.fill('050-1234567')
  await expect(page.getByText('לא נמצא').first()).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.hits mark')).toHaveCount(0)
})

test('the covering tool leads there, beside the document, and one undo takes all of it back', async ({ page, browser, isMobile }) => {
  test.skip(!!isMobile, 'on a phone the options are in a sheet')
  await page.goto('/#/editor', { waitUntil: 'networkidle' })
  await upload(page, 'letter.pdf', await printed(browser, LETTER), 'application/pdf')
  await expect(page.locator('.pdf-page-wrapper').first()).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'עריכה', exact: true }).first().click()
  await page.getByRole('button', { name: 'כיסוי', exact: true }).first().click()
  await page.getByRole('button', { name: 'מציאת פרטים אישיים' }).click()
  await page.getByRole('button', { name: 'כיסוי 4 מקומות' }).click({ timeout: 15_000 })
  await expect(page.locator('[data-kind="shape"]')).toHaveCount(4)
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-kind="shape"]')).toHaveCount(0)
  await expect(page.locator('.tick')).toHaveCount(4)
})
