/*
 * Personal details in a text: where they are and what they are. The text comes as
 * a search has it (`flat` in read/find.ts): small letters, one kind of quotation
 * marks and hyphens, and its lines one after the other with a space between them.
 */
export const KINDS = {
  id: 'תעודות זהות', phone: 'טלפונים', mail: 'כתובות דוא"ל', bank: 'חשבונות בנק', card: 'כרטיסי אשראי', company: 'מספרי חברה', maybe: 'מספרים שאולי אישיים', words: 'מילים שהוספתם',
} as const
export type Kind = keyof typeof KINDS
export interface Found { kind: Kind; from: number; to: number }

const digits = (s: string) => s.replace(/\D/g, '')
/** The last digit of an Israeli number of a person or a company is worked out of the others. */
export function rightId(s: string): boolean {
  const d = digits(s).padStart(9, '0')
  return d.length === 9 && !/^(\d)\1*$/.test(d) && [...d].reduce((sum, c, i) => { const n = +c * (i % 2 + 1); return sum + (n > 9 ? n - 9 : n) }, 0) % 10 === 0
}
export function rightCard(s: string): boolean {
  const d = digits(s)
  return /^[2-6]/.test(d) && !/^(\d)\1*$/.test(d) && [...d].reverse().reduce((sum, c, i) => { const n = +c * (i % 2 + 1); return sum + (n > 9 ? n - 9 : n) }, 0) % 10 === 0
}

/** Not a part of something longer: a sum, a date, a catalogue number. */
const alone = (s: string) => `(?<![\\da-z#]|\\d[-./,:])(?:${s})(?![\\da-z]|[-./,:]\\d)`
/** What may stand between the name of a detail and the detail itself: marks, and a word or two */
const LEADS = `[^\\p{L}\\d]{0,14}(?:(?:מס'?|מספר|no|number|של|ה?בנק|ב?בנק|עו"ש|ה?[א-ת]{2,9})[^\\p{L}\\d]{1,6}){0,2}`
const AREA = '(?:5\\d|7[2-9]|[23489])'

