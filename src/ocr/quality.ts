import type { Line } from './words'

/** How many words there are that a reader is sure of. Of a page that lies on its side, or of a picture without words, hardly any. */
export const sureWords = (lines: Line[]) => lines.reduce((n, l) => n + l.words.filter(w => w.sure > .75 && /[א-ת]{3}|[A-Za-z]{4}|\d{3}/.test(w.text)).length, 0)
export const allWords = (lines: Line[]) => lines.reduce((n, l) => n + l.words.length, 0)
/** Whether it was read the right way up */
export const makesSense = (lines: Line[]) => { const all = allWords(lines); return all > 0 && sureWords(lines) > Math.max(1, all * .35) }
/** A word here and there in a photograph is not a text. */
export const orNothing = (lines: Line[]) => sureWords(lines) ? lines : []
