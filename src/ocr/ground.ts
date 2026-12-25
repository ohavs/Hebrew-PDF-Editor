import type { Picture } from '../scan/edges'

/** A place on a page that is not as its paper is, and all of one colour: behind the head of a table, or a drawing's own. In dots. A page that lies a little turned has its places so too: `slant` is how much further down it is for each dot to the right, and `y0` and `y1` are those of its middle. */
export interface Ground { x0: number; y0: number; x1: number; y1: number; slant: number; color: number[]; /** How much of it has the colour, and is not something in it */ full: number }

const apart = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))
const toneAt = (d: Uint8ClampedArray, i: number) => (d[i] * 77 + d[i + 1] * 151 + d[i + 2] * 28) >> 8

/** The colour of the paper: the light one that most of the page has */
export function paperOf({ data }: Picture): { tone: number; color: number[] } {
  const bins = new Uint32Array(256), color = [0, 0, 0]
  for (let i = 0; i < data.length; i += 16) bins[toneAt(data, i)]++
  let tone = 255, n = 0
  for (let t = 254; t > 90; t--) if (bins[t] + bins[t - 1] > bins[tone] + bins[tone - 1]) tone = t
  for (let i = 0; i < data.length; i += 28) if (Math.abs(toneAt(data, i) - tone) < 4) { n++; for (let c = 0; c < 3; c++) color[c] += data[i + c] }
  return { tone, color: color.map(c => c / Math.max(1, n)) }
}

/** A line that is drawn down through a colour does not make two of it. */
function joined(all: Ground[], g: Ground, k: number) {
  const dark = Math.max(...g.color) < 130, like = dark ? 44 : 22, far = (dark ? 9 : 5) * k, off = (o: Ground) => ((o.x0 + o.x1) - (g.x0 + g.x1)) / 2 * (Math.abs(o.slant) > Math.abs(g.slant) ? o.slant : g.slant), o = all.find(o => Math.abs(o.y0 - g.y0 - off(o)) < 2 * k && Math.abs(o.y1 - g.y1 - off(o)) < 2 * k && g.x0 < o.x1 + far && o.x0 < g.x1 + far && apart(o.color, g.color) < like)
  if (!o) { all.push(g); return }
  const a = o.x1 - o.x0, b = g.x1 - g.x0, slant = a > b ? o.slant : g.slant, move = ((Math.min(o.x0, g.x0) + Math.max(o.x1, g.x1)) - (o.x0 + o.x1)) / 2 * slant, y0 = Math.min(o.y0, g.y0 + off(o)) + move, y1 = Math.max(o.y1, g.y1 + off(o)) + move
  Object.assign(o, { x0: Math.min(o.x0, g.x0), x1: Math.max(o.x1, g.x1), y0: Math.round(y0), y1: Math.round(y1), slant, color: o.color.map((c, i) => (c * a + g.color[i] * b) / (a + b)), full: (o.full * a + g.full * b) / (a + b) })
}

