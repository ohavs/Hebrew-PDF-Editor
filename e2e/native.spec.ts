import { randomBytes } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { makePdf, upload } from './fixtures'

const open = async (page: Page, pages: number) => {
  await upload(page, 'doc.pdf', await makePdf(pages), 'application/pdf')
  await expect(page.locator('canvas').first()).toBeVisible()
}

declare global {
  interface Window { __tell: (event: string) => void; __update?: { version: string; notes: string }; __nativeCalls: string[]; __printed: unknown; __printers?: unknown[]; __isDefault?: boolean; __catchesBack?: boolean; __opened?: { id: string; name: string } | null; __device?: unknown[] | null; __allowed?: unknown[] }
}

// Runs only with NATIVE=1: what the installed app adds to the website
test.describe('inside the app', () => {
  test('starts without a network, a blocked resource or a missing command', async ({ page }) => {
    const problems: string[] = []
    page.on('console', m => { if (m.type() === 'error') problems.push(m.text()) })
    page.on('pageerror', e => problems.push(String(e)))
    page.on('request', r => { if (!/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(r.url())) problems.push(r.url()) })
    await page.goto('/')
    await expect(page.getByText('פועל מקומית במכשיר').first()).toBeVisible()
    await open(page, 2)
    expect(problems).toEqual([])
  })

  test('carries its own fonts, Hebrew included', async ({ page }) => {
    await page.goto('/')
    const loaded = await page.evaluate(async () => {
      const faces = ['Heebo', 'Frank Ruhl Libre', 'Assistant', 'Noto Sans Hebrew']
        .map(f => document.fonts.load(`400 16px '${f}'`, 'שלום'))
      return (await Promise.all(faces)).map(f => f.length)
    })
    expect(loaded.every(n => n > 0)).toBe(true)
  })

  test('offers an update and installs it on request', async ({ page }) => {
    await page.addInitScript(() => { window.__update = { version: '9.9.9', notes: 'מה חדש' } })
    await page.goto('/')
    await page.getByRole('button', { name: 'עדכון לגרסה 9.9.9' }).click()
    await expect(page.getByText('מה חדש')).toBeVisible()
    await page.getByRole('button', { name: 'עדכן עכשיו' }).click()
    await expect.poll(() => page.evaluate(() => window.__nativeCalls)).toContain('install_update')
  })

  test('says so when there is nothing newer', async ({ page }) => {
    await page.goto('/#/settings')
    await page.getByRole('button', { name: 'בדוק עדכונים' }).filter({ visible: true }).last().click()
    await expect(page.getByText('מותקנת הגרסה האחרונה')).toBeVisible()
  })

  test('tells whether PDF files open here, and helps to make them', async ({ page }) => {
    await page.goto('/#/settings')
    await page.getByRole('button', { name: 'הגדרה', exact: true }).click()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('זו אפליקציית ברירת המחדל')).toBeVisible()
  })

  test.describe('started by opening a file', () => {
    const start = async (page: Page, answer: 'file' | 'nothing') => {
      const body = await makePdf(2)
      let ready = () => {}
      const held = new Promise<void>(r => { ready = r })
      await page.route('**/__opened/**', async route => { await held; await route.fulfill(answer === 'file' ? { contentType: 'application/pdf', body } : { status: 404 }) })
      await page.addInitScript(() => { window.__opened = { id: 'f1', name: 'מכתב.pdf' } })
      await page.goto('/')
      return ready
    }
    test('it is in the file from the first moment, and home is behind it', async ({ page, isMobile }) => {
      const ready = await start(page, 'file')
      await expect(page).toHaveURL(/#\/editor$/)
      await expect(page.getByRole('progressbar').or(page.getByText(/טוען|פותח/)).first()).toBeVisible()
      await expect(page.getByText(/המסמכים שלי|מה פותחים היום/)).toHaveCount(0)
      ready()
      await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
      await expect(page.getByText('מכתב.pdf').first()).toBeVisible()
      // To read, with everything to edit at hand
      await expect(page.getByRole('button', { name: 'טקסט', exact: true }).first()).toBeEnabled()
      if (isMobile) await page.getByRole('button', { name: 'עוד', exact: true }).click()
      await page.getByRole('button', { name: isMobile ? 'דף הבית' : 'דף ראשי' }).click()
      await expect(page.getByText(/המסמכים שלי|מה פותחים היום/).first()).toBeVisible()
    })
    test('files opened while the app is up join it, one tab each', async ({ page, isMobile }) => {
      test.skip(!!isMobile, 'Windows starts the app again for each file')
      ;(await start(page, 'file'))()
      await expect(page.getByRole('tab', { name: 'מכתב.pdf' })).toBeVisible()
      await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
      // Two were chosen together in the folder
      await page.evaluate(() => {
        const waiting = [{ id: 'f2', name: 'שני.pdf' }, { id: 'f3', name: 'שלישי.pdf' }]
        Object.defineProperty(window, '__opened', { get: () => waiting[0] ?? null, set: () => { waiting.shift() } })
        window.__tell('file-waiting')
        window.__tell('file-waiting')
      })
      // The files are all the same one, so only the names tell them apart
      await expect.poll(() => page.locator('.tab [role=tab]').allInnerTexts()).toEqual(['מכתב.pdf', 'שני.pdf', 'שלישי.pdf'])
      await expect(page.getByRole('tab', { name: 'שלישי.pdf' })).toHaveAttribute('aria-selected', 'true')
      await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
    })
    test('a file that cannot be read says so, at home', async ({ page }) => {
      (await start(page, 'nothing'))()
      await expect(page.locator('.toast')).toBeVisible()
      await expect(page.getByText(/המסמכים שלי|מה פותחים היום/).first()).toBeVisible()
    })
  })

  test.describe('the files of the device', () => {
    const places = ['Download', 'Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Documents', 'Documents/בית', '']
    const files = Array.from({ length: 130 }, (_, i) => ({
      id: `d${i}`, name: i === 3 ? 'חוזה שכירות.pdf' : `file ${i}.pdf`, folder: places[i % 4], size: 1000, modified: Date.now() - i * 3600_000, away: i === 1,
    }))
    /** `read` has every address that was asked for. */
    const setUp = async (page: Page, given: { allowed: boolean }, body?: Buffer) => {
      const pdf = body ?? await makePdf(2), read: string[] = []
      const list = files.map(f => ({ ...f, size: pdf.length }))
      await page.route('**/__opened/**', route => {
        const [, id, from, to] = /__opened\/(d\d+)(?:\/(\d+)\/(\d+))?$/.exec(route.request().url())!
        read.push([id, from, to].filter(Boolean).join('/'))
        if (id === 'd5') return route.fulfill({ status: 404 })
        return route.fulfill({ contentType: 'application/pdf', body: from ? pdf.subarray(+from, +to) : pdf })
      })
      await page.addInitScript(([list, allowed]) => { window.__allowed = list; window.__device = allowed ? list : null }, [list, given.allowed] as const)
      await page.goto('/#/device')
      return read
    }
    const rows = (page: Page) => page.locator('.view').last().locator('[data-doc]')
    const open = (page: Page, name: string) => rows(page).filter({ hasText: name }).locator('.open, button.row').first().click()

    test('are listed newest first, by place, and one opens in the editor', async ({ page, isMobile }) => {
      await setUp(page, { allowed: true })
      await expect(page.getByText('130 קבצים')).toBeVisible()
      await expect(rows(page).first()).toContainText('file 0.pdf')
      // Drawn as they come into view, so most of them not yet
      await expect(rows(page).first().locator('img')).toBeVisible()
      expect(await rows(page).count()).toBeLessThan(130)

      await page.getByRole('button', { name: /^WhatsApp\s*33$/ }).click()
      await expect(page.getByText('33 קבצים')).toBeVisible()
      await page.getByRole('button', { name: 'הכול', exact: true }).click()
      await page.getByLabel(isMobile ? 'חיפוש בקבצים' : 'חיפוש במסמכים ובכלים').fill('חוזה')
      await expect(page.getByText('קובץ אחד')).toBeVisible()
      await open(page, 'חוזה שכירות.pdf')
      await expect(page).toHaveURL(/#\/editor$/)
      await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
      await page.goBack()
      // Back to where it was, with what was searched
      await expect(page).toHaveURL(/#\/device$/)
      await expect(page.getByText('קובץ אחד')).toBeVisible()
    })

    test('the list goes on as it is scrolled, and is at the same place on the way back', async ({ page }) => {
      await setUp(page, { allowed: true })
      await expect(rows(page).first()).toBeVisible()
      const box = page.locator('.view').last().locator('.scr')
      await expect.poll(async () => { await box.evaluate(el => { el.scrollTop = el.scrollHeight }); return rows(page).count() }).toBe(130)
      const at = await box.evaluate(el => { el.scrollTop = el.scrollHeight * 0.7; return el.scrollTop })
      await page.waitForTimeout(300)
      const seen = await rows(page).evaluateAll(all => all.findIndex(r => r.getBoundingClientRect().top > 200))
      // Playwright's own click may scroll the list first
      await rows(page).nth(seen).locator('.open, button.row').first().evaluate((el: HTMLElement) => el.click())
      await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
      await page.goBack()
      await expect(rows(page).nth(seen)).toBeInViewport()
      expect(Math.abs(await box.evaluate(el => el.scrollTop) - at)).toBeLessThan(2)
    })

    /** Four megabytes that the first page has nothing to do with. */
    const big = async () => {
      const { PDFDocument } = await import('pdf-lib')
      const doc = await PDFDocument.load(await makePdf(2))
      await doc.attach(randomBytes(4 * 1024 * 1024), 'big.bin')
      return Buffer.from(await doc.save())
    }

    test('a big file that cannot be read does not hold up the pictures of the others', async ({ page }) => {
      const read = await setUp(page, { allowed: true }, await big())
      await rows(page).nth(5).scrollIntoViewIfNeeded()
      await expect.poll(() => read.some(r => r.startsWith('d5/'))).toBe(true)
      await rows(page).nth(20).scrollIntoViewIfNeeded()
      await expect(rows(page).nth(20).locator('img')).toBeVisible()
      await expect(rows(page).nth(5).locator('img')).toHaveCount(0)
    })

    test('a picture reads only the parts it needs, and is drawn once', async ({ page }) => {
      const read = await setUp(page, { allowed: true }, await big())
      await expect(rows(page).first().locator('img')).toBeVisible()
      const first = read.filter(r => r.startsWith('d0'))
      expect(first.length).toBeGreaterThan(0)
      expect(first).not.toContain('d0')
      expect(first.reduce((sum, r) => { const [, from, to] = r.split('/').map(Number); return sum + to - from }, 0)).toBeLessThan(2 * 1024 * 1024)
      // One that is only in the cloud is not brought down for a picture
      await expect(rows(page).nth(2).locator('img')).toBeVisible()
      expect(read.some(r => /^d1(\/|$)/.test(r))).toBe(false)
      await expect(rows(page).nth(1)).toContainText('בענן')
      read.length = 0
      await page.reload()
      await expect(rows(page).first().locator('img')).toBeVisible()
      expect(read.some(r => /^d0(\/|$)/.test(r))).toBe(false)
    })

    test('a file that is gone says so, and the list is still there', async ({ page }) => {
      await setUp(page, { allowed: true })
      await open(page, 'file 5.pdf')
      await expect(page.locator('.toast')).toContainText('לא ניתן לפתוח את הקובץ')
      await expect(page).not.toHaveURL(/editor/)
    })

    test('on a PC several are chosen and merged', async ({ page, isMobile }) => {
      test.skip(!!isMobile, 'a mouse')
      await setUp(page, { allowed: true })
      for (const n of ['file 0.pdf', 'file 2.pdf']) { await rows(page).filter({ hasText: n }).first().hover(); await page.getByRole('button', { name: `בחירת ${n}` }).click() }
      await page.getByRole('toolbar', { name: 'פעולות על הנבחרים' }).getByRole('button', { name: 'מיזוג' }).click()
      await expect(page).toHaveURL(/tools\/merge/)
      await expect(page.getByText('file 0.pdf').first()).toBeVisible()
      await expect(page.getByText('file 2.pdf').first()).toBeVisible()
    })

    test('the one search finds them too', async ({ page }) => {
      await setUp(page, { allowed: true })
      await expect(rows(page).first()).toBeVisible()
      await page.goto('/#/')
      await page.keyboard.press('Control+k')
      await page.getByRole('combobox', { name: 'חיפוש בכל מקום' }).fill('שכירות')
      await page.getByRole('option', { name: /חוזה שכירות/ }).click()
      await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
    })

    test.describe('on Android', () => {
      test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile' })
      test('are shown after the person allows it', async ({ page, isMobile }) => {
        test.skip(!isMobile, 'the phone layout')
        await setUp(page, { allowed: false })
        await expect(rows(page)).toHaveCount(0)
        await page.getByRole('button', { name: 'לאישור הגישה' }).click()
        // The system's own screen came and went
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
        await expect(rows(page).first()).toContainText('file 0.pdf')
        await page.getByRole('button', { name: 'סל המחזור' }).click()
        await expect(page.getByText('סל המחזור ריק')).toBeVisible()
        await page.getByRole('button', { name: 'בטלפון', exact: true }).click()
        await expect(rows(page).first()).toBeVisible()
      })
    })
  })

  test('Windows: prints straight to the chosen printer', async ({ page }) => {
    await page.addInitScript(() => { window.__printers = [{ name: 'סלון', isDefault: false }, { name: 'משרד', isDefault: true }] })
    await page.goto('/')
    await open(page, 3)
    await page.goto('/#/print')
    await expect(page.getByLabel('מדפסת')).toHaveValue('משרד')
    await page.getByLabel('מדפסת').selectOption('סלון')
    await page.getByRole('button', { name: 'עוד אחד' }).click()
    await page.getByRole('switch', { name: 'משני צידי הנייר' }).click()
    await expect(page.getByText('4 דפי נייר')).toBeVisible()
    await page.getByRole('button', { name: 'הדפסה', exact: true }).last().click()
    await expect(page.getByText('נשלח למדפסת')).toBeVisible()
    const sent = await page.evaluate(() => window.__printed as { ids: string[]; job: unknown })
    expect(sent.ids).toHaveLength(3)
    expect(sent.job).toEqual({ printer: 'סלון', title: 'doc.pdf', copies: 2, color: true, duplex: true })
  })

  test.describe('on Android', () => {
    test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile' })
    test('the back button closes what is on top, and asks about unsaved work', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'the phone layout')
      const back = () => page.evaluate(() => window.dispatchEvent(new Event('systemback')))
      const caught = () => page.evaluate(() => window.__catchesBack)
      await page.goto('/')
      await open(page, 2)
      expect(await caught()).toBeFalsy() // nothing to ask: the system's own back
      await page.getByRole('button', { name: 'עוד', exact: true }).click()
      const more = page.getByRole('dialog', { name: 'עוד' })
      await expect(more).toBeVisible()
      await expect.poll(caught).toBe(true)
      await back()
      await expect(more).toHaveCount(0)
      await expect.poll(caught).toBe(false)

      await page.getByRole('button', { name: 'עט' }).click()
      const box = (await page.locator('#page-0').boundingBox())!
      await page.mouse.move(box.x + 60, box.y + 160)
      await page.mouse.down()
      await page.mouse.move(box.x + 160, box.y + 220, { steps: 5 })
      await page.mouse.up()
      await expect.poll(caught).toBe(true)
      await back()
      const question = page.getByRole('alertdialog', { name: 'לצאת בלי לשמור לקובץ?' })
      await expect(question).toBeVisible()
      await back() // the question is on top now, and back means "stay"
      await expect(question).toHaveCount(0)
      expect(page.url()).toContain('/editor')
    })

    test('hands the system a finished PDF to print', async ({ page }) => {
      await page.goto('/')
      await open(page, 3)
      await page.goto('/#/print')
      await page.getByRole('group', { name: 'צבע' }).getByRole('button', { name: 'שחור-לבן' }).click()
      await page.getByRole('button', { name: 'המשך לבחירת מדפסת' }).click()
      await expect.poll(() => page.evaluate(() => window.__printed)).toMatchObject({ color: false, duplex: false, landscape: false })
    })
  })
})
