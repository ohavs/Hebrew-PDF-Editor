import type { Picture } from './edges'

/** What the page is to look like: as it is on white paper, the same without colour, only ink, or as photographed. */
export type Look = 'color' | 'gray' | 'ink' | 'photo'
/** How a blank white sheet would look lying there: red, green and blue of every cell, 0 to 1. */
export interface Light { w: number; h: number; rgb: Float32Array }

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Cells along the longer side: finer than the edge of a shadow, wider than a stroke of a letter */
const CELLS = 144
/** How far from the edge of a shadow the guess may be wrong about where it is, in cells */
const NEAR = 4

/**
 * The light on the page. `guess` is what the second network makes of it, on a grid
 * of `g`: it can tell a shadow from something dark that is printed, but not where
 * exactly the shadow ends. That is read from the paper itself, wherever what is
 * seen agrees with the guess, and carried on from there to where it does not.
 */
export function lightOn(pic: Picture, guess: { rgb: [Float32Array, Float32Array, Float32Array]; g: number }): Light {
  const { data, width: W, height: H } = pic, k = CELLS / Math.max(W, H), w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)), rgb = new Float32Array(w * h * 3), G = guess.g
  const seen = new Float32Array(w * h * 3), sure = new Float32Array(w * h), edge = new Float32Array(w * h), bins = new Uint32Array(256)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = Math.min(G - 1.001, Math.max(0, (x + .5) / w * G - .5)), v = Math.min(G - 1.001, Math.max(0, (y + .5) / h * G - .5)), i = u | 0, j = v | 0, a = u - i, b = v - j, z = j * G + i
    for (let n = 0; n < 3; n++) { const m = guess.rgb[n]; rgb[(y * w + x) * 3 + n] = Math.max(.03, (m[z] * (1 - a) + m[z + 1] * a) * (1 - b) + (m[z + G] * (1 - a) + m[z + G + 1] * a) * b) }
  }
  const level = (i: number) => rgb[i * 3] * .3 + rgb[i * 3 + 1] * .59 + rgb[i * 3 + 2] * .11
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (y * w + x) * 3
    // Beside the edge of a shadow it may be anything from the light outside it to the dark inside
    let least = 9, most = 0
    for (let j = Math.max(0, y - NEAR); j <= Math.min(h - 1, y + NEAR); j += 2) for (let i = Math.max(0, x - NEAR); i <= Math.min(w - 1, x + NEAR); i += 2) { const l = level(j * w + i); least = Math.min(least, l); most = Math.max(most, l) }
    const here = level(y * w + x)
    least = Math.min(1, least / here); most = Math.max(1, most / here)
    edge[y * w + x] = smooth(.12, .35, 1 - least / most)
    // The lighter part of what is in the cell is paper, if there is any in it
    const x0 = Math.floor(x * W / w), x1 = Math.floor((x + 1) * W / w), y0 = Math.floor(y * H / h), y1 = Math.floor((y + 1) * H / h)
    bins.fill(0)
    for (let q = y0; q < y1; q++) for (let p = x0; p < x1; p++) { const s = (q * W + p) * 4; bins[(data[s] * 77 + data[s + 1] * 150 + data[s + 2] * 29) >> 8]++ }
    const all = (x1 - x0) * (y1 - y0)
    let from = 255, over = 0, r = 0, g = 0, l = 0, count = 0
    while (from > 0 && over + bins[from] < all * .4) over += bins[from--]
    for (let q = y0; q < y1; q++) for (let p = x0; p < x1; p++) { const s = (q * W + p) * 4; if ((data[s] * 77 + data[s + 1] * 150 + data[s + 2] * 29) >> 8 >= from) { r += data[s]; g += data[s + 1]; l += data[s + 2]; count++ } }
    const cell = [r, g, l].map(v => v / Math.max(1, count) / 255), ratio = cell.map((v, n) => v / rgb[at + n]), mean = (ratio[0] + ratio[1] + ratio[2]) / 3, tint = (Math.max(...ratio) - Math.min(...ratio)) / Math.max(1, mean)
    sure[y * w + x] = (1 - smooth(.14, .3, Math.max(least - mean, mean - most))) * (1 - smooth(.1, .22, tint)) + 1e-4
    ratio.forEach((v, n) => { seen[at + n] = Math.min(Math.max(1.6, most * 1.2), Math.max(Math.min(.6, least * .8), v)) })
  }
  // What the paper says against the guess, spread to the cells that say nothing: first near, then further
  let left = Float32Array.from(sure, s => s), fixed = Float32Array.from(seen, (v, i) => v * sure[(i / 3) | 0])
  const settle = new Float32Array(w * h * 3), done = new Float32Array(w * h)
  for (const reach of [0, 1, 3, 8, 24, 64]) {
    for (const across of [true, false]) {
      const l2 = new Float32Array(w * h), f2 = new Float32Array(w * h * 3), n1 = across ? w : h, n2 = across ? h : w, s1 = across ? 1 : w, s2 = across ? w : 1
      for (let q = 0; q < n2; q++) {
        let sl = 0
        const sf = [0, 0, 0], put = (p: number, by: number) => { if (p < 0 || p >= n1) return; const i = q * s2 + p * s1; sl += left[i] * by; for (let n = 0; n < 3; n++) sf[n] += fixed[i * 3 + n] * by }
        for (let p = -reach; p < n1; p++) { put(p + reach, 1); put(p - reach - 1, -1); if (p >= 0) { const i = q * s2 + p * s1; l2[i] = Math.max(0, sl) / (2 * reach + 1); for (let n = 0; n < 3; n++) f2[i * 3 + n] = Math.max(0, sf[n]) / (2 * reach + 1) } }
      }
      left = l2
      fixed = f2
    }
    for (let i = 0; i < w * h; i++) {
      const take = (1 - done[i]) * smooth(.05, .5, left[i]) * (reach ? 1 : edge[i])
      if (take > 0) for (let n = 0; n < 3; n++) settle[i * 3 + n] += take * fixed[i * 3 + n] / left[i]
      done[i] += take
    }
  }
  for (let i = 0; i < w * h; i++) for (let n = 0; n < 3; n++) rgb[i * 3 + n] = Math.min(1.1, rgb[i * 3 + n] * (settle[i * 3 + n] + (1 - done[i])))
  return edge.some(v => v > 0) ? finer(pic, { w, h, rgb }, edge) : { w, h, rgb }
}

