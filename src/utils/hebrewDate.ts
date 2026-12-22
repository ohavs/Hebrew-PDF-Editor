const LETTERS: Array<[number, string]> = [[400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'], [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [10, 'י'], [9, 'ט'], [8, 'ח'], [7, 'ז'], [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א']]

/** A number in Hebrew letters: 15 is ט״ו, 787 is תשפ״ז. */
function letters(n: number): string {
  let s = ''
  for (const [value, letter] of LETTERS) while (n >= value) { s += letter; n -= value }
  s = s.replace('יה', 'טו').replace('יו', 'טז')
  return s.length > 1 ? `${s.slice(0, -1)}״${s.slice(-1)}` : `${s}׳`
}

/** A date as it is written in a document. The calendar itself is the browser's. */
export function writeDate(date: Date, calendar: 'gregorian' | 'hebrew'): string {
  if (calendar === 'gregorian') return `${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()}`
  const part = (o: Intl.DateTimeFormatOptions, type: string) => new Intl.DateTimeFormat('he-u-ca-hebrew-nu-latn', o).formatToParts(date).find(p => p.type === type)!.value
  const all = { day: 'numeric', month: 'long', year: 'numeric' } as const
  return `${letters(+part(all, 'day'))} ב${part(all, 'month')} ${letters(+part(all, 'year') % 1000)}`
}