/** `k`: how many dots there are to a point. */
export function groundsOf(picture: Picture, k: number, white = paperOf(picture).color): Ground[] {
  const { data, width: W, height: H } = picture, B = Math.max(4, Math.round(3 * k)), bw = Math.ceil(W / B), bh = Math.ceil(H / B), ground = new Float32Array(bw * bh * 3), rough = new Uint8Array(bw * bh), out: Ground[] = []
  // The middle colour of each block of the page: letters take less than half of it
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let odd = 0, all = 0
    const y1 = Math.min(H, by * B + B), x1 = Math.min(W, bx * B + B), b = by * bw + bx
    for (let y = by * B; y < y1; y += 2) for (let x = bx * B; x < x1; x++) { const i = (y * W + x) * 4; all++; if (Math.abs(data[i] - white[0]) >= 11 || Math.abs(data[i + 1] - white[1]) >= 11 || Math.abs(data[i + 2] - white[2]) >= 11) odd++ }
    if (odd < all * 0.4) { ground.set(white, b * 3); continue }
    const of: number[][] = [[], [], []]
    for (let y = by * B; y < y1; y += 2) for (let x = bx * B; x < x1; x++) { const i = (y * W + x) * 4; of[0].push(data[i]); of[1].push(data[i + 1]); of[2].push(data[i + 2]) }
    const n = of[0].length >> 1
    for (let c = 0; c < 3; c++) { of[c].sort((a, b) => a - b); ground[b * 3 + c] = of[c][n] }
    rough[b] = of[1][Math.floor(n * 1.7)] - of[1][Math.floor(n * 0.3)] > 40 ? 1 : 0
  }
  const at = (b: number) => [ground[b * 3], ground[b * 3 + 1], ground[b * 3 + 2]], took = new Uint8Array(bw * bh)
  // Not from its edge, where it is half paper
  const within = (b: number) => { const x = b % bw, y = b / bw | 0, c = at(b), step = apart(c, white) > 120 ? 16 : 9; return x > 0 && y > 0 && x < bw - 1 && y < bh - 1 && [b - 1, b + 1, b - bw, b + bw].every(n => apart(at(n), c) < step) }
  for (let b = 0; b < took.length; b++) {
    if (took[b] || apart(at(b), white) < 11 || !within(b)) continue
    // The light of a photograph is not the same everywhere, and on a dark colour it is seen the most
    const own = [b], first = at(b), sum = [0, 0, 0], dark = apart(first, white) > 120, step = dark ? 16 : 9, like = [...first]
    let x0 = bw, x1 = 0, y0 = bh, y1 = 0
    took[b] = 1
    for (let i = 0; i < own.length; i++) {
      const x = own[i] % bw, y = own[i] / bw | 0, here = at(own[i])
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      for (let c = 0; c < 3; c++) { sum[c] += here[c]; like[c] = sum[c] / (i + 1) }
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const n = ny * bw + nx; if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && !took[n] && apart(at(n), white) >= 11 && apart(at(n), like) < (dark ? apart(at(n), white) > 120 ? 70 : 34 : 13) && (apart(at(n), here) < step || apart(at(n), like) < step + 3)) { took[n] = 1; own.push(n) } }
    }
    if (own.length < 8 || (x1 - x0 + 1) * B < 8 * k || (y1 - y0 + 1) * B < 7 * k) continue
    // A box from one side to the other, whatever is written or drawn in it
    let cols = x1 - x0 + 1, from = new Int32Array(cols).fill(bh), to = new Int32Array(cols).fill(-1)
    const color = sum.map(s => s / own.length), middle = (n: number[]) => n.sort((a, b) => a - b)[n.length >> 1]
    for (const o of own) { const x = o % bw - x0, y = o / bw | 0; from[x] = Math.min(from[x], y); to[x] = Math.max(to[x], y) }
    // Where it is much lower at its sides than elsewhere, that is what the light left of the colour beside it
    const tall = (x: number) => Math.max(0, to[x] - from[x] + 1), usual = middle(Array.from(from, (_, x) => tall(x)))
    let a = 0, z = cols - 1
    while (a < cols * 0.4 && tall(a) < usual * 0.65) a++
    while (z > cols * 0.6 && tall(z) < usual * 0.65) z--
    // Something round gets lower little by little
    if (z - a + 1 < cols && (!a || tall(a) - tall(a - 1) >= usual * 0.2) && (z === cols - 1 || tall(z) - tall(z + 1) >= usual * 0.2)) { from = from.slice(a, z + 1); to = to.slice(a, z + 1); x0 += a; x1 -= cols - 1 - z; cols = z - a + 1 }
    const mids = Array.from(from, (f, i) => to[i] < 0 ? NaN : (f + to[i]) / 2), part = Math.max(1, cols >> 2), side = (all: number[]) => middle(all.filter(v => !Number.isNaN(v))), lean = cols < 16 ? 0 : (side(mids.slice(-part)) - side(mids.slice(0, part))) / (cols - part), slant = Math.abs(lean) < 0.03 ? lean : 0
    const off = (x: number) => Math.round((x - (cols - 1) / 2) * slant)
    y0 = bh; y1 = 0
    for (let x = 0; x < cols; x++) if (to[x] >= 0) { y0 = Math.min(y0, from[x] - off(x)); y1 = Math.max(y1, to[x] - off(x)) }
    const room = cols * (y1 - y0 + 1)
    // One that is low and lies a little turned has steps along its edges
    const all = [...from.keys()].filter(x => to[x] >= 0), top = middle(all.map(x => from[x] - off(x))), low = middle(all.map(x => to[x] - off(x))), even = all.filter(x => Math.abs(from[x] - off(x) - top) < 2 && Math.abs(to[x] - off(x) - low) < 2).length
    if (from.reduce((n, f, i) => n + Math.max(0, to[i] - f + 1), 0) < room * 0.88 && even < cols * 0.88 || own.length < room * 0.2) continue
    if (own.reduce((n, o) => n + (apart(at(o), color) < (dark ? 60 : 14) ? 1 : 0), 0) < own.length * 0.85 || own.reduce((n, o) => n + rough[o], 0) > own.length * 0.6) continue
    // Along its edges it is mixed with the paper: that is no colour of its own, and does not belong to what is beside it
    for (let x = 0; x < cols; x++) for (const y of [y0 - 1, y0, y1, y1 + 1]) { const by = y + off(x); if (by >= 0 && by < bh) took[by * bw + x0 + x] = 1 }
    // Its edges, to the dot: where the colour begins along most of each side
    const near = Math.max(12, apart(color, white) * 0.6), is = (x: number, y: number) => { const i = (y * W + x) * 4, here = [data[i], data[i + 1], data[i + 2]], off = apart(here, color); return off < near && off < apart(here, white) }
    const edge = (fixed: number, by: number, from: number, to: number, down: boolean) => { let p = fixed; for (let n = 0; n < B * 2; n++, p += by) { let on = 0; for (let j = 1; j < 24; j++) { const q = Math.round(from + (to - from) * j / 24), x = Math.min(W - 1, Math.max(0, down ? q : p)), y = Math.min(H - 1, Math.max(0, Math.round((down ? p : q) + (x - mid) * slant))); if (is(x, y)) on++ } if (on > 13) return p } return fixed }
    const mid = (x0 + x1 + 1) * B / 2, X0 = x0 * B, X1 = Math.min(W, (x1 + 1) * B) - 1, Y0 = y0 * B, Y1 = Math.min(H, (y1 + 1) * B) - 1
    joined(out, { x0: edge(X0 - B, 1, Y0 + 2, Y1 - 2, false), x1: edge(X1 + B, -1, Y0 + 2, Y1 - 2, false) + 1, y0: edge(Y0 - B, 1, X0 + 2, X1 - 2, true), y1: edge(Y1 + B, -1, X0 + 2, X1 - 2, true) + 1, slant, color, full: own.length / room }, k)
  }
  // Thick letters part a low head in two, and light makes its sides unlike each other. Where it is as dark between them it is one
  const tone = (x: number, y: number) => { const i = (Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, x)) * 4; return apart([data[i], data[i + 1], data[i + 2]], white) > 110 }
  for (let i = 0; i < out.length; i++) for (let j = out.length - 1; j >= 0; j--) {
    const a = out[i], b = out[j], x0 = a.x1, x1 = b.x0
    if (i === j || x1 < x0 || x1 - x0 > 160 * k || a.y1 - a.y0 > 45 * k || Math.min(apart(a.color, white), apart(b.color, white)) < 120 || Math.abs(a.y0 - b.y0) > 3 * k || Math.abs(a.y1 - b.y1) > 3 * k) continue
    let on = 0, all = 0
    for (let x = x0; x <= x1; x += 2) for (let y = Math.max(a.y0, b.y0) + 2; y < Math.min(a.y1, b.y1) - 2; y += 2) { all++; if (tone(x, y)) on++ }
    if (on < all * 0.55) continue
    const p = a.x1 - a.x0, q = b.x1 - b.x0
    Object.assign(a, { x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), slant: p > q ? a.slant : b.slant, color: a.color.map((c, n) => (c * p + b.color[n] * q) / (p + q)), full: (a.full * p + b.full * q) / (p + q) })
    out.splice(j, 1); i = -1; break
  }
  return out
}