/**
 * The edge of a shadow can be as sharp as print. There the light is read again from
 * the paper, on cells of a few dots: whatever is dark and narrower than a window is
 * filled with what is around it, which takes letters out and leaves an edge where it is.
 */
function finer({ data, width: W, height: H }: Picture, { w, h, rgb }: Light, edge: Float32Array): Light {
  const C = Math.max(1, Math.round(Math.max(W, H) / 900)), R = 4, fw = Math.floor(W / C), fh = Math.floor(H / C), out = new Float32Array(fw * fh * 3), how = new Float32Array(fw * fh)
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const u = Math.min(w - 1.001, Math.max(0, (x + .5) / fw * w - .5)), v = Math.min(h - 1.001, Math.max(0, (y + .5) / fh * h - .5)), i = u | 0, j = v | 0, a = u - i, b = v - j, z = j * w + i
    const mix = (m: Float32Array, k: number, n: number) => (m[z * k + n] * (1 - a) + m[(z + 1) * k + n] * a) * (1 - b) + (m[(z + w) * k + n] * (1 - a) + m[(z + w + 1) * k + n] * a) * b
    for (let n = 0; n < 3; n++) out[(y * fw + x) * 3 + n] = mix(rgb, 3, n)
    how[y * fw + x] = mix(edge, 1, 0)
  }
  /** The most (or the least) of the R cells to each side, along the rows or down them */
  const most = (m: Float32Array, across: boolean, sign: number) => {
    const r = new Float32Array(m.length), step = across ? 1 : fw, n = across ? fw : fh
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const i = y * fw + x, k = across ? x : y
      let v = m[i] * sign
      for (let d = Math.max(-R, -k); d <= Math.min(R, n - 1 - k); d++) v = Math.max(v, m[i + d * step] * sign)
      r[i] = v * sign
    }
    return r
  }
  const seen = [0, 1, 2].map(n => {
    let m = new Float32Array(fw * fh)
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) { let s = 0; for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) s += data[((y * C + j) * W + x * C + i) * 4 + n]; m[y * fw + x] = s / (C * C * 255) }
    for (const sign of [1, -1]) for (const across of [true, false]) m = most(m, across, sign)
    return m
  })
  const S = 5 * Math.max(1, Math.round(fw / w)), coarse = Float32Array.from({ length: fw * fh }, (_, i) => out[i * 3] * .3 + out[i * 3 + 1] * .59 + out[i * 3 + 2] * .11)
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const i = y * fw + x
    if (how[i] <= 0) continue
    // It is light only when it is between what the light is on the two sides of the edge
    const now = seen[0][i] * .3 + seen[1][i] * .59 + seen[2][i] * .11
    let low = 9, top = 0
    for (let j = -S; j <= S; j += S) for (let k = -S; k <= S; k += S) { const l = coarse[Math.min(fh - 1, Math.max(0, y + j)) * fw + Math.min(fw - 1, Math.max(0, x + k))]; low = Math.min(low, l); top = Math.max(top, l) }
    const t = how[i] * (1 - smooth(.06, .16, Math.max(1 - now / low, now / top - 1)))
    for (let n = 0; n < 3; n++) out[i * 3 + n] += (seen[n][i] - out[i * 3 + n]) * t
  }
  return { w: fw, h: fh, rgb: out }
}

