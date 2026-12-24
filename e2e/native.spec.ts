import { test, expect, type Page } from '@playwright/test'
import { makePdf, upload } from './fixtures'

const open = async (page: Page, pages: number) => {
  await upload(page, 'doc.pdf', await makePdf(pages), 'application/pdf')
  await expect(page.locator('canvas').first()).toBeVisible()
}

declare global {
  interface Window { __tell: (event: string) => void; __update?: { version: string; notes: string }; __nativeCalls: string[]; __shared?: string; __printed: unknown; __printers?: unknown[]; __isDefault?: boolean; __catchesBack?: boolean; __opened?: { id: string; name: string; shared?: number } | null }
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
      await expect(page.getByText('מה פותחים היום?')).toHaveCount(0)
      ready()
      await expect(page.locator('#page-0 canvas[data-drawn]')).toBeVisible()
      await expect(page.getByText('מכתב.pdf').first()).toBeVisible()
      // To read, with everything to edit at hand
      await expect(page.getByRole('button', { name: isMobile ? 'טקסט' : 'עריכה', exact: true }).first()).toBeEnabled()
      if (isMobile) await page.getByRole('button', { name: 'עוד', exact: true }).click()
      await page.getByRole('button', { name: isMobile ? 'דף הבית' : 'דף ראשי' }).click()
      await expect(page.getByText('מה פותחים היום?').first()).toBeVisible()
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
    test('a file that was shared, and not opened, asks what to do with it', async ({ page }) => {
      const body = await makePdf(2)
      await page.route('**/__opened/**', route => route.fulfill({ contentType: 'application/pdf', body }))
      await page.addInitScript(() => { window.__opened = { id: 'f1', name: 'חשבונית.pdf', shared: 1 } })
      await page.goto('/')
      const ask = page.getByRole('dialog', { name: 'מה עושים עם הקובץ?' })
      await expect(ask).toContainText('חשבונית.pdf')
      await expect(page).toHaveURL(/#\/editor$/)
      await ask.getByRole('button', { name: 'דחיסה' }).click()
      await expect(page).toHaveURL(/tools\/compress/)
      await expect(page.locator('[data-open-file]')).toContainText('חשבונית.pdf')
      await expect(ask).toHaveCount(0)
    })
    test('several files shared together go to the tool for many', async ({ page }) => {
      const body = await makePdf(1)
      await page.route('**/__opened/**', route => route.request().url().includes('f2') ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: 'application/pdf', body }))
      await page.addInitScript(() => {
        const waiting = ['f1', 'f2', 'f3'].map(id => ({ id, name: `${id}.pdf`, shared: 3 }))
        Object.defineProperty(window, '__opened', { get: () => waiting[0] ?? null, set: () => { waiting.shift() } })
      })
      await page.goto('/')
      await expect(page).toHaveURL(/tools\/batch/)
      // One could not be read, which is said, and the others are there
      await expect(page.locator('.panel .f')).toHaveCount(2)
      await expect(page.locator('.toast')).toBeVisible()
      await expect(page.getByText(/בדרך…/)).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'המשך לסידור הדפים' })).toBeEnabled()
    })
    test('a file that cannot be read says so, at home', async ({ page }) => {
      (await start(page, 'nothing'))()
      await expect(page.locator('.toast')).toBeVisible()
      await expect(page.getByText('מה פותחים היום?').first()).toBeVisible()
    })
  })

  test('Windows: the window is shown when there is something in it, and its X is heard', async ({ page }) => {
    await page.goto('/')
    const calls = () => page.evaluate(() => window.__nativeCalls)
    await expect.poll(calls).toContain('interface_ready')
    await expect(page.locator('#root > *').first()).toBeVisible()
    await expect.poll(calls).toContain('plugin:event|listen')
    await page.waitForTimeout(500)
    await page.evaluate(() => window.__tell('tauri://close-requested'))
    await expect.poll(async () => (await calls()).filter(c => c === 'closing_heard' || c === 'plugin:window|destroy')).toEqual(['closing_heard', 'plugin:window|destroy'])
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
    test('the back button is caught while a sheet is open, however late the phone hears of it', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'the phone layout')
      await page.goto('/')
      await open(page, 1)
      // Messages to the native side may overtake one another: letting go is slow, catching is not
      await page.evaluate(() => {
        const native = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args: { on?: boolean }) => Promise<unknown> } }).__TAURI_INTERNALS__, was = native.invoke
        native.invoke = async (cmd, args) => { if (cmd === 'catch_back' && !args.on) await new Promise(r => setTimeout(r, 400)); return was(cmd, args) }
      })
      await page.getByRole('button', { name: 'הורד', exact: true }).first().click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(1000)
      expect(await page.evaluate(() => window.__catchesBack)).toBe(true)
      await page.evaluate(() => window.dispatchEvent(new Event('systemback')))
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect.poll(() => page.evaluate(() => window.__catchesBack)).toBe(false)
    })

    test('the back button leaves an enlarged page for the sheet it was opened from', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'the phone layout')
      const back = () => page.evaluate(() => window.dispatchEvent(new Event('systemback')))
      await page.goto('/')
      await open(page, 3)
      expect(await page.evaluate(() => window.__nativeCalls)).not.toContain('interface_ready')
      await page.getByRole('button', { name: 'עוד', exact: true }).click()
      await page.getByRole('dialog', { name: 'עוד' }).getByRole('button', { name: 'דפים', exact: true }).click()
      const sheet = page.getByRole('dialog', { name: 'דפים', exact: true }), large = page.getByRole('dialog', { name: 'עמוד 2 במסך מלא' })
      await sheet.getByRole('button', { name: 'הצג עמוד 2 במסך מלא' }).tap()
      await expect(large).toBeVisible()
      await back()
      await expect(large).toHaveCount(0)
      await expect(sheet).toBeVisible()
      await back()
      await expect(sheet).toHaveCount(0)
    })

    test('sharing asks for no name, and gives the document its own', async ({ page, isMobile }) => {
      test.skip(!isMobile, 'the phone layout')
      await page.goto('/')
      await open(page, 1)
      await page.getByRole('button', { name: 'עוד', exact: true }).click()
      await page.getByRole('dialog', { name: 'עוד' }).getByRole('button', { name: 'שתף', exact: true }).click()
      await expect.poll(() => page.evaluate(() => window.__shared)).toBe('doc.pdf')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(await page.evaluate(() => window.__nativeCalls)).not.toContain('save_to_downloads')
    })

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
