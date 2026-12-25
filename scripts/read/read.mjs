// The app's own reading: pictures through stdin (width, height, dots), lines as json. MISSED=0: without what both models passed over
import fs from 'node:fs'
const R = new URL('../../', import.meta.url).pathname, S = process.env.OCR || R + 'src/ocr/', buf = f => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }
const { readerOf } = await import(S + 'engine.ts'), { withoutRules } = await import(S + 'rules.ts'), { dotsOf, evened } = await import(S + 'ground.ts'), { together } = await import(S + 'words.ts'), { dictionaryOf } = await import(S + 'dictionary.ts'), { alsoRead } = await import(S + 'missed.ts'), K = R + 'node_modules/tesseract-wasm/dist/tesseract-core.wasm'
console.warn = console.error = console.log = () => {}
const he = await readerOf(buf(K), buf(S + 'heb.model')), en = await readerOf(buf(K), buf(S + 'eng.model')), known = dictionaryOf(buf(S + 'heb.model'))
const take = n => { const b = Buffer.alloc(n); let at = 0; while (at < n) { let got = 0; try { got = fs.readSync(0, b, at, n - at) } catch (e) { if (e.code === 'EAGAIN') continue; throw e } if (!got) process.exit(0); at += got } return b }
for (;;) {
  const head = take(8), width = head.readUInt32LE(0), height = head.readUInt32LE(4), d = take(width * height * 4), pic = { data: new Uint8ClampedArray(d.buffer, d.byteOffset, d.length).slice(), width, height }, t = performance.now()
  const { picture, rules } = process.env.RULES === '0' ? { picture: pic, rules: [] } : withoutRules(process.env.EVEN === '0' ? pic : evened(pic, dotsOf(pic))), t1 = performance.now(), h = he.read(picture), t2 = performance.now(), e = en.read(picture), t3 = performance.now(); let odd = 0; const lines = await together(h, e, known, async (b, by) => { if (!by) odd = b.length; return en.near(picture, b, by) }, process.env.MISSED === '0' ? undefined : { missed: async b => alsoRead(en, picture, b), hebrew: async (b, by) => he.near(picture, b, by) })
  fs.writeSync(1, JSON.stringify({ lines, rules, odd, ms: [t1 - t, t2 - t1, t3 - t2, performance.now() - t3].map(Math.round) }) + '\n')
}