/** The longer side of a page of ink: 300 dots to an inch of A4. With one bit for a dot, letters need them. */
const FINE = 3508

/** How much darker what is faint is drawn */
const DEEPER = .25
/** Under that light, what is really on the page. Uses up the picture it is given. A page of ink may come back larger. */
export function clean(pic: Picture, light: Light, look: Exclude<Look, 'photo'>): Picture {
  const { data, width: W, height: H } = pic, { w, h, rgb } = light, N = W * H, Y = new Float32Array(N), row = new Float32Array(W * 3)
  const xs = new Int32Array(W), fx = new Float32Array(W), dim = new Uint8Array(N)
  for (let x = 0; x < W; x++) { const u = Math.min(w - 1.001, Math.max(0, (x + .5) / W * w - .5)); xs[x] = u | 0; fx[x] = u - xs[x] }
  const bins = new Uint32Array(256)
  for (let y = 0; y < H; y++) {
    const v = Math.min(h - 1.001, Math.max(0, (y + .5) / H * h - .5)), j = v | 0, b = v - j
    for (let x = 0; x < W; x++) for (let n = 0; n < 3; n++) { const z = (j * w + xs[x]) * 3 + n, a = fx[x]; row[x * 3 + n] = (rgb[z] * (1 - a) + rgb[z + 3] * a) * (1 - b) + (rgb[z + w * 3] * (1 - a) + rgb[z + w * 3 + 3] * a) * b }
    for (let x = 0; x < W; x++) {
      const i = y * W + x, at = i * 4
      // 200 is white, which leaves room above it until the sharpening is done
      for (let n = 0; n < 3; n++) data[at + n] = data[at + n] / 255 / row[x * 3 + n] * 200
      Y[i] = (data[at] * .3 + data[at + 1] * .59 + data[at + 2] * .11) / 200
      dim[i] = Math.min(255, 12 / Math.max(.04, row[x * 3] * .3 + row[x * 3 + 1] * .59 + row[x * 3 + 2] * .11))
      bins[Math.min(255, Y[i] * 200) | 0]++
    }
  }
  // Print in a photograph is never quite black
  let black = 0, sum = 0
  while (black < 90 && sum < N * .004) sum += bins[black++]
  const low = Math.min(.42, black / 200)
  // Each dot against those around it, to undo a little of the blur of the lens
  const B = new Float32Array(N), T = new Float32Array(N)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; T[i] = Y[i] * .4 + (Y[x > 0 ? i - 1 : i] + Y[x < W - 1 ? i + 1 : i]) * .24 + (Y[x > 1 ? i - 2 : i] + Y[x < W - 2 ? i + 2 : i]) * .06 }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; B[i] = T[i] * .4 + (T[y > 0 ? i - W : i] + T[y < H - 1 ? i + W : i]) * .24 + (T[y > 1 ? i - 2 * W : i] + T[y < H - 2 ? i + 2 * W : i]) * .06 }
  // The grain of the camera, by what most dots differ from those around them. It grows as the light falls: `dim` is 12 by the light.
  const grains = new Uint32Array(1000)
  let some = 0, grain = 0
  for (let i = 0; i < N; i += 7) { grains[Math.min(999, Math.abs(Y[i] - B[i]) * 12 / dim[i] * 5000) | 0]++; some++ }
  for (let over = 0; grain < 999 && over < some / 2; grain++) over += grains[grain]
  const least = Math.min(.012, grain / 5000 * 1.5)
  const strong = .9
  for (let i = 0; i < N; i++) {
    const y = Y[i], d = y - B[i], a = Math.abs(d), g = least * dim[i] / 12, white = .945 - Math.min(.1, g), real = smooth(g * 1.2, g * 3 + .004, a), sharp = B[i] + d * real + strong * d * smooth(g + .004, g * 3 + .03, a), at = i * 4
    const c0 = data[at] / 200 - y, c1 = data[at + 1] / 200 - y, c2 = data[at + 2] / 200 - y, far = look === 'color' ? Math.max(Math.abs(c0), Math.abs(c1), Math.abs(c2)) : 0
    // A dark colour is not a black that came out pale
    const from = low * (1 - .7 * smooth(.05 + g * 3, .13 + g * 6, far))
    // What is faint is drawn a little darker, as a pencil and thin small letters come out pale. Paper is white from `white` on: from less where it is dark and the grain is strong.
    const v = Math.min(1, Math.max(0, (sharp - from) / (white - from))), t = look === 'ink' ? v : v - DEEPER * v * v * (1 - v)
    T[i] = t
    if (look !== 'color') continue
    const k = 1.15 * smooth(.025 + g * 3, .08 + g * 6, far)
    data[at] = (t + c0 * k) * 255; data[at + 1] = (t + c1 * k) * 255; data[at + 2] = (t + c2 * k) * 255
  }
  // What is left of the grain: a speck smaller than a full stop, with only paper around it
  const ring = [-2, -1, 0, 1, 2].flatMap(j => [-2, -1, 0, 1, 2].flatMap(i => Math.max(Math.abs(i), Math.abs(j)) === 2 ? [j * W + i] : []))
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const i = y * W + x
    if (T[i] < .99 && ring.every(r => T[i + r] > .94)) { T[i] = 1; if (look === 'color') data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255 }
  }
  if (look === 'gray') for (let i = 0; i < N; i++) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = T[i] * 255
  return look === 'ink' ? inkOf(T, W, H) : pic
}

