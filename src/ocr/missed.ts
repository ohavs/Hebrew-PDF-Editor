import type { Picture } from '../scan/edges'
import type { Reader } from './engine'
import type { Box, Word } from './words'

/**
 * Places that look like letters and that nobody read: both models pass over a digit or
 * two that stand alone, as in the columns of a table. `words`: what was read already.
 */
export function missedIn({ data, width: w, height: h }: Picture, words: Box[]): Box[] {
  if (words.length < 3) return []
  const middle = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1], high = middle(words.map(b => b.y1 - b.y0)), bins = new Uint32Array(256)
  const tone = (i: number) => (data[i] * 77 + data[i + 1] * 151 + data[i + 2] * 28) >> 8
  for (let i = 0; i < data.length; i += 28) bins[tone(i)]++
  let paper = 255
  for (let left = data.length / 28 * .3; paper > 0; paper--) if ((left -= bins[paper]) <= 0) break
  // The ink in small cells, without that of the words
  const G = Math.max(2, Math.round(high / 14)), gw = Math.ceil(w / G), gh = Math.ceil(h / G), ink = new Uint8Array(gw * gh)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (tone((y * w + x) * 4) < paper - 70) { const at = (y / G | 0) * gw + (x / G | 0); if (ink[at] < 255) ink[at]++ }
  for (const b of words) { const more = (b.y1 - b.y0) * .12; for (let y = Math.max(0, Math.floor((b.y0 - more) / G)); y <= Math.min(gh - 1, (b.y1 + more) / G); y++) ink.fill(0, y * gw + Math.max(0, Math.floor((b.x0 - more) / G)), y * gw + Math.min(gw, Math.ceil((b.x1 + more) / G) + 1)) }
  const least = Math.max(1, G * G * .2), far = Math.max(1, Math.round(high * .3 / G)), up = Math.max(1, Math.round(high * .12 / G)), out: Box[] = [], done = new Uint8Array(gw * gh)
  for (let s = 0; s < ink.length; s++) {
    if (ink[s] < least || done[s]) continue
    const own = [s]
    let x0 = gw, x1 = 0, y0 = gh, y1 = 0, dots = 0
    done[s] = 1
    for (let i = 0; i < own.length; i++) {
      const x = own[i] % gw, y = own[i] / gw | 0
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); dots += ink[own[i]]
      for (let ny = Math.max(0, y - up); ny <= Math.min(gh - 1, y + up); ny++) for (let nx = Math.max(0, x - far); nx <= Math.min(gw - 1, x + far); nx++) { const n = ny * gw + nx; if (!done[n] && ink[n] >= least) { done[n] = 1; own.push(n) } }
    }
    const box = { x0: x0 * G, x1: Math.min(w, (x1 + 1) * G), y0: y0 * G, y1: Math.min(h, (y1 + 1) * G) }, tall = box.y1 - box.y0, wide = box.x1 - box.x0, full = dots / tall / wide
    if (tall < high * .5 || tall > high * 2 || wide < tall * .15 || wide > high * 14 || full < .1 || full > .75) continue
    // Words stand in lines: another is beside it, or over it and under it
    if (words.some(b => Math.min(b.y1, box.y1) - Math.max(b.y0, box.y0) > tall * .5 && b.y1 - b.y0 < tall * 2)) out.push(box)
  }
  // A drawing has more of these than a page has numbers
  return out.length > 160 ? [] : out
}

/** Whether what was read at such a place is to be believed. Specks and drawings are read as something, too. */
const surely = ({ text, sure }: { text: string; sure: number }) => /^[(₪$€]?\d[\d.,:/%-]*[)%₪]?$/.test(text) ? sure > .5 : /^[A-Za-z]{2,}[.,:]?$/.test(text) && sure > .85

/** Those places, read one by one. What cannot be read there has no text. */
export function alsoRead(reader: Reader, picture: Picture, words: Box[]): Word[] {
  const all = missedIn(picture, words), one = all.filter(b => b.x1 - b.x0 < b.y1 - b.y0), more = all.filter(b => !one.includes(b))
  return [...reader.alone(picture, one).map((r, i) => ({ ...one[i], ...r })), ...reader.near(picture, more).map((r, i) => ({ ...more[i], ...r }))].map(w => surely(w) ? w : { ...w, text: '', sure: 0 })
}
