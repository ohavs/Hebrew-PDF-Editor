import fs from 'node:fs'
const S = new URL('../../../src/scan/', import.meta.url).pathname, { readNet, SIDE } = await import(S + 'net.ts'), { lookAt, exactly } = await import(S + 'find.ts'), { shrink } = await import(S + 'flat.ts')
const w = fs.readFileSync(process.argv[2]), net = await readNet(fs.readFileSync(S + 'kernel.wasm'), w.buffer.slice(w.byteOffset, w.byteOffset + w.length))
const take = n => { const b = Buffer.alloc(n); let at = 0; while (at < n) { let got = 0; try { got = fs.readSync(0, b, at, n - at) } catch (e) { if (e.code === 'EAGAIN') continue; throw e } if (!got) process.exit(0); at += got } return b }
for (;;) { const h = take(8), W = h.readUInt32LE(0), H = h.readUInt32LE(4), d = take(W * H * 4), pic = { data: new Uint8ClampedArray(d.buffer, d.byteOffset, d.length), width: W, height: H }, a = lookAt(shrink(pic, SIDE, SIDE).data, net, W / H); fs.writeSync(1, JSON.stringify({ sure: a?.sure ?? 0, quad: a && a.quad.map(p => [p.x, p.y]) }) + '\n') }