/** Only black and white. Ink is what is past the middle between the paper and the darkest thing nearby, so a pencil is kept and a thick letter does not grow. */
function inkOf(T: Float32Array, W: number, H: number): Picture {
  const C = Math.max(4, Math.round(Math.max(W, H) / 220)), w = Math.ceil(W / C), h = Math.ceil(H / C), dark = new Float32Array(w * h).fill(1)
  // The darkest of each cell, on the mean of two dots by two, so that a single dot is not taken for ink
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { const i = y * W + x, v = (T[i] + T[i + 1] + T[i + W] + T[i + W + 1]) / 4, k = ((y / C) | 0) * w + ((x / C) | 0); if (v < dark[k]) dark[k] = v }
  const cut = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 1
    for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++) if (dark[j * w + i] < v) v = dark[j * w + i]
    cut[y * w + x] = Math.min(.86, .5 * v + .54)
  }
  const k = Math.max(1, Math.min(2, FINE / Math.max(W, H))), W2 = Math.round(W * k), H2 = Math.round(H * k), out = new Uint8ClampedArray(W2 * H2 * 4).fill(255)
  const place = (n: number, size: number, cells: number) => { const u = Math.min(cells - 1.001, Math.max(0, (n + .5) / size * cells - .5)); return u }
  const xs = Float32Array.from({ length: W2 }, (_, x) => place(x, W2, W)), cs = Float32Array.from({ length: W2 }, (_, x) => Math.min(w - 1.001, Math.max(0, (xs[x] + .5) / C - .5)))
  for (let y = 0; y < H2; y++) {
    const v = place(y, H2, H), j = v | 0, b = v - j, cv = Math.min(h - 1.001, Math.max(0, (v + .5) / C - .5)), cj = cv | 0, cb = cv - cj
    for (let x = 0; x < W2; x++) {
      const i = xs[x] | 0, a = xs[x] - i, z = j * W + i, ci = cs[x] | 0, ca = cs[x] - ci, q = cj * w + ci
      const t = (T[z] * (1 - a) + T[z + 1] * a) * (1 - b) + (T[z + W] * (1 - a) + T[z + W + 1] * a) * b
      if (t < (cut[q] * (1 - ca) + cut[q + 1] * ca) * (1 - cb) + (cut[q + w] * (1 - ca) + cut[q + w + 1] * ca) * cb) { const at = (y * W2 + x) * 4; out[at] = out[at + 1] = out[at + 2] = 0 }
    }
  }
  return { data: out, width: W2, height: H2 }
}
