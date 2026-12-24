# widths.py > src/layout/widths.ts : how wide the letters of the typefaces that every computer has are, from fonts that are as wide
import sys
from fontTools.ttLib import TTFont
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
print("""const read = (s: string) => new Map([...CHARS].map((c, i) => [c, parseInt(s.slice(i * 2, i * 2 + 2), 36)]))
const tables = new Map<string, Map<string, number>>()
/** How wide each letter of one of these typefaces is. */
export function widthsOf(font: string, bold: boolean): Map<string, number> | undefined {
  if (font === 'Courier New') return new Map([...CHARS].map(c => [c, 600]))
  const key = `${font}/${bold}`, own = WIDTHS[font]
  if (own && !tables.has(key)) tables.set(key, read(own[+bold]))
  return tables.get(key)
}""")
