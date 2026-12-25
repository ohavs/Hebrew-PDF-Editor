import { evened, groundsOf } from '../ocr/ground'
import { withoutRules, type Rule } from '../ocr/rules'
import type { Rect } from '../store/types'
import type { Bar, Fill } from './drawn'
import { apart, heavy, hexOf, inkOf, type Sheet, type Style, type Word } from './strokes'

const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]
const lies = (r: { x0: number; x1: number; y0: number; y1: number }) => r.x1 - r.x0 >= r.y1 - r.y0
const inside = (a: Rect, b: Rect) => { const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x), h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y); return w > 0 && h > 0 ? w * h / (a.width * a.height) : 0 }
const beside = (a: Rect, b: Rect) => a.x < b.x + b.width + 5 && b.x < a.x + a.width + 5 && a.y < b.y + b.height + 5 && b.y < a.y + a.height + 5
/** Whether something is written on it */
const written = (f: Rect, words: Word[]) => words.some(({ run: r }) => { const x = r.x + r.width / 2, y = r.baseline - (r.size ?? 10) * 0.3; return x > f.x && x < f.x + f.width && y > f.y && y < f.y + f.height })

/** The colours that words are written on, and the pictures that have one of their own. */
export function coloursUnder({ left, W, H, k, white }: Sheet, words: Word[]): { fills: Fill[]; pictures: Rect[] } {
  const fills: Fill[] = [], pictures: Rect[] = []
  for (const g of groundsOf({ data: left, width: W, height: H }, k, white)) {
    const rect = { x: g.x0 / k, y: g.y0 / k, width: (g.x1 - g.x0) / k, height: (g.y1 - g.y0) / k }
    // An edge of the page that the light did not reach
    if (apart(g.color, white) < 40 && rect.width * rect.height < W * H / k / k * 0.12 && (g.x0 < 3 * k || g.x1 > W - 3 * k || g.y0 < 3 * k || g.y1 > H - 3 * k)) continue
    // With something in it that is not words it is a picture
    if (g.full < 0.82 && !written(rect, words)) pictures.push(rect)
    else if (g.full > 0.5) fills.push({ rect, color: hexOf(g.color.map((c, i) => c + 255 - white[i])) })
  }
  return { fills, pictures }
}

