// editor.cjs <folder of pdf files> <folder to write in> [part/of]
// Every PDF made anew in the editor (pagesOf) and written out as text, the way it goes to Word from there; structure.ts then compares it.
// Needs the site's own server: npx vite --port 5199 --host 127.0.0.1, started after the last change
const { chromium } = require('playwright'), fs = require('fs'), [, , from, to, part = '0/1'] = process.argv, [k, of] = part.split('/').map(Number)
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }), c = await b.newContext({ viewport: { width: 1280, height: 900 } }), all = fs.readdirSync(from).filter(f => f.endsWith('.pdf')).sort()
  // The app's own fonts, and not those that the website fetches: they are there at once
  await c.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }))
  for (const [i, f] of all.entries()) {
    if (i % of !== k) continue
    const p = await c.newPage()
    p.on('pageerror', e => console.log(f, 'error', e.message.slice(0, 200)))
    await p.goto('http://127.0.0.1:5199/#/', { waitUntil: 'load' }); await p.waitForTimeout(300)
    const out = await p.evaluate(async ([data, name]) => {
      await import('/src/native/fonts.ts')
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      const [{ pagesOf }, { useMadePages }, { loadEditedForRender }, { useEditedBytes }] = await Promise.all(['/src/layout/editor.ts', '/src/hooks/useMadePages.ts', '/src/components/tools/toolsShared.tsx', '/src/hooks/usePageOps.ts'].map(m => import(m)))
      const doc = await loadEditedForRender(async () => bytes, true); await useMadePages()(await pagesOf(doc), name); location.hash = '#/editor'; await new Promise(r => setTimeout(r, 1200))
      const made = await useEditedBytes()({ withDecorations: true, keepText: true }); let s = ''; for (let i = 0; i < made.length; i += 32768) s += String.fromCharCode(...made.subarray(i, i + 32768)); return btoa(s)
    }, [fs.readFileSync(`${from}/${f}`).toString('base64'), f.slice(0, -4)])
    fs.writeFileSync(`${to}/${f}`, Buffer.from(out, 'base64')); await p.close()
  }
  await b.close()
})().catch(e => { console.error(e.message.slice(0, 600)); process.exit(1) })
