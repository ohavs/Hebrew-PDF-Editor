// The app's own code on the photographs: node make.mjs <weights of the light> <from> <to>
import fs from 'node:fs'
const S = new URL('../../../src/scan/', import.meta.url).pathname, { readNet, SIDE } = await import(S + 'net.ts'), { flatten, proportions, sizeIn, shrink } = await import(S + 'flat.ts'), { lightOn, clean } = await import(S + 'clean.ts')
const w = fs.readFileSync(process.argv[2]), net = await readNet(fs.readFileSync(S + 'kernel.wasm'), w.buffer.slice(w.byteOffset, w.byteOffset + w.length)), quads = JSON.parse(fs.readFileSync('quads.json', 'utf8')), W = 3000, H = 4000
const copy = p => ({ ...p, data: p.data.slice() }), out = {}
for (let n = +process.argv[3]; n < +process.argv[4]; n++) {
  const raw = fs.readFileSync(`s${n}.rgba`), pic = { data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length), width: W, height: H }, quad = quads[n].map(([x, y]) => ({ x, y }))
  let t = performance.now(); const time = {}, size = {}, lap = k => { const now = performance.now(); time[k] = Math.round(now - t); t = now }
  const ratio = proportions(quad, W, H), [a, b] = sizeIn(quad, W, H, ratio, 2700), flat = flatten(pic, quad, a, b); lap('flat')
  const small = shrink(flat, SIDE, SIDE), [bl, g, r] = net(small.data), light = lightOn(flat, { rgb: [r, g, bl], g: 64 }); lap('light')
  fs.writeFileSync(`o${n}-photo.rgba`, flat.data)
  for (const look of ['color', 'gray', 'ink']) { const c = copy(flat); t = performance.now(); const r = clean(c, light, look); lap(look); size[look] = [r.width, r.height]; fs.writeFileSync(`o${n}-${look}.rgba`, r.data) }
  fs.writeFileSync(`o${n}.json`, JSON.stringify({ w: a, h: b, ratio, time, size })); console.log(n, a, b, ratio.toFixed(4), JSON.stringify(time))
}