/** The lines that are drawn: the long ones, and where the words are taken away the short ones too. */
export function barsOn({ data, W, H, k, white }: Sheet, words: Word[], fills: Fill[]): Bar[] {
  const { picture: { data: blank }, rules } = withoutRules(evened({ data, width: W, height: H }, k))
  for (const w of words) for (let y = Math.max(0, w.y0 - 1, Math.round(w.run.baseline * k) - w.top - 3); y < Math.min(H, Math.round(w.run.baseline * k) + Math.max(2, w.foot)); y++) for (let x = Math.max(0, w.x0 - 2); x < Math.min(W, w.x1 + 2); x++) blank.set(white, (y * W + x) * 4)
  const near = Math.ceil(1.4 * k), rim = 5 * k, short = withoutRules({ data: blank, width: W, height: H }, 0.011).rules.filter(r => !rules.some(o => r.x0 <= o.x1 + near && r.x1 >= o.x0 - near && r.y0 <= o.y1 + near && r.y1 >= o.y0 - near && lies(r) === lies(o)))
  // What runs along the edge of the page is the edge of the paper
  const atEdge = (r: Rule) => lies(r) ? r.y1 < rim || r.y0 > H - rim : r.x1 < rim || r.x0 > W - rim
  // The feet of digits that stand close to each other are no line
  const inWord = (r: Rule) => lies(r) && words.some(w => { const s = w.run.size ?? 10, y = (r.y0 + r.y1) / 2 / k - w.run.baseline; return r.x0 > w.x0 - 4 && r.x1 < w.x1 + 4 && y > -s * 0.85 && (y < s * 0.06 && (y > -s * 0.12 || y < -s * 0.45) || y < s * 0.2 && r.x1 - r.x0 < (w.x1 - w.x0) * 0.8) })
  const bars = [...rules, ...short].filter(r => !atEdge(r) && !inWord(r)).map((r): Bar => {
    const long = lies(r), x = (r.x0 + r.x1 + 1) / 2 / k, y = (r.y0 + r.y1 + 1) / 2 / k, on = fills.find(f => x > f.rect.x + 1 && x < f.rect.x + f.rect.width - 1 && y > f.rect.y + 1 && y < f.rect.y + f.rect.height - 1), ground = on ? [1, 3, 5].map((i, c) => parseInt(on.color.slice(i, i + 2), 16) - 255 + white[c]) : white, sum = [0, 0, 0], n = 60, thickness: number[] = []
    // The dots along it that are the least like what is around it tell its colour
    for (let i = 0; i < n; i++) {
      const at = (i + 0.5) / n
      let best = 0, most = -1, all = 0
      for (let d = -1; d <= (long ? r.y1 - r.y0 : r.x1 - r.x0) + 1; d++) {
        const px = Math.min(W - 1, Math.max(0, Math.round(long ? r.x0 + (r.x1 - r.x0) * at : r.x0 + d))), py = Math.min(H - 1, Math.max(0, Math.round(long ? r.y0 + d : r.y0 + (r.y1 - r.y0) * at))), j = (py * W + px) * 4, off = apart([data[j], data[j + 1], data[j + 2]], ground)
        all += off
        if (off > most) { most = off; best = j }
      }
      thickness.push(all / Math.max(20, most))
      for (let c = 0; c < 3; c++) sum[c] += data[best + c] / n
    }
    const thick = Math.max(0.4, middle(thickness) / k)
    return { ...long ? { x0: r.x0 / k, x1: (r.x1 + 1) / k, y0: y - thick / 2, y1: y + thick / 2 } : { x0: x - thick / 2, x1: x + thick / 2, y0: r.y0 / k, y1: (r.y1 + 1) / k }, thick: Math.round(thick * 4) / 4 || 0.25, color: inkOf(sum) }
  })
  // A line between two columns goes on through the colour of their head, lighter than it or darker, and is hardly seen there
  const tone = (x: number, y: number) => { const i = (y * W + x) * 4; return (data[i] * 77 + data[i + 1] * 151 + data[i + 2] * 28) >> 8 }, aside = Math.round(2.5 * k)
  for (const { rect: f } of fills) {
    const missing: Bar[] = []
    for (const b of bars.filter(b => !lies(b) && b.y1 - b.y0 > 12 && (b.y0 > f.y + f.height - 4 && b.y0 < f.y + f.height + 90 || b.y1 < f.y + 4 && b.y1 > f.y - 90))) {
      const at = (b.x0 + b.x1) / 2, y0 = Math.round((f.y + 2) * k), y1 = Math.round((f.y + f.height - 2) * k)
      if (at < f.x + 6 || at > f.x + f.width - 6 || bars.some(o => !lies(o) && Math.abs((o.x0 + o.x1) / 2 - at) < 4 && o.y0 < f.y + f.height * 0.4 && o.y1 > f.y + f.height * 0.6) || words.some(w => w.x0 < (at + 0.5) * k && w.x1 > (at - 0.5) * k && w.run.baseline > f.y && w.run.baseline < f.y + f.height)) continue
      let best = 0, where = at
      for (let x = Math.max(aside, Math.round((at - 2.5) * k)); x <= Math.min(W - 1 - aside, (at + 2.5) * k); x++) {
        let up = 0, down = 0
        for (let y = y0; y < y1; y++) { const d = tone(x, y) * 2 - tone(x - aside, y) - tone(x + aside, y); if (d > 16) up++; else if (d < -16) down++ }
        if (Math.max(up, down) > best) { best = Math.max(up, down); where = x / k }
      }
      const through = { x0: where - b.thick / 2, x1: where + b.thick / 2, y0: f.y, y1: f.y + f.height, thick: b.thick, color: b.color }
      if (best > (y1 - y0) * 0.6) bars.push(through); else missing.push({ ...through, x0: b.x0, x1: b.x1 })
    }
    // Where most of them were seen, one that was not is between two words too
    const on = words.filter(w => w.run.baseline > f.y && w.run.baseline < f.y + f.height), stops = bars.filter(b => !lies(b) && b.y0 < f.y + f.height * 0.4 && b.y1 > f.y + f.height * 0.6).map(b => (b.x0 + b.x1) / 2).concat(f.x, f.x + f.width)
    if (stops.length - 2 >= missing.length * 2) for (const b of missing) {
      const at = (b.x0 + b.x1) / 2, from = Math.max(...stops.filter(s => s < at - 3)), to = Math.min(...stops.filter(s => s > at + 3)), some = (a: number, z: number) => on.some(w => w.x0 > (a - 1) * k && w.x1 < (z + 1) * k)
      if (some(from, at) && some(at, to)) { bars.push(b); stops.push(at) }
    }
  }
  // Where a colour of a table ends there was a line, and nobody can tell the two apart
  for (const { rect: f, color } of fills) {
    const x1 = f.x + f.width, y1 = f.y + f.height
    if (!bars.some(b => b.x0 < x1 + 3 && b.x1 > f.x - 3 && b.y0 < y1 + 3 && b.y1 > f.y - 3)) continue
    const edges: Bar[] = [f.y, y1].map(y => ({ x0: f.x, x1, y0: y - 0.25, y1: y + 0.25, thick: 0.5, color }))
    edges.push(...[f.x, x1].map(x => ({ x0: x - 0.25, x1: x + 0.25, y0: f.y, y1, thick: 0.5, color })))
    for (const e of edges) if (!bars.some(b => lies(b) === lies(e) && (lies(e) ? Math.abs((b.y0 + b.y1) / 2 - e.y0) < 2.5 && b.x0 < e.x0 + 4 && b.x1 > e.x1 - 4 : Math.abs((b.x0 + b.x1) / 2 - e.x0) < 2.5 && b.y0 < e.y0 + 4 && b.y1 > e.y1 - 4))) bars.push(e)
  }
  return bars
}

