/**
 * Install the Windows app, use it through the web view's debugging port, and
 * let it update itself from a local copy of the release. Then the same update
 * from the last version that had another name, which it has to replace.
 * Usage: windows_smoke.mjs <folder with the installer and latest.json>
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { PDFDocument, StandardFonts } from 'pdf-lib'

const out = resolve(process.argv[2])
const NAME = 'PDFresh'
const OLD_NAME = 'Hebrew PDF Editor'
const OLD_SETUP = 'https://github.com/ohavs/Hebrew-PDF-Editor/releases/download/v0.5.0/hebrew-pdf-windows.exe'
const folder = name => join(process.env.LOCALAPPDATA, name)
const app = join(folder(NAME), 'hebrew-pdf.exe')
const downloads = join(homedir(), 'Downloads')
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function until(what, check, seconds = 60) {
  for (let i = 0; i < seconds * 2; i++) {
    const value = await check()
    if (value) return value
    await sleep(500)
  }
  throw new Error(`never happened: ${what}`)
}
const running = () => {
  const list = execFileSync('tasklist', ['/FI', 'IMAGENAME eq hebrew-pdf.exe', '/FO', 'CSV', '/NH']).toString()
  return [...list.matchAll(/"hebrew-pdf\.exe","(\d+)"/g)].map(m => m[1])
}
const powershell = command => execFileSync('powershell', ['-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${command}`]).toString().trim()
const screenshot = name => execFileSync('powershell', ['-Command', `
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $shot = New-Object System.Drawing.Bitmap $size.Width, $size.Height
  [System.Drawing.Graphics]::FromImage($shot).CopyFromScreen(0, 0, 0, 0, $shot.Size)
  $shot.Save("$PWD\\${name}.png")`])

createServer((req, res) => {
  const file = join(out, req.url.slice(1))
  if (!existsSync(file)) { res.writeHead(404).end(); return }
  res.writeHead(200, { 'content-length': statSync(file).size }).end(readFileSync(file))
}).listen(8123, '127.0.0.1')

execFileSync(join(out, 'hebrew-pdf-windows.exe'), ['/S'])
const doc = await PDFDocument.create()
doc.addPage([595, 842]).drawText('PAGE 1', { x: 180, y: 420, size: 56, font: await doc.embedFont(StandardFonts.Helvetica) })
const sample = join(mkdtempSync(join(tmpdir(), 'pdf-')), 'חוזה.pdf')
writeFileSync(sample, await doc.save())

// The debugging port, asked for in both ways the web view knows
for (const hive of ['HKCU', 'HKLM']) {
  execFileSync('reg', ['add', `${hive}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments`,
    '/v', 'hebrew-pdf.exe', '/d', '--remote-debugging-port=9222', '/f'])
}

let why
const connect = () => chromium.connectOverCDP('http://127.0.0.1:9222').catch(e => { why = e; return null })
/** Start the app, as a double click on a file does it, and return its page. */
async function start(exe, ...files) {
  spawn(exe, files, {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222',
      HEBREW_PDF_UPDATES: 'http://127.0.0.1:8123/latest.json',
    },
  }).unref()
  const browser = await until('the web view', connect)
  const page = await until('the page', () => browser.contexts()[0]?.pages()[0])
  page.setDefaultTimeout(30_000)
  page.on('console', m => { if (m.type() === 'error') console.log('console:', m.text()) })
  return page
}
/** Let the app replace itself, from its home page. */
async function update(page, picture) {
  // The settings page has one too, and may still be on its way out
  const button = page.locator('.side').getByRole('button', { name: 'עדכון לגרסה 99.0.0' })
  await button.waitFor()
  await sleep(1000)
  screenshot(`${picture}-home`)
  const [old] = running()
  await button.click()
  await page.getByRole('button', { name: 'עדכן עכשיו' }).click()
  await until('the app coming back after the update', () => running().some(pid => pid !== old), 120)
  await sleep(8000)
  if (running().includes(old)) throw new Error('the old process is still running')
  if (!running().length) throw new Error('the updated app did not stay open')
  screenshot(`${picture}-updated`)
}
/** The app as Windows lists it, and its shortcuts. */
const installed = () => {
  const list = JSON.parse(powershell(`ConvertTo-Json @(Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* |
    Where-Object { $_.InstallLocation -like '*${NAME}*' -or $_.InstallLocation -like '*${OLD_NAME}*' } | ForEach-Object { "$($_.DisplayName) in $($_.InstallLocation)" })`) || '[]')
  const links = JSON.parse(powershell(`ConvertTo-Json @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs') | Get-ChildItem -Recurse -Include '${NAME}.lnk', '${OLD_NAME}.lnk' |
    ForEach-Object { "$($_.BaseName) to $((New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName).TargetPath)" })`) || '[]')
  return { list, links }
}
const expect = (what, found, wanted) => {
  if (JSON.stringify(found) !== JSON.stringify(wanted)) throw new Error(`${what}: ${JSON.stringify(found)} and not ${JSON.stringify(wanted)}`)
}
/** One app, called by its name, in this folder. */
const expectOne = (name, at) => {
  const { list, links } = installed()
  const exe = join(folder(at), 'hebrew-pdf.exe')
  expect('installed', list, [`${name} in "${folder(at)}"`])
  expect('shortcuts', links, [`${name} to ${exe}`, `${name} to ${exe}`])
}
async function uninstall(at) {
  execFileSync(join(folder(at), 'uninstall.exe'), ['/S'])
  await until('the app being gone', () => !existsSync(folder(at)))
  await until('its traces being gone', () => { const { list, links } = installed(); return !list.length && !links.length }, 10)
}

