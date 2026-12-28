import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { Point, Rect, TextBoxAnnotation } from '../store/types'
import { fontAt } from '../render/renderer'
import type { Font } from '../render/render.worker'
import { markLabel, pageMarks } from '../utils/documentMarks'
import { sampleLineColors, type EditableLine } from '../utils/textEdit'
import { known } from './pageText'
import { baseline, needFont, settled, styleOf, widthOf, type TextStyle } from './text'
import { STYLES } from './styles'

/**
 * Editing the text that is already in the document.
 *
 * A PDF has no editable text, only letters painted at places. So the line is
 * covered with the colour of the paper around it, and a text box with the same
 * words, letters, size and colour is laid exactly where it was.
 */
export function boxFor(page: number, line: EditableLine): TextBoxAnnotation {
  const info = usePDFStore.getState().pageInfos[page]
  const canvas = document.querySelector<HTMLCanvasElement>(`#page-${page} canvas.pdf-canvas`)
  const colors = canvas ? sampleLineColors(canvas, line.rect, info.width) : { text: '#111111', background: '#ffffff' }
  const style: TextStyle = { ...STYLES.textbox, ...lookLike(null, line), fontSize: line.fontSize, color: colors.text, lineHeight: 1.2, padding: 2 }
  return settled(sitting({
    type: 'textbox', id: '', createdAt: 0, pageIndex: page, content: line.text, ...style, align: 'start', direction: line.rtl ? 'rtl' : 'ltr', autoWidth: true,
    rect: { x: 0, y: 0, width: 0, height: 0 }, cover: { rect: room(page, line), color: colors.background },
  }, line), info)
}

/** On the same line, starting at the same place, and as long. */
function sitting(a: TextBoxAnnotation, line: EditableLine): TextBoxAnnotation {
  const { padX, padY } = styleOf(a), long = line.to - line.from
  const own = widthOf({ ...a, letterSpacing: 0 }, line.text), letters = Math.max(1, line.text.length)
  // Another font is wider or narrower; the difference goes between the letters
  const letterSpacing = Math.round(Math.max(-0.07, Math.min(0.12, (long - own) / letters / a.fontSize)) * a.fontSize * 100) / 100
  const width = long + padX * 2
  return { ...a, letterSpacing, rect: { x: line.rtl ? line.to + padX - width : line.from - padX, y: line.baseline - padY - baseline(a), width, height: 0 } }
}

/** What to hide: the line's own letters, and not those of the lines around it. */
function room(page: number, line: EditableLine): Rect {
  const s = line.fontSize, x = line.from - 1.5, width = line.to - line.from + 3
  let top = line.baseline - s, bottom = line.baseline + s * 0.32
  for (const l of known(usePDFStore.getState().pdfDoc, page)?.raw.runs ?? []) {
    if (l.x > x + width || l.x + l.width < x) continue
    const size = l.size ?? s, gap = l.baseline - line.baseline
    if (gap > 3 && gap < s * 2) bottom = Math.min(bottom, Math.max(line.baseline + 1, l.baseline - size * 0.78))
    if (gap < -3 && gap > -s * 2) top = Math.max(top, Math.min(line.baseline - s * 0.7, l.baseline + size * 0.24))
  }
  return { x, y: top, width, height: bottom - top }
}

/** The nearest of the app's own fonts. */
function lookLike(f: Font | null, line: EditableLine): Pick<TextStyle, 'fontFamily' | 'fontWeight' | 'fontStyle'> {
  const name = f?.name ?? ''
  const fontFamily = /david/i.test(name) ? 'David Libre' : /frank/i.test(name) ? 'Frank Ruhl Libre' : /assistant/i.test(name) ? 'Assistant' : /rubik/i.test(name) ? 'Rubik'
    : /noto ?sans/i.test(name) ? 'Noto Sans Hebrew' : /heebo|roboto/i.test(name) ? 'Heebo'
    : f?.serif || /times|roman|narkisim|serif/i.test(name) && !/sans/i.test(name) ? (line.rtl ? 'Frank Ruhl Libre' : 'Times New Roman')
    : /arial|helvet|liberation/i.test(name) ? 'Arial' : 'Heebo'
  return { fontFamily, fontWeight: f?.bold || line.thick ? 'bold' : 'normal', fontStyle: f?.italic ? 'italic' : 'normal' }
}

/** Its font is known a moment later. */
export async function dress(id: string, page: number, line: EditableLine) {
  const f = await fontAt(usePDFStore.getState().pdfDoc, page, line.index)
  const look = f && lookLike(f, line)
  const put = () => useAnnotationsStore.setState(s => ({
    annotations: s.annotations.map(a => {
      // Only as long as it is what was put there
      if (a.id !== id || a.type !== 'textbox' || a.content !== line.text) return a
      const next = settled(sitting({ ...a, ...look }, line), usePDFStore.getState().pageInfos[page])
      return { ...next, cover: a.cover }
    }),
  }))
  if (!look) return
  put()
  const a = useAnnotationsStore.getState().annotations.find(x => x.id === id)
  if (a?.type === 'textbox') { await needFont(a); put() }
}

/** Nothing to edit there: says why, and what can be done instead. */
export async function explain(page: number, at: Point, why: 'no-text-layer' | 'unreadable-text' | 'miss') {
  const { addToast } = useUIStore.getState()
  // A stamp or watermark that came with the file is not page text at all
  const mark = (await pageMarks(usePDFStore.getState().pdfDoc, page).catch(() => [])).find(m =>
    at.x >= m.rect.x && at.x <= m.rect.x + m.rect.width && at.y >= m.rect.y && at.y <= m.rect.y + m.rect.height)
  if (mark) addToast(`זהו ${markLabel(mark)} שהגיע עם הקובץ, לא טקסט של העמוד. אפשר להסיר אותו בכלי "סימנים בקובץ".`, 'warning')
  else if (useAnnotationsStore.getState().annotations.some(a => a.flow && a.pageIndex === page)) addToast('אין כאן טקסט. לוחצים על המילים עצמן, או מוסיפים תיבת טקסט', 'warning')
  else if (why === 'no-text-layer') addToast('הדף הזה הוא תמונה. אחרי הכלי "זיהוי טקסט" אפשר לתקן בו שורות.', 'warning')
  else if (why === 'unreadable-text') addToast('יש בדף טקסט, אבל הגופן שלו לא מאפשר לקרוא אותו. אפשר לכסות ולכתוב מחדש בתיבת טקסט.', 'warning')
  else addToast('אין כאן טקסט. לוחצים על השורה עצמה', 'warning')
}
