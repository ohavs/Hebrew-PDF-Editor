/** What Excel should hold for a text that is a number, a date or a time, so that it can be counted with, and how it should be shown so that it looks the same. */
export interface Value { n: number; format: string }
/** Which comes first in a date */
export type Order = 'day' | 'month' | null

const COIN = /₪|\$|€|£|ש["״”]ח|\bNIS\b|\bILS\b|\bUSD\b|\bEUR\b/
const clean = (s: string) => s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ').replace(/[−–]/g, '-').trim()
/** Words inside a format */
const said = (s: string) => s.split('"').map(p => p && `"${p}"`).join('\\"')
const DATE = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})$/

/** How the dates of a document are written, where any of them can be only one of the two. */
export function orderOf(texts: string[], rtl: boolean): Order {
  let day = 0, month = 0
  for (const t of texts) { const m = DATE.exec(clean(t)); if (m) { if (+m[1] > 12 && +m[3] <= 12) day++; else if (+m[3] > 12 && +m[1] <= 12) month++ } }
  return day > month ? 'day' : month > day ? 'month' : rtl && !day ? 'day' : null
}

function dateOf(text: string, order: Order): Value | null {
  const m = DATE.exec(text)
  if (!m || !order || m[2] === '-' && m[4].length === 2) return null
  const [d, mo] = order === 'day' ? [+m[1], +m[3]] : [+m[3], +m[1]], y = m[4].length === 4 ? +m[4] : +m[4] + (+m[4] < 50 ? 2000 : 1900), at = new Date(Date.UTC(y, mo - 1, d))
  if (y < 1901 || y > 2199 || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return null
  const wide = (s: string, k: string) => k.repeat(s.length === 2 ? 2 : 1), parts = order === 'day' ? [wide(m[1], 'd'), wide(m[3], 'm')] : [wide(m[1], 'm'), wide(m[3], 'd')]
  // A bare / is shown as the computer's own mark between the parts of a date
  return { n: Math.round(at.getTime() / 864e5) + 25569, format: [...parts, 'y'.repeat(m[4].length)].join(m[2] === '/' ? '\\/' : m[2] === '.' ? '\\.' : '\\-') }
}

/** A number, a date or a time, or null for what is only text: telephones, identity numbers, numbers of accounts. */
export function valueOf(raw: string, order: Order, times = true): Value | null {
  let s = clean(raw)
  if (!/\d/.test(s) || s.length > 40) return null
  const date = dateOf(s, order)
  if (date) return date
  const time = times && /^(\d{1,3}):([0-5]\d)$/.exec(s)
  if (time) return { n: (+time[1] * 60 + +time[2]) / 1440, format: +time[1] > 23 ? '[h]:mm' : time[1].length === 2 ? 'hh:mm' : 'h:mm' }
  // What stands beside the digits, one of each at most
  let before = '', after = '', round = false, minus: 'before' | 'after' | null = null, coin = false, part = false
  for (let go = true; go;) {
    go = false
    const head = /^(\s*)(\(|-|%)/.exec(s), tail = /(\)|-|%)(\s*)$/.exec(s), coinHead = coin ? null : new RegExp(`^(${COIN.source})(\\s*)`).exec(s), coinTail = coin ? null : new RegExp(`(\\s*)(${COIN.source})$`).exec(s)
    if (coinHead) { before += said(coinHead[1]) + coinHead[2]; s = s.slice(coinHead[0].length); coin = go = true }
    else if (coinTail) { after = coinTail[1] + said(coinTail[2]) + after; s = s.slice(0, -coinTail[0].length); coin = go = true }
    else if (head?.[2] === '(' && tail?.[1] === ')' && !round && !minus) { s = s.trim().slice(1, -1).trim(); round = go = true }
    else if (head?.[2] === '-' && !minus && !round) { minus = 'before'; s = s.trim().slice(1).trim(); go = true }
    else if (tail?.[1] === '-' && !minus && !round) { minus = 'after'; s = s.trim().slice(0, -1).trim(); go = true }
    else if (head?.[2] === '%' && !part) { before += '%'; s = s.trim().slice(1).trim(); part = go = true }
    else if (tail?.[1] === '%' && !part) { after = (/\s%\s*$/.test(s) ? ' %' : '%') + after; s = s.trim().slice(0, -1).trim(); part = go = true }
  }
  const usual = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/.exec(s), other = /^(\d{1,3}(?:\.\d{3})+),(\d{1,2})$/.exec(s), small = /^\.(\d+)$/.exec(s)
  if (!usual && !other && !small) return null
  const whole = (usual?.[1] ?? other?.[1] ?? '0').replace(/[.,]/g, ''), rest = usual?.[2] ?? other?.[2] ?? small?.[1] ?? '', grouped = !!other || !!usual?.[1].includes(',')
  if (whole.length > 1 && whole[0] === '0' || (whole + rest).length > 15) return null
  // A long number that is not told apart, with nothing beside it, is a name and not a sum
  if (whole.length > 8 && !grouped && !rest && !coin && !part) return null
  const digits = Number(`${whole}.${rest || '0'}`), n = (minus || round ? -digits : digits) / (part ? 100 : 1), show = `${before}${grouped ? '#,##0' : '0'}${rest ? '.' + '0'.repeat(rest.length) : ''}${after}`
  if (part && !rest) return { n: Math.round(n * 1e6) / 1e6, format: signed(show, round, minus) }
  return { n: part ? +n.toPrecision(15) : n, format: signed(show, round, minus) }
}
const signed = (show: string, round: boolean, minus: 'before' | 'after' | null) => round ? `${show};(${show})` : minus === 'after' ? `${show};${show}-` : show