try {
  expectOne(NAME, NAME)
  const page = await start(app, sample)
  await page.getByText('חוזה.pdf', { exact: true }).filter({ visible: true }).first().waitFor()
  await page.locator('canvas.pdf-canvas').first().waitFor()
  await sleep(1500)
  screenshot('windows-1-editor')
  console.log('opened the file it was launched with')

  // A second double click: the same window, another tab
  const second = join(mkdtempSync(join(tmpdir(), 'pdf-')), 'נספח.pdf')
  writeFileSync(second, await doc.save())
  spawn(app, [second], { detached: true, stdio: 'ignore' }).unref()
  await page.getByRole('tab', { name: 'נספח.pdf', selected: true }).waitFor()
  await page.locator('canvas.pdf-canvas[data-drawn]').first().waitFor()
  await until('the second start giving way to the first', () => running().length === 1, 20)
  if (await page.getByRole('tab').count() !== 2) throw new Error('two documents should be open')
  screenshot('windows-1a-tabs')
  await page.getByRole('button', { name: 'סגירת הלשונית' }).click()
  await page.getByRole('tab', { name: 'חוזה.pdf', selected: true }).waitFor()
  console.log('opened a second file beside the first')

  const files = new Set(readdirSync(downloads))
  await page.getByRole('button', { name: 'שמירה', exact: true }).click()
  await page.getByRole('button', { name: 'שמירה כקובץ חדש' }).click()
  await page.getByRole('button', { name: 'הורד', exact: true }).click()
  const saved = await until('the saved file', () =>
    readdirSync(downloads).find(f => !files.has(f) && statSync(join(downloads, f)).size > 0))
  await sleep(500)
  if ((await PDFDocument.load(readFileSync(join(downloads, saved)))).getPageCount() !== 1) throw new Error('bad file')
  console.log(`saved ${saved}`)
  await page.getByText('נשמר בתיקיית ההורדות').waitFor()
  await page.keyboard.press('Escape')

  // Over the file itself: the one that was double clicked, and one that is dragged in
  const saveOver = async file => {
    const was = readFileSync(file)
    // Without a change the same bytes are written, and nothing would tell
    // It opens to be read
    const edit = page.getByRole('button', { name: 'עריכה', exact: true })
    if (await edit.getAttribute('aria-pressed') === 'false') await edit.click()
    await page.getByRole('toolbar', { name: 'כלים' }).getByRole('button', { name: 'כיסוי', exact: true }).click()
    const { x, y } = await page.locator('#page-0').boundingBox()
    // Clear of the options, which lie over the page in a window this narrow
    await page.mouse.move(x + 300, y + 60)
    await page.mouse.down()
    await page.mouse.move(x + 450, y + 120, { steps: 5 })
    await page.mouse.up()
    await page.locator('[data-object]').waitFor()
    await page.getByRole('button', { name: 'שמירה', exact: true }).click()
    await page.getByRole('button', { name: 'שמירה על המקור' }).click()
    await page.getByText(`השינויים נשמרו ב"${basename(file)}"`).waitFor()
    const now = readFileSync(file)
    if (now.equals(was) || (await PDFDocument.load(now)).getPageCount() !== 1) throw new Error(`not saved over ${file}`)
    const beside = readdirSync(dirname(file)).filter(f => /\.(tmp|crswap)$/.test(f))
    if (beside.length) throw new Error(`left behind: ${beside}`)
    console.log(`saved over ${basename(file)}`)
  }
  await saveOver(sample)
  // Not in the temporary folder, where the web view lets no page write
  const dragged = join(homedir(), 'Documents', 'dragged.pdf')
  writeFileSync(dragged, await doc.save())
  const cdp = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop'])
    await cdp.send('Input.dispatchDragEvent', { type, x: 500, y: 450, data: { items: [], files: [dragged], dragOperationsMask: 1 } })
  await page.getByRole('tab', { name: 'dragged.pdf', selected: true }).waitFor()
  await page.locator('canvas.pdf-canvas').first().waitFor()
  await sleep(1000)
  await saveOver(dragged)
  screenshot('windows-1a-over')

  await page.getByRole('button', { name: 'הדפסה', exact: true }).click()
  await page.getByText('דף נייר אחד').waitFor()
  await page.locator('.paper img').waitFor()
  await sleep(1000)
  screenshot('windows-1b-print')
  console.log('printers:', await page.getByLabel('מדפסת').locator('option').allTextContents().catch(() => []))
  await page.getByRole('button', { name: 'חזור', exact: true }).click()

  await page.getByRole('button', { name: 'דף ראשי', exact: true }).click()
  // The editor, with a settings button of its own, is still on its way out
  await page.locator('.side').getByRole('button', { name: 'הגדרות', exact: true }).click()
  await page.getByText('פתיחת קובצי PDF כאן').waitFor()
  await sleep(1000)
  screenshot('windows-1c-settings')
  await page.locator('.side').getByRole('button', { name: 'בית', exact: true }).click()
  await update(page, 'windows-2')
  expectOne(NAME, NAME)
  console.log('updated itself and reopened')

  const fresh = readFileSync(app)
  await uninstall(NAME)
  console.log('uninstalled')

  // Up to 0.5.0 it had another name. Its own update must leave one app, in the
  // folder it was in, with the documents that were in it.
  const setup = join(mkdtempSync(join(tmpdir(), 'old-')), 'setup.exe')
  writeFileSync(setup, Buffer.from(await (await fetch(OLD_SETUP)).arrayBuffer()))
  execFileSync(setup, ['/S'])
  expectOne(OLD_NAME, OLD_NAME)
  const before = readFileSync(join(folder(OLD_NAME), 'hebrew-pdf.exe'))
  if (before.equals(fresh)) throw new Error('this is not the old version')
  const capabilities = `HKCU\\Software\\${OLD_NAME}\\Capabilities`
  execFileSync('reg', ['add', capabilities, '/v', 'ApplicationName', '/d', 'PDF Pro', '/f'])
  const kept = join(dirname(sample), 'ישן.pdf')
  writeFileSync(kept, await doc.save())
  const was = await start(join(folder(OLD_NAME), 'hebrew-pdf.exe'), kept)
  await was.getByRole('tab', { name: 'ישן.pdf', selected: true }).waitFor()
  await was.locator('canvas.pdf-canvas').first().waitFor()
  await sleep(2000)
  await was.getByRole('button', { name: 'דף ראשי', exact: true }).click()
  await update(was, 'windows-3-renamed')
  expectOne(NAME, OLD_NAME)
  if (!readFileSync(join(folder(OLD_NAME), 'hebrew-pdf.exe')).equals(fresh)) throw new Error('the old program is still there')
  if (!execFileSync('reg', ['query', capabilities, '/v', 'ApplicationName']).toString().includes(NAME)) throw new Error('Windows offers it for PDF files by its old name')
  if (existsSync(folder(NAME))) throw new Error('a second folder was made')
  for (const pid of running()) execFileSync('taskkill', ['/PID', pid, '/T', '/F'])
  await until('the app closing', () => !running().length)
  const now = await start(join(folder(OLD_NAME), 'hebrew-pdf.exe'))
  await now.getByText('ישן.pdf').filter({ visible: true }).first().waitFor()
  await sleep(1000)
  screenshot('windows-4-kept')
  await uninstall(OLD_NAME)
  console.log('replaced the version with the old name, and kept its documents')
} catch (e) {
  screenshot('windows-fail')
  console.error(e, why)
  console.log(execFileSync('powershell', ['-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='hebrew-pdf.exe' or Name='msedgewebview2.exe'\" | ForEach-Object { $_.CommandLine }"]).toString())
  process.exit(1)
}
process.exit(0)