/** The picture with everything written dark on light: white letters on a dark ground are often not read at all. */
export function evened(picture: Picture, k: number): Picture {
  const { tone: paper, color } = paperOf(picture), tone = (c: number[]) => (c[0] * 77 + c[1] * 151 + c[2] * 28) / 256, dark = groundsOf(picture, k, color).filter(g => tone(g.color) < paper * 0.62 && g.full > 0.45)
  if (!dark.length) return picture
  const { width: W, height: H } = picture, data = picture.data.slice()
  for (const g of dark) {
    const e = Math.ceil(k * 0.7), X0 = Math.max(0, g.x0 - e), X1 = Math.min(W, g.x1 + e), T = Math.ceil(9 * k), cols = Math.max(1, Math.ceil((X1 - X0) / T)), light: number[] = []
    // In a photograph it is not everywhere as dark: how dark it is, from side to side
    const darks = Array.from({ length: cols }, (_, c) => { const of: number[] = []; for (let x = X0 + c * T; x < Math.min(X1, X0 + c * T + T); x += 2) for (let down = Math.round((x - (g.x0 + g.x1) / 2) * g.slant), y = Math.max(0, g.y0 + down + e); y < Math.min(H, g.y1 + down - e); y += 2) of.push(toneAt(data, (y * W + x) * 4)); of.sort((a, b) => a - b); light.push(of[Math.floor(of.length * 0.99)] ?? 255); return of[of.length >> 1] ?? tone(g.color) })
    const own = Array.from(darks, (_, c) => { const n = darks.slice(Math.max(0, c - 1), c + 2).sort((a, b) => a - b); return n[n.length >> 1] }), top = Math.max(tone(g.color) + 60, [...light].sort((a, b) => a - b)[Math.floor(light.length * 0.8)])
    for (let x = X0; x < X1; x++) for (let at = Math.min(cols - 1, Math.max(0, (x - X0) / T - 0.5)), a = at | 0, from = own[a] + (own[Math.min(cols - 1, a + 1)] - own[a]) * (at - a), down = Math.round((x - (g.x0 + g.x1) / 2) * g.slant), y0 = g.y0 + down, y1 = g.y1 + down, y = Math.max(0, y0 - e); y < Math.min(H, y1 + e); y++) {
      // Where the colour ends there is only its edge
      const i = (y * W + x) * 4, rim = x < g.x0 + e || x >= g.x1 - e || y < y0 + e || y >= y1 - e, off = rim ? 0 : Math.min(1, Math.max(0, toneAt(data, i) - from) / (top - from))
      data[i] = data[i + 1] = data[i + 2] = Math.round(paper * (1 - off))
    }
  }
  return { data, width: W, height: H }
}
/** About how many dots there are to a point of a page, when only its picture is known */
export const dotsOf = ({ width, height }: { width: number; height: number }) => Math.max(1, Math.min(6, Math.sqrt(width * height / 500990)))
