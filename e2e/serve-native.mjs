/**
 * Serves the app's own bundle (app/dist) to the browser tests, with the content
 * security policy the app ships and a stand-in for its native side: saving to
 * Downloads becomes a browser download. `NATIVE=1 npx playwright test` then
 * runs the website's whole suite against what is inside the app.
 */
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const root = 'app/dist'
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
}

function nativeSide() {
  const staged = new Map()
  const calls = window.__nativeCalls = []
  const heard = {}
  /** What the native side tells the interface of its own accord. */
  window.__tell = event => window.__TAURI_INTERNALS__.runCallback(heard[event], { event, id: 0, payload: null })
  const commands = {
    stage_file({ name }) {
      const id = String(staged.size + 1)
      staged.set(id, { name, parts: [] })
      return id
    },
    stage_chunk({ id, data }) {
      staged.get(id).parts.push(Uint8Array.from(atob(data), c => c.charCodeAt(0)))
    },
    save_to_downloads({ id }) {
      const { name, parts } = staged.get(id)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob(parts))
      a.download = name
      a.click()
      return name
    },
    save_over({ id, opened }) {
      if (window.__busy) throw 'The process cannot access the file'
      ;(window.__over ??= []).push({ opened, bytes: new Blob(staged.get(id).parts) })
    },
    share_file({ id }) { window.__shared = staged.get(id).name },
    print_file(args) { window.__printed = args },
    list_printers: () => window.__printers ?? [],
    print_images(args) { window.__printed = args },
    is_default_app: () => window.__isDefault ?? false,
    choose_default_app() { window.__isDefault = true },
    haptic() {},
    interface_ready() {},
    closing_heard() {},
    'plugin:window|destroy'() {},
    catch_back({ on }) { window.__catchesBack = on },
    set_system_bars() {},
    take_opened_file: () => { const f = window.__opened; window.__opened = null; return f ?? null },
    check_update: () => window.__update ?? null,
    install_update({ progress }) { window.__TAURI_INTERNALS__.runCallback(progress.id, { index: 0, message: 0.4 }) },
    'plugin:event|listen'({ event, handler }) { heard[event] = handler; return handler },
  }
  let next = 1
  const callbacks = new Map()
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback(fn) { callbacks.set(next, fn); return next++ },
    unregisterCallback(id) { callbacks.delete(id) },
    runCallback(id, value) { callbacks.get(id)?.(value) },
    convertFileSrc: (path, scheme) => `/__${scheme}/${path}`,
    async invoke(cmd, args) {
      calls.push(cmd)
      if (!commands[cmd]) throw `no such command: ${cmd}`
      return commands[cmd](args)
    },
  }
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
}

const mock = `(${nativeSide})()`
const hash = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
const { csp } = JSON.parse(await readFile('app/src-tauri/tauri.conf.json', 'utf8')).app.security

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  const file = join(root, path === '/' ? 'index.html' : path)
  try {
    let body = await readFile(file)
    const headers = { 'content-type': types[extname(file)] ?? 'application/octet-stream' }
    if (file.endsWith('index.html')) {
      let html = body.toString()
      const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1])
      html = html.replace('<head>', `<head><script>${mock.replaceAll('$', '$$$$')}</script>`)
      const policy = { ...csp, 'script-src': [csp['script-src'], ...[mock, ...inline].map(hash)].join(' ') }
      headers['content-security-policy'] = Object.entries(policy).map(([k, v]) => `${k} ${v}`).join('; ')
      body = html
    }
    res.writeHead(200, headers).end(body)
  } catch {
    res.writeHead(404).end()
  }
}).listen(4174, '127.0.0.1')