/** The ink that is not of words and not of lines is of pictures. Colours that are a piece of one are taken out of `fills`. `gone`: what was read in a picture, and is a part of it. */
export function picturesOn({ left, W, H, k, white }: Sheet, words: Word[], { size }: Style, bars: Bar[], fills: Fill[], known: Rect[]): { art: Rect[]; gone: Set<Word> } {
  const held = new Uint8Array(W * H), hold = (x0: number, y0: number, x1: number, y1: number) => { for (let y = Math.max(0, Math.round(y0)); y < Math.min(H, y1); y++) held.fill(1, y * W + Math.max(0, Math.round(x0)), y * W + Math.min(W, Math.max(0, Math.round(x1)))) }, sizeOf = (w: Word) => size.get(w.line)!
  for (const w of words) hold(w.x0 - 3, (w.run.baseline - sizeOf(w) * 0.95) * k, w.x1 + 3, (w.run.baseline + sizeOf(w) * 0.34) * k)
  for (const b of bars) hold(b.x0 * k - 3, b.y0 * k - 3, b.x1 * k + 3, b.y1 * k + 3)
  for (const a of known) hold((a.x - 2) * k, (a.y - 2) * k, (a.x + a.width + 2) * k, (a.y + a.height + 2) * k)
  // The edge of a colour is neither it nor the paper
  for (const { rect: f } of fills) { const x0 = f.x, x1 = f.x + f.width, y0 = f.y, y1 = f.y + f.height; for (const [a, b, c, d] of [[x0, y0, x1, y0], [x0, y1, x1, y1], [x0, y0, x0, y1], [x1, y0, x1, y1]]) hold((a - 2) * k, (b - 2) * k, (c + 2) * k, (d + 2) * k) }

  const G = Math.max(2, Math.round(k)), gw = Math.ceil(W / G), gh = Math.ceil(H / G), spots = new Uint8Array(gw * gh), faint = new Float32Array(gw * gh), grounds = fills.map(f => ({ rect: f.rect, color: [1, 3, 5].map((i, c) => parseInt(f.color.slice(i, i + 2), 16) - 255 + white[c]), /* Its shades are no drawing */ least: written(f.rect, words) ? 110 : 42 }))
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const px = gx * G / k, py = gy * G / k, own = grounds.find(({ rect: f }) => px > f.x - 1.5 && px < f.x + f.width + 1.5 && py > f.y - 1.5 && py < f.y + f.height + 1.5), ground = own?.color ?? white, least = own?.least ?? 42
    let n = 0, off = 0
    for (let y = gy * G; y < Math.min(H, gy * G + G); y++) for (let x = gx * G; x < Math.min(W, gx * G + G); x++) if (!held[y * W + x]) { const i = (y * W + x) * 4; const d = apart([left[i], left[i + 1], left[i + 2]], ground); if (d > least) { n++; off += d } }
    if (n > G * G * 0.3) { spots[gy * gw + gx] = 1; faint[gy * gw + gx] = off / n }
  }
  const usual = heavy(words.map(w => [sizeOf(w), w.letters])) ?? 11, far = Math.max(1, Math.round(usual * 0.45 * k / G)), solid: Array<{ rect: Rect; ink: number; pale: boolean }> = [], art = [...known]
  for (let s = 0; s < spots.length; s++) {
    if (!spots[s]) continue
    const own = [s]
    let x0 = gw, x1 = 0, y0 = gh, y1 = 0
    spots[s] = 0
    for (let i = 0; i < own.length; i++) {
      const x = own[i] % gw, y = own[i] / gw | 0
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1)
      for (let ny = Math.max(0, y - far); ny <= Math.min(gh - 1, y + far); ny++) for (let nx = Math.max(0, x - far); nx <= Math.min(gw - 1, x + far); nx++) { const n = ny * gw + nx; if (spots[n]) { spots[n] = 0; own.push(n) } }
    }
    const rect = { x: x0 * G / k, y: y0 * G / k, width: (x1 - x0) * G / k, height: (y1 - y0) * G / k }, ink = own.length * G * G / k / k, long = Math.max(rect.width, rect.height)
    // A corner that the light did not reach
    if ((x0 < 3 || x1 > gw - 4) && (y0 < 3 || y1 > gh - 4) && own.reduce((n, o) => n + faint[o], 0) / own.length < 110) continue
    // Specks are of the paper. A round one beside the beginning of a line is its mark
    if (long < usual * 0.75) {
      const y = rect.y + rect.height / 2
      if (Math.abs(rect.width - rect.height) < 1.6 && ink > rect.width * rect.height * 0.55 && long > usual * 0.12 && words.some(w => { const d = y - w.run.baseline, z = sizeOf(w), gap = Math.max(w.run.x - rect.x - rect.width, rect.x - w.run.x - w.run.width); return d < -z * 0.12 && d > -z * 0.55 && gap > z * 0.2 && gap < z * 3 })) art.push(rect)
    } else if (ink > usual * 0.8 && Math.min(rect.width, rect.height) > 1.6 && !(rect.x < 2 && rect.height > H / k * 0.3)) {
      // Without an edge anywhere it is a shadow or a stain, and what is thin as dust is dust
      let sharp = 0
      for (let y = y0 * G; y < Math.min(H - 1, y1 * G); y++) for (let x = x0 * G; x < Math.min(W - 1, x1 * G); x++) { const i = (y * W + x) * 4; if (Math.abs(left[i + 1] - left[i + 5]) > 30 || Math.abs(left[i + 1] - left[i + W * 4 + 1]) > 30) sharp++ }
      const most = Math.max(...own.map(o => faint[o])), all = (x1 - x0) * (y1 - y0) * G * G
      solid.push({ rect, ink, pale: most < 66 || most < 100 && (sharp < all * 0.005 || own.length < (x1 - x0) * (y1 - y0) * 0.08) })
    }
  }
  // A colour with no words on it, beside another or beside a drawing, is a piece of a drawing
  for (let i = fills.length - 1; i >= 0; i--) {
    const { rect: f, color } = fills[i], drawn = known.some(a => inside(f, a) > 0.9), lone = !written(f, words) && !bars.some(b => b.color !== color && b.x0 < f.x + f.width + 2 && b.x1 > f.x - 2 && b.y0 < f.y + f.height + 2 && b.y1 > f.y - 2)
    if (!drawn && (!lone || fills.some(o => written(o.rect, words) && Math.abs(o.rect.x - f.x) < 3 && Math.abs(o.rect.width - f.width) < 5))) continue
    if (!drawn) art.push(f)
    fills.splice(i, 1)
  }
  const gone = new Set<Word>()
  for (const { rect, ink, pale } of solid) {
    // Beside a drawing it is a part of it
    if (pale && ![...known, ...solid.flatMap(s => s.pale ? [] : [s.rect])].some(o => beside(o, rect))) continue
    // What is left of a colour along its edges, where the page was not quite straight
    if (ink < rect.width * rect.height * 0.25 && fills.some(({ rect: f }) => written(f, words) && rect.x > f.x - 4 && rect.y > f.y - 4 && rect.x + rect.width < f.x + f.width + 4 && rect.y + rect.height < f.y + f.height + 4)) continue
    const own = words.filter(w => inside({ x: w.run.x, y: w.run.baseline - sizeOf(w) * 0.7, width: w.run.width, height: sizeOf(w) * 0.8 }, rect) > 0.6)
    if (own.length && ink > rect.width * rect.height * 0.3 && own.reduce((n, w) => n + w.run.width * sizeOf(w), 0) < rect.width * rect.height * 0.5) own.forEach(w => gone.add(w))
    art.push(rect)
  }
  // What touches is one picture, and so are two pieces that stand near each other with nothing written between them
  for (let i = 0; i < art.length; i++) for (let j = art.length - 1; j > i; j--) {
    const a = art[i], b = art[j], x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), both = { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y }
    const level = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > Math.min(a.height, b.height) * 0.5, gap = Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width), large = Math.min(a.width, b.width, a.height, b.height) > usual * 1.5
    if (!beside(a, b) && !(large && level && gap < usual * 2.5 && !written(both, words.filter(w => !gone.has(w))) && !bars.some(l => l.x0 < both.x + both.width && l.x1 > both.x && l.y0 < both.y + both.height && l.y1 > both.y))) continue
    art[i] = both; art.splice(j, 1); j = art.length
  }
  return { art, gone }
}
