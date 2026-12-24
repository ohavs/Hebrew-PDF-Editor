// One photograph through the app: flat.mjs <photo.rgba> <quad json> <out.rgba> ; prints width and height
import fs from 'node:fs'
const S = new URL('../../src/scan/', import.meta.url).pathname, { readNet, SIDE } = await import(S + 'net.ts'), { flatten, proportions, sizeIn, shrink } = await import(S + 'flat.ts'), { lightOn, clean } = await import(S + 'clean.ts')
const net = await readNet(fs.readFileSync(S + 'kernel.wasm'), fs.readFileSync(S + 'light.net').buffer.slice(0)), W = 3000, H = 4000
const raw = fs.readFileSync(process.argv[2]), pic = { data: new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.length), width: W, height: H }, quad = JSON.parse(process.argv[3]).map(([x, y]) => ({ x, y }))
const ratio = proportions(quad, W, H), [a, b] = sizeIn(quad, W, H, ratio, 2700), flat = flatten(pic, quad, a, b), [bl, g, r] = net(shrink(flat, SIDE, SIDE).data), out = clean(flat, lightOn(flat, { rgb: [r, g, bl], g: 64 }), 'color')
fs.writeFileSync(process.argv[4], out.data); console.log(out.width, out.height)
