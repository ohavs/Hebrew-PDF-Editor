/**
 * An experiment, to be removed: what does the published Windows app do when the
 * web view it depends on is stuck or gone? Usage: stuck.mjs <version> <older version>
 */
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const [version, older] = process.argv.slice(2)
const app = join(process.env.LOCALAPPDATA, 'PDFresh', 'hebrew-pdf.exe')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), 'stuck-'))
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a)
const helper = join(dir, 'tools.ps1')
writeFileSync(helper, `param($what, $id)
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class N {
  [DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);
  [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
}
"@
if ($what -eq 'suspend') { [N]::NtSuspendProcess((Get-Process -Id $id).Handle) }
if ($what -eq 'resume') { [N]::NtResumeProcess((Get-Process -Id $id).Handle) }
if ($what -eq 'close') { $p = Get-Process -Id $id; "window $($p.MainWindowHandle) '$($p.MainWindowTitle)' responding $($p.Responding)"; [N]::PostMessage($p.MainWindowHandle, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
if ($what -eq 'shot') {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $size = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $shot = New-Object System.Drawing.Bitmap $size.Width, $size.Height
  [System.Drawing.Graphics]::FromImage($shot).CopyFromScreen(0, 0, 0, 0, $shot.Size)
  $shot.Save("$PWD\\stuck-$id.png")
}`)
const tool = (what, id) => execFileSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', helper, what, String(id)]).toString().trim().replace(/\s+/g, ' ')
const running = () => [...execFileSync('tasklist', ['/FI', 'IMAGENAME eq hebrew-pdf.exe', '/FO', 'CSV', '/NH']).toString().matchAll(/"hebrew-pdf\.exe","(\d+)"/g)].map(m => +m[1])
/** The web view's processes that work for the app: the first is the one the others belong to. */
const engines = () => JSON.parse(execFileSync('powershell', ['-Command',
  `ConvertTo-Json @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*io.github.ohavs.hebrewpdf*' } | ForEach-Object { @{ id = $_.ProcessId; parent = $_.ParentProcessId; type = $(if ($_.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } else { 'browser' }) } })`]).toString() || '[]')
  .sort((a, b) => (b.type === 'browser') - (a.type === 'browser'))
const get = async v => {
  const to = join(dir, `${v}.exe`)
  if (!existsSync(to)) writeFileSync(to, Buffer.from(await (await fetch(`https://github.com/ohavs/Hebrew-PDF-Editor/releases/download/v${v}/hebrew-pdf-windows.exe`)).arrayBuffer()))
  return to
}
const install = async v => { execFileSync(await get(v), ['/S']); log('installed', v) }
const start = () => { spawn(app, [], { detached: true, stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' } }).unref(); return Date.now() }
/** The page, once it shows something, or null after so many seconds. */
async function page(seconds = 40) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) {
    const browser = await chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 3000 }).catch(() => null)
    const p = browser?.contexts()[0]?.pages()[0]
    if (p && await p.locator('.side').first().isVisible().catch(() => false)) return p
  }
  return null
}
const gone = async (what, list, seconds) => {
  const from = Date.now()
  while (Date.now() - from < seconds * 1000) { if (!list().length) { log(what, 'gone after', Date.now() - from, 'ms'); return true } await sleep(100) }
  log(what, 'STILL THERE after', seconds, 's'); return false
}
async function clean() {
  for (const e of engines()) { try { tool('resume', e.id) } catch { /* gone */ } }
  for (const id of running()) try { execFileSync('taskkill', ['/PID', id, '/F', '/T']) } catch { /* gone */ }
  await sleep(1500)
  for (const e of engines()) try { execFileSync('taskkill', ['/PID', e.id, '/F', '/T']) } catch { /* gone */ }
  await sleep(500)
}
async function part(name, f) { log(`== ${name}`); try { await f() } catch (e) { log('FAILED', e.message) } await clean() }

for (const hive of ['HKCU', 'HKLM'])
  execFileSync('reg', ['add', `${hive}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments`, '/v', 'hebrew-pdf.exe', '/d', '--remote-debugging-port=9222', '/f'])
await install(version)

await part('ordinary: open, close, how long the web view stays', async () => {
  for (let i = 0; i < 3; i++) {
    const from = start()
    log('page:', !!await page(), Date.now() - from, 'ms')
    log(tool('close', running()[0]))
    await gone('app', running, 20)
    await gone('web view', engines, 20)
  }
})
await part('the web view of the last run is stuck when the app starts again', async () => {
  start(); await page()
  const [old] = engines(), [pid] = running()
  log('suspended', JSON.stringify(old), tool('suspend', old.id))
  execFileSync('taskkill', ['/PID', pid, '/F'])
  await sleep(500)
  start()
  log('page:', !!await page(25))
  tool('shot', 'a-old-engine')
  log('X:', tool('close', running()[0]))
  if (!await gone('app', running, 12)) {
    log('let the old one go on:', tool('resume', old.id))
    log('page:', !!await page(20), 'app', running().length)
  }
})
await part('the browser process dies while the app is open', async () => {
  start(); await page()
  execFileSync('taskkill', ['/PID', engines()[0].id, '/F'])
  await sleep(6000)
  tool('shot', 'b-browser-died')
  log('app', running().length, 'engines', engines().length)
  if (running().length) { log('X:', tool('close', running()[0])); await gone('app', running, 12) }
})
await part('the page process dies while the app is open', async () => {
  start(); await page()
  for (const e of engines().filter(e => e.type === 'renderer')) execFileSync('taskkill', ['/PID', e.id, '/F'])
  await sleep(6000)
  tool('shot', 'c-renderer-died')
  log('X:', tool('close', running()[0])); await gone('app', running, 12)
})
await part('the page is stuck while the app is open', async () => {
  start(); await page()
  for (const e of engines().filter(e => e.type === 'renderer')) tool('suspend', e.id)
  log('X:', tool('close', running()[0])); await gone('app', running, 12)
  tool('shot', 'd-renderer-stuck')
})
for (let i = 1; i <= 4; i++) await part(`a real update from ${older}, ${i}`, async () => {
  await install(older)
  start()
  const p = await page()
  await p.locator('.side').getByRole('button', { name: /^עדכון לגרסה/ }).click()
  await p.getByRole('button', { name: 'עדכן עכשיו' }).click()
  const [old] = running()
  for (let n = 0; n < 600 && running().includes(old); n++) await sleep(50)
  log('old app gone, its web view:', engines().length)
  for (let n = 0; n < 1200 && !running().length; n++) await sleep(50)
  log('new app there, web view:', JSON.stringify(engines().map(e => [e.type, e.parent])), 'app', running())
  const from = Date.now()
  log('page:', !!await page(30), Date.now() - from, 'ms')
  if (i === 1) tool('shot', 'e-updated')
  log('X:', tool('close', running()[0])); await gone('app', running, 12)
})
process.exit(0)
