import type { ReadLine, Way } from './order'

export interface Paragraph { kind: 'text' | 'heading' | 'row'; way: Way; text: string; /** Of a row of a table */ cells?: string[]; /** Next to the size most of the page is in */ scale: number }

const sizeOf = (l: ReadLine) => l.pieces.reduce((a, b) => b.width > a.width ? b : a).size
const ITEM = /^\s*(?:[•●▪◦○*‣–-]\s|\(?(?:\d{1,3}|[א-ת]{1,2}|[a-zA-Z])[.)]\s)/
const END = /[.!?:;״"')\]]\s*$/

/** The lines of a page joined into what was written: a line that is full goes on in the next one. */
export function paragraphsOf(lines: ReadLine[]): Paragraph[] {
  if (!lines.length) return []
  const letters = new Map<number, number>()
  for (const l of lines) { const s = Math.round(sizeOf(l)); letters.set(s, (letters.get(s) ?? 0) + l.text.length) }
  const body = [...letters].sort((a, b) => b[1] - a[1])[0][0]
  const out: Paragraph[] = []
  let last: ReadLine | null = null, right = 0, left = 0
  const clean = (l: ReadLine) => l.text.replace(/\s+/g, ' ').trim()
  for (const l of lines) {
    const p = out[out.length - 1], size = sizeOf(l), text = clean(l)
    if (!text) continue
    if (last && p) {
      const beside = l.rect.y < last.rect.y + last.rect.height / 2 && last.rect.y < l.rect.y + l.rect.height / 2
      if (beside) {
        p.cells = [...(p.cells ?? [p.text]), text]
        p.text = p.cells.join(' · ')
        p.kind = 'row'
        last = l
        continue
      }
      const down = l.rect.y - last.rect.y, wide = right - left
      // How far the line before it was from the end of its column
      const short = last.way === 'rtl' ? last.rect.x - Math.min(left, l.rect.x) : Math.max(right, l.rect.x + l.rect.width) - last.rect.x - last.rect.width
      const inside = l.way === 'rtl' ? right - l.rect.x - l.rect.width : l.rect.x - left
      if (p.kind !== 'row' && l.way === last.way && Math.abs(size - sizeOf(last)) < 0.8 && down > 0 && down < last.rect.height * 1.75 && !ITEM.test(l.text)
        && short < Math.max(wide, l.rect.width) * (END.test(last.text) ? 0.12 : 0.3) && (inside < size * 1.2 || ITEM.test(p.text))) {
        p.text = /[^\s][-־]$/.test(p.text) ? p.text + text : `${p.text} ${text}`
        last = l
        right = Math.max(right, l.rect.x + l.rect.width)
        left = Math.min(left, l.rect.x)
        continue
      }
    }
    out.push({ kind: size >= body * 1.18 && text.length < 160 ? 'heading' : 'text', way: l.way, text, scale: size / body })
    last = l
    right = l.rect.x + l.rect.width
    left = l.rect.x
  }
  return out
}