/** In the order they are believed: what an earlier one took is not looked at again. Those with a name before them have the detail itself in the group `it`. */
const RULES: Array<[Kind, RegExp, ((s: string) => boolean)?]> = [
  // A line may end after a hyphen, in the middle of any of these
  ['mail', /(?:[\w.+]+- )?[\w.+-]*\w@(?:[\w.]+- )?\w[\w-]*(?:\.[\w-]*\w)+/gu],
  ['bank', new RegExp(alone('il ?\\d{2}(?:[ -]?\\d){19}'), 'gu')],
  ['card', new RegExp(alone('\\d(?:[ -]?\\d){12,18}'), 'gu'), rightCard],
  ['company', new RegExp(`(?<!\\p{L})(?:ח\\.? ?["']?\\.? ?פ|ע\\.? ?["']?\\.? ?ר|מספר חברה)\\.?(?!\\p{L})${LEADS}(?<it>${alone('5\\d-?\\d{6}-?\\d')})`, 'gu')],
  ['id', new RegExp(`(?<!\\p{L})[לבוה]?(?:ת\\.? ?["']?["']?\\.? ?ז|תעודת זהות|תעודות זהות|(?:מספר|מס'?) ?(?:ה?זהות|ת"?ז)|i\\.? ?d|identity)\\.?(?!\\p{L})${LEADS}(?<it>${alone('\\d{5,9}(?:- ?[.,]?\\d)?|\\d-\\d{7}-\\d')})`, 'gu')],
  ['bank', new RegExp(`(?<!\\p{L})[לבוה]?(?:חשבון|ח-ן|ח"ן|account|acct)(?!\\p{L})(?! ?עסק)${LEADS}(?<it>${alone('[\\d-]+\\d- [.,]?[\\d-]*\\d|\\d[\\d/-]{3,}\\d')})(?! ?(?:₪|ש"ח))`, 'gu'), s => digits(s).length > 4 && !/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(s)],
  ['bank', new RegExp(alone('\\d{2}- ?\\d{3}- ?\\d{5,9}'), 'gu')],
  // From abroad, from here, the way a line that runs to the left leaves it, and the numbers of firms
  ['phone', new RegExp(`(?<![\\d])(?:\\+|00)?972[- ]?\\(?0?\\)?[- ]?${AREA}(?:[- .]?\\d){7}(?!\\d)`, 'gu')],
  ['phone', new RegExp(alone('\\+\\d{1,3}(?:[- ]?\\(?\\d\\)?){7,11}').replace('(?<![\\da-z#]|\\d[-./,:])', '(?<!\\d)'), 'gu')],
  ['id', new RegExp(alone('\\d-?\\d{7}-?\\d'), 'gu'), s => rightId(s) && !digits(s).startsWith('5')],
  ['phone', new RegExp(alone(`\\(?0${AREA}\\)?[- .]{0,3}\\d{3}[- .]{0,2}\\d{2}[- .]?\\d{2}|\\(?0${AREA}\\)?[- .]{0,3}\\d{2}[- .]?\\d{2}[- .]?\\d{3}|\\d{7}-0${AREA}|1-?[78]00(?:[- ]?\\d){6}`), 'gu')],
  ['company', new RegExp(alone('5[1-9]-?\\d{6}-?\\d'), 'gu'), rightId],
  // What a scan may leave of them, a letter or a digit away from what was printed: by the name before it, or by its look
  ['id', new RegExp(`(?<!\\p{L})ת ?["'][^\\d\\s]{0,3} ?(?<it>${alone('\\d{7,9}')})`, 'gu')],
  ['phone', new RegExp(alone('0\\d{1,2}-\\d{7}'), 'gu')],
  ['phone', new RegExp(`(?<!\\p{L})(?:ה?טלפון|טל'|ה?נייד|סלולרי|פקס|phone|mobile|tel|fax)[^\\p{L}\\d]{1,4}(?<it>\\d[^\\s]{5,})`, 'gu'), s => digits(s).length > 6 && digits(s).length < 14],
  ['mail', /[^\s@]+@(?:[^\s@.]* [a-z\d][a-z\d-]*(?:\.[a-z\d-]+)+|[^\s@]+)/gu, s => /[a-z]/.test(s)],
  ['mail', /(?<!\p{L})(?:דוא"?ל|אי?מייל|מייל|e-?mail)(?: ?:)? ?(?<it>(?=\S*[a-z\d]\S*[a-z\d]\S*[a-z\d])[^\s]{7,})/gu, s => !/^[\d./-]+$/.test(s)],
  ['maybe', new RegExp(alone('\\d{9}'), 'gu')],
]

/** What a number is known by, wherever it is written. */
export const sameAs = (s: string) => digits(s).length > 4 ? digits(s) : s

/** All the details of a page, in the order they stand. `words` are looked for as they are, in longer words too. `known`: numbers that were told by something on another page. */
export function detailsIn(text: string, words: string[] = [], known?: Map<string, Kind>): Found[] {
  const out: Found[] = []
  const add = (kind: Kind, from: number, to: number) => { if (!out.some(f => from < f.to && f.from < to)) out.push({ kind, from, to }) }
  for (const w of words) if (w) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) add('words', i, i + w.length)
  for (const [kind, rule, right] of RULES) for (const m of text.matchAll(rule)) {
    const it = m.groups?.it ?? m[0], from = m.index + m[0].length - it.length
    if (!right || right(it)) add(kind, from, from + it.length)
  }
  const all = () => out.sort((a, b) => a.from - b.from)
  if (!known?.size) return all()
  for (const m of text.matchAll(/(?<!\d)\d(?:[-./ ]?\d){4,}(?!\d)/g)) {
    const kind = known.get(digits(m[0])), was = out.find(f => f.from === m.index && f.kind === 'maybe')
    if (kind && was) was.kind = kind
    else if (kind) add(kind, m.index, m.index + m[0].length)
  }
  return all()
}
