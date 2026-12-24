// The app's own code on photographs that come through stdin: width, height, then the dots
import fs from 'node:fs'
const S = process.env.SCAN || new URL('../../../src/scan/', import.meta.url).pathname, { readNet, SIDE } = await import(S + 'net.ts'), { exactly, lookAt } = await import(S + 'find.ts'), { trusted } = await import(S + 'watch.ts'), { shrink, proportions } = await import(S + 'flat.ts')
const w = fs.readFileSync(process.argv[2]), net = await readNet(fs.readFileSync(S + 'kernel.wasm'), w.buffer.slice(w.byteOffset, w.byteOffset + w.length))
const take = n => { const b = Buffer.alloc(n); let at = 0; while (at < n) { let got = 0; try { got = fs.readSync(0, b, at, n - at) } catch (e) { if (e.code === 'EAGAIN') continue; throw e } if (!got) process.exit(0); at += got } return b }
for (;;) {
  const head = take(8), W = head.readUInt32LE(0), H = head.readUInt32LE(4), d = take(W * H * 4), pic = { data: new Uint8ClampedArray(d.buffer, d.byteOffset, d.length), width: W, height: H }
  const first = lookAt(shrink(pic, SIDE, SIDE).data, net, W / H), t = performance.now(), f = exactly(pic, net), ms = performance.now() - t
  fs.writeSync(1, JSON.stringify({ first: first && first.quad.map(p => [p.x, p.y]), quad: f && f.quad.map(p => [p.x, p.y]), sure: f?.sure ?? 0, use: trusted ? trusted(f) : (f?.sure ?? 0) > .35, ms, ratio: f && proportions(f.quad, W, H) }) + '\n')
}
