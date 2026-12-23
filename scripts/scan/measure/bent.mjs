// The whole way on curled sheets: found by the network, then its border, straight and bent
const LAB = (process.env.SCAN_LAB ?? 'scan-lab').replace(/\/*$/, '/')
import fs from 'node:fs'
const S = new URL('../../../src/scan/', import.meta.url).pathname, { sharpen, bends } = await import(S + 'edges.ts'), { exactly, borderNear } = await import(S + 'find.ts'), { readNet } = await import(S + 'net.ts')
const D = LAB + 'bend/', T = JSON.parse(fs.readFileSync(D + 'truth.json')), W = 1200, H = 1600, w = fs.readFileSync(process.argv[2]), net = await readNet(fs.readFileSync(S + 'kernel.wasm'), w.buffer.slice(w.byteOffset, w.byteOffset + w.length))
const part = +(process.argv[3] ?? 0), med = a => a.sort((x, y) => x - y)[a.length >> 1], p90 = a => a.sort((x, y) => x - y)[Math.floor(a.length * .9)]
const far = (p, l) => Math.min(...l.slice(1).map((b, i) => { const a = l[i], v = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p.x - a[0]) * v[0] + (p.y - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2 + 1e-9))); return Math.hypot(p.x - a[0] - v[0] * t, p.y - a[1] - v[1] * t) }))
const R = { flat: { corner: [], straight: [], bent: [], n: 0 }, bowed: { corner: [], straight: [], bent: [], n: 0 } }
for (const t of T) {
  const b = fs.readFileSync(`${D}b${t.k}.rgba`), pic = { data: new Uint8ClampedArray(b.buffer, b.byteOffset, b.length), width: W, height: H }, c = t.lines.map(l => ({ x: l[0][0] / W, y: l[0][1] / H }))
  const f = exactly(pic, net), o = Math.max(...t.bow) > 2.5 ? R.bowed : R.flat; o.n++
  if (!f) { console.log(t.k, 'nothing'); continue }
  const q = f.quad, n = borderNear(pic, q, net), B = bends(pic, q, n.part, n.border)
  for (const p of c) o.corner.push(Math.min(...q.map(z => Math.hypot((z.x - p.x) * W, (z.y - p.y) * H))))
  const s = [], e = []
  q.forEach((a, i) => { const z = q[(i + 1) % 4]; for (let f = .1; f < .95; f += .1) { const p = { x: (a.x + (z.x - a.x) * f) * W, y: (a.y + (z.y - a.y) * f) * H }, d = B[i]?.(f); s.push(Math.min(...t.lines.map(l => far(p, l)))); e.push(Math.min(...t.lines.map(l => far(d ? { x: p.x + d.x * W, y: p.y + d.y * H } : p, l)))) } })
  o.straight.push(...s); o.bent.push(...e)
  if (process.argv[4]) console.log(t.k, 'bow', t.bow.map(v => v.toFixed(0)).join(' '), 'taken', B.map(b => b ? 1 : 0).join(''), 'corner', Math.max(...o.corner.slice(-4)).toFixed(1), 'straight', Math.max(...s).toFixed(1), 'bent', Math.max(...e).toFixed(1), 'sure', f.sure.toFixed(2))
}
for (const [k, o] of Object.entries(R)) console.log(k, o.n, 'corner', med(o.corner).toFixed(2), p90(o.corner).toFixed(2), '| border, straight', med(o.straight).toFixed(2), p90(o.straight).toFixed(2), '| bent', med(o.bent).toFixed(2), p90(o.bent).toFixed(2))
