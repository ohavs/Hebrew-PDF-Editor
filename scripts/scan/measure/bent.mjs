// Sheets that are not flat: how far the border found is from the real one, on its whole length, in pixels of 1600
const LAB = (process.env.SCAN_LAB ?? 'scan-lab').replace(/\/*$/, '/')
import fs from 'node:fs'
const { sharpen, bends } = await import(new URL('../../../src/scan/edges.ts', import.meta.url).pathname), D = LAB + 'bend/', T = JSON.parse(fs.readFileSync(D + 'truth.json')), W = 1200, H = 1600
let seed = 9; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, med = a => a.sort((x, y) => x - y)[a.length >> 1], p90 = a => a.sort((x, y) => x - y)[Math.floor(a.length * .9)]
const far = (p, l) => Math.min(...l.slice(1).map((b, i) => { const a = l[i], v = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p.x - a[0]) * v[0] + (p.y - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2 + 1e-9))); return Math.hypot(p.x - a[0] - v[0] * t, p.y - a[1] - v[1] * t) }))
const R = { flat: { corner: [], straight: [], bent: [], n: 0 }, bowed: { corner: [], straight: [], bent: [], n: 0 } }; let ms = 0
for (const t of T) {
  const b = fs.readFileSync(`${D}b${t.k}.rgba`), pic = { data: new Uint8ClampedArray(b.buffer, b.byteOffset, b.length), width: W, height: H }, c = t.lines.map(l => ({ x: l[0][0] / W, y: l[0][1] / H }))
  const t0 = performance.now(), q = sharpen(pic, c.map(p => ({ x: p.x + (rnd() - .5) * .012, y: p.y + (rnd() - .5) * .012 }))), B = bends ? bends(pic, q) : [null, null, null, null]; ms += performance.now() - t0
  const k0 = { s: 0, b: 0 }
  const all = t.lines.flat(), o = Math.max(...t.bow) > 2.5 ? R.bowed : R.flat; o.n++; for (const p of c) o.corner.push(Math.min(...q.map(z => Math.hypot((z.x - p.x) * W, (z.y - p.y) * H))))
  q.forEach((a, i) => { const z = q[(i + 1) % 4]; for (let f = .1; f < .95; f += .1) { const p = { x: (a.x + (z.x - a.x) * f) * W, y: (a.y + (z.y - a.y) * f) * H }, d = B[i]?.(f); o.straight.push(Math.min(...t.lines.map(l => far(p, l)))); o.bent.push(Math.min(...t.lines.map(l => far(d ? { x: p.x + d.x * W, y: p.y + d.y * H } : p, l)))) } })
  if (process.argv[2] && Math.max(...t.bow) > 2.5) console.log(t.k, "bow", t.bow.map(v => v.toFixed(0)).join(" "), "taken", B.map(b => b ? 1 : 0).join(""), "corner", Math.max(...o.corner.slice(-4)).toFixed(1), "straight", Math.max(...o.straight.slice(-36)).toFixed(1), "bent", Math.max(...o.bent.slice(-36)).toFixed(1))
}
for (const [k, o] of Object.entries(R)) console.log(k, o.n, 'corner', med(o.corner).toFixed(2), p90(o.corner).toFixed(2), '| border, straight', med(o.straight).toFixed(2), p90(o.straight).toFixed(2), '| bent', med(o.bent).toFixed(2), p90(o.bent).toFixed(2)); console.log((ms / T.length).toFixed(0) + 'ms')
