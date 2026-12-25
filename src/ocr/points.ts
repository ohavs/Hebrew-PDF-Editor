import type { Picture } from '../scan/edges'
import type { Box } from './words'

/** Digits that are read without the point between them make another number. 938.00 must not become 93800 */
const NUMBER = /^[(₪$€]?\d[\d.,]*\d[)₪€%]?$/
/** How a number with points and commas may look */
const SOUND = /^[(₪$€]?(\d{1,3}(,\d{3})+(\.\d+)?|\d+(\.\d+)*)[)₪€%]?$/

/** What was cut out as one word and is read as two numbers is one, if that makes a sum: "21 5.50" */
export const oneNumber = (t: string) => { const one = t.replace(/ /g, ''); return /^[\d.,]+( [\d.,]+)+$/.test(t) && /[.,]/.test(one) && SOUND.test(one) ? one : t }
/** A number with the points that are seen between its digits, and the text as it was where the ink does not tell for certain. `box`: where it is written */
export function withPoints({ data, width: w, height: h }: Picture, box: Box, text: string): string {
  if (!NUMBER.test(text)) return text
  const high = box.y1 - box.y0, x0 = Math.max(0, Math.floor(box.x0 - 1)), y0 = Math.max(0, Math.floor(box.y0 - 2)), W = Math.min(w, Math.ceil(box.x1 + 1)) - x0, H = Math.min(h, Math.ceil(box.y1 + high * .3)) - y0
  if (W < 6 || H < 6 || W * H > 4e5) return text
  const tone = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((y + y0) * w + x + x0) * 4; tone[y * W + x] = (data[i] * 77 + data[i + 1] * 151 + data[i + 2] * 28) >> 8 }
  const all = [...tone].sort((a, b) => a - b), dark = all[all.length * .04 | 0], light = all[all.length * .85 | 0]
  if (light - dark < 60) return text
  // Pieces of ink. A point is small, and paler than a digit
  const less = light - (light - dark) * .42, done = new Uint8Array(W * H), found: Array<Box & { dots: number }> = []
  for (let s = 0; s < done.length; s++) {
    if (done[s] || tone[s] > less) continue
    const own = [s], b = { x0: W, x1: 0, y0: H, y1: 0, dots: 0 }
    done[s] = 1
    for (let i = 0; i < own.length; i++) {
      const x = own[i] % W, y = own[i] / W | 0
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + 1); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y + 1)
      for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) { const n = v * W + u; if (!done[n] && tone[n] <= less) { done[n] = 1; own.push(n) } }
    }
    found.push({ ...b, dots: own.length })
  }
  const tall = Math.max(0, ...found.map(b => b.y1 - b.y0)), signs = found.filter(b => b.y1 - b.y0 > tall * .7).sort((a, b) => a.x0 - b.x0)
  // A sign made of two pieces is one
  for (let i = 1; i < signs.length; i++) if (signs[i - 1].x1 - signs[i].x0 > .4 * Math.min(signs[i].x1 - signs[i].x0, signs[i - 1].x1 - signs[i - 1].x0)) { signs[i - 1].x1 = Math.max(signs[i - 1].x1, signs[i].x1); signs.splice(i--, 1) }
  if (signs.length < 2) return text
  const foot = signs.map(b => b.y1).sort((a, b) => a - b)[signs.length >> 1], size = foot - signs.map(b => b.y0).sort((a, b) => a - b)[signs.length >> 1], marks: string[] = signs.map(() => '')
  for (const b of found) {
    if (b.y1 - b.y0 > tall * .7 || b.dots < Math.max(3, size * size * .006)) continue
    const at = signs.findIndex((s, i) => i < signs.length - 1 && (b.x0 + b.x1) / 2 > s.x1 - 1 && (b.x0 + b.x1) / 2 < signs[i + 1].x0 + 1), tail = b.y1 - foot
    if (at < 0 || b.y1 < foot - size * .12 || b.y0 < foot - size * .32 || b.x1 - b.x0 > size * .4 || marks[at]) continue
    marks[at] = tail > size * .1 && b.y1 - b.y0 > (b.x1 - b.x0) * 1.25 ? ',' : '.'
  }
  if (!marks.some(Boolean)) return text
  const letters = [...text.replace(/[.,]/g, '')], join = (own: string[], given: string[]) => own.map((c, i) => c + (given[i] || marks[i])).join('')
  let out = ''
  if (letters.length === signs.length) { const given = letters.map(() => ''); let n = -1; for (const c of text) if (/[.,]/.test(c)) { if (n >= 0) given[n] = c } else n++; if (given.some((g, i) => g && !marks[i])) return text; out = join(letters, given) }
  // A point that was read as a thin digit
  else if (letters.length === signs.length + marks.filter(Boolean).length && !/[.,]/.test(text)) {
    const own: string[] = []; let n = 0
    for (const m of marks) { own.push(letters[n++]); if (m && letters[n++] !== '1') return text }
    out = join(own, own.map(() => ''))
  }
  // The comma of thousands is short in some typefaces
  if (/^\D?\d{1,3}(\.\d{3})+\.\d{2}\D?$/.test(out)) out = out.replace(/\.(?=.*\.)/g, ',')
  return SOUND.test(out) ? out : text
}
