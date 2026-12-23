import fs from 'node:fs'
const S = new URL('../../../src/scan/', import.meta.url).pathname, { readNet, SIDE } = await import(S + 'net.ts'), { exactly, borderNear } = await import(S + 'find.ts'), { shrink, flatten, proportions, sizeIn } = await import(S + 'flat.ts'), { bends } = await import(S + 'edges.ts'), { lightOn, clean } = await import(S + 'clean.ts')
const k = fs.readFileSync(S + 'kernel.wasm'), rd = f => { const w = fs.readFileSync(f); return readNet(k, w.buffer.slice(w.byteOffset, w.byteOffset + w.length)) }, net = await rd(process.argv[2]), light = await rd(process.argv[3])
for (const f of process.argv.slice(4)) {
  const [W, H] = JSON.parse(fs.readFileSync(f + '.json')), b = fs.readFileSync(f + '.rgba'), pic = { data: new Uint8ClampedArray(b.buffer, b.byteOffset, b.length), width: W, height: H }
  const q = exactly(pic, net).quad, r = proportions(q, W, H), [w, h] = sizeIn(q, W, H, r, 2700), n = borderNear(pic, q, net), flat = flatten(pic, q, w, h, bends(pic, q, n.part, n.border)), [bl, g, rd2] = light(shrink(flat, SIDE, SIDE).data), l = lightOn(flat, { rgb: [rd2, g, bl], g: 64 })
  const out = { photo: [w, h] }; fs.writeFileSync(f + '-photo', flat.data)
  for (const look of ['color', 'ink']) { const c = clean({ ...flat, data: flat.data.slice() }, l, look); out[look] = [c.width, c.height]; fs.writeFileSync(f + '-' + look, c.data) }
  fs.writeFileSync(f + '.out', JSON.stringify(out))
}
