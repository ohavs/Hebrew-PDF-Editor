# widths.py > src/layout/widths.ts : how wide the letters of the typefaces that every computer has are, and how high, from fonts that are as wide
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen
D = '/usr/share/fonts/truetype/liberation/Liberation'
CHARS = [chr(c) for c in range(32, 127)] + [chr(c) for c in range(0x5d0, 0x5eb)] + list('–—‘’“”•…₪€£°±×')
print('/** Made by scripts/convert/widths.py: how wide letters are, in thousandths of the size. Regular, then bold. */')
print('const CHARS = ' + repr(''.join(CHARS)).replace('\\\\', '\\\\') )
print('const WIDTHS: Record<string, [string, string]> = {')
def b36(n):
    s = ''
    while n: s, n = '0123456789abcdefghijklmnopqrstuvwxyz'[n % 36] + s, n // 36
    return s.rjust(2, '0')
for name, file in (('Arial', 'Sans'), ('Times New Roman', 'Serif')):
    out = []
    for style in ('Regular', 'Bold'):
        f = TTFont(f'{D}{file}-{style}.ttf'); cmap, hmtx, u = f.getBestCmap(), f['hmtx'], f['head'].unitsPerEm
        out.append(''.join(b36(round(hmtx[cmap[ord(c)]][0] / u * 1000)) if ord(c) in cmap else '00' for c in CHARS))
    print(f"  '{name}': ['{out[0]}', '{out[1]}'],")
print('}')
print('/** Where each letter begins over the line and where it ends under it, 400 added */')
print('const HEIGHTS: Record<string, [string, string]> = {')
for name, file in (('Arial', 'Sans'), ('Times New Roman', 'Serif')):
    f = TTFont(f'{D}{file}-Regular.ttf'); cmap, glyphs, u = f.getBestCmap(), f.getGlyphSet(), f['head'].unitsPerEm; out = ['', '']
    for c in CHARS:
        pen = BoundsPen(glyphs); glyphs[cmap[ord(c)]].draw(pen) if ord(c) in cmap else None; b = pen.bounds or (0, 0, 0, 0)
        out[0] += b36(round(b[3] / u * 1000) + 400); out[1] += b36(round(b[1] / u * 1000) + 400)
    print(f"  '{name}': ['{out[0]}', '{out[1]}'],")
print('}')
print("""const read = (s: string) => new Map([...CHARS].map((c, i) => [c, parseInt(s.slice(i * 2, i * 2 + 2), 36)]))
const tables = new Map<string, Map<string, number>>()
/** How wide each letter of one of these typefaces is. */
export function widthsOf(font: string, bold: boolean): Map<string, number> | undefined {
  if (font === 'Courier New') return new Map([...CHARS].map(c => [c, 600]))
  const key = `${font}/${bold}`, own = WIDTHS[font]
  if (own && !tables.has(key)) tables.set(key, read(own[+bold]))
  return tables.get(key)
}
const heights = new Map<string, Map<string, [number, number]>>()
/** How high over the line each letter of one of these typefaces reaches, and how far under it (less than nothing). */
export function heightsOf(font: string): Map<string, [number, number]> {
  const had = heights.get(font), own = HEIGHTS[font]
  if (had) return had
  const top = read(own[0]), low = read(own[1]), out = new Map([...CHARS].map(c => [c, [top.get(c)! - 400, low.get(c)! - 400] as [number, number]]))
  heights.set(font, out)
  return out
}""")
