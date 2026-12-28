/**
 * Which way each part of a line goes, and where it stands: the Unicode rules that browsers
 * draw by, for Hebrew, Arabic, English and numbers in one line, without signs that change
 * the way by themselves. Whoever draws a line in parts, or writes it into a file, has to
 * put the parts where the browser would.
 */
type Kind = 'R' | 'L' | 'EN' | 'ES' | 'ET' | 'CS' | 'ON' | 'NSM'
export interface Stretch { text: string; /** Where in the line it begins */ from: number; rtl: boolean; level: number }

const kindOf = (c: string): Kind =>
  /[\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u064b-\u065f\u0670]|\p{Mn}/u.test(c) ? 'NSM'
    : /[\u0590-\u07ff\ufb1d-\ufdff\ufe70-\ufeff\u200f]/.test(c) ? 'R'
      : /[0-9\u00b2\u00b3\u00b9\u06f0-\u06f9]/.test(c) ? 'EN'
        : /[+\-\u2212]/.test(c) ? 'ES'
          : /[#$%\u00a2-\u00a5\u00b0\u00b1\u2030-\u2034\u20a0-\u20cf]/.test(c) ? 'ET'
            : /[,./:\u00a0\u202f]/.test(c) ? 'CS'
              : /[\p{L}\u200e]/u.test(c) ? 'L' : 'ON'
const CLOSES: Record<string, string> = { '(': ')', '[': ']', '{': '}' }

function levels(text: string, rtl: boolean): number[] {
  const n = text.length, base = rtl ? 1 : 0, own: Kind = rtl ? 'R' : 'L', was = [...Array(n)].map((_, i) => kindOf(text[i])), k = [...was]
  let strong: Kind = own
  // A point goes with its letter; signs that join numbers are of them
  for (let i = 0; i < n; i++) if (k[i] === 'NSM') k[i] = i ? k[i - 1] : own
  for (let i = 1; i < n - 1; i++) if ((k[i] === 'ES' || k[i] === 'CS') && k[i - 1] === 'EN' && k[i + 1] === 'EN') k[i] = 'EN'
  for (let i = 0; i < n; i++) if (k[i] === 'ET') { let j = i; while (j < n && k[j] === 'ET') j++; const near = i && k[i - 1] === 'EN' || j < n && k[j] === 'EN'; k.fill(near ? 'EN' : 'ON', i, j); i = j - 1 }
  // A number after English goes on with it
  for (let i = 0; i < n; i++) { if (k[i] === 'ES' || k[i] === 'CS') k[i] = 'ON'; if (k[i] === 'R' || k[i] === 'L') strong = k[i]; else if (k[i] === 'EN' && strong === 'L') k[i] = 'L' }
  const way = (x: Kind | undefined): Kind | null => x === undefined ? own : x === 'EN' || x === 'R' ? 'R' : x === 'L' ? 'L' : null
  // The two halves of a bracket go the same way, by what is between them
  const open: Array<{ c: string; at: number }> = [], pairs: Array<[number, number]> = []
  for (let i = 0; i < n; i++) if (k[i] === 'ON') {
    if (CLOSES[text[i]]) open.push({ c: CLOSES[text[i]], at: i })
    else for (let j = open.length - 1; j >= 0; j--) if (open[j].c === text[i]) { pairs.push([open[j].at, i]); open.length = j; break }
  }
  for (const [a, b] of pairs.sort((x, y) => x[0] - y[0])) {
    const within = new Set(k.slice(a + 1, b).map(way).filter(Boolean))
    let to: Kind | null = within.has(own) ? own : null
    if (!to && within.size) { let before: Kind = own; for (let i = a - 1; i >= 0; i--) { const w = way(k[i]); if (w) { before = w; break } } to = before }
    if (to) { k[a] = k[b] = to; for (const i of [a, b]) for (let j = i + 1; j < n && was[j] === 'NSM'; j++) k[j] = to }
  }
  // What has no way of its own goes with both its neighbours, and if they differ, with the line
  for (let i = 0; i < n; i++) if (k[i] === 'ON') { let j = i; while (j < n && k[j] === 'ON') j++; const a = way(k[i - 1]), b = way(k[j]); k.fill(a === b ? a! : own, i, j); i = j - 1 }
  const out = k.map(x => x === 'R' ? 1 : x === 'L' ? rtl ? 2 : 0 : 2)
  for (let i = n - 1; i >= 0 && /\s/.test(text[i]); i--) out[i] = base
  return out
}

/** The parts of a line that go one way, in the order they stand from left to right. */
export function standing(text: string, rtl: boolean): Stretch[] {
  const at = levels(text, rtl), out: Stretch[] = []
  for (let i = 0; i < text.length; i++) { const last = out[out.length - 1]; if (last?.level === at[i]) last.text += text[i]; else out.push({ text: text[i], from: i, rtl: at[i] % 2 === 1, level: at[i] }) }
  for (let level = 2; level >= 1; level--) for (let i = 0; i < out.length; i++) if (out[i].level >= level) { let j = i; while (j < out.length && out[j].level >= level) j++; out.splice(i, j - i, ...out.slice(i, j).reverse()); i = j }
  return out
}
