import type { ShapeAnnotation, StampAnnotation } from '../store/types'
import type { TextStyle } from './text'

/** How each tool draws until it is told otherwise. */
export interface Styles {
  textbox: TextStyle
  mark: { color: string; opacity: number }
  underline: { color: string; opacity: number }
  strikethrough: { color: string; opacity: number }
  draw: { color: string; strokeWidth: number; opacity: number }
  eraser: { size: number; whole: boolean }
  shape: Pick<ShapeAnnotation, 'shape' | 'strokeColor' | 'fillColor' | 'strokeWidth' | 'opacity'>
  /** `erase`: what is under any cover leaves the saved file, see utils/eraseUnder.ts */
  redact: { fillColor: string; erase: boolean }
  stamp: Pick<StampAnnotation, 'text' | 'color' | 'isHebrew'>
}

export const STYLES: Styles = {
  textbox: {
    fontFamily: 'Heebo', fontSize: 14, fontWeight: 'normal', fontStyle: 'normal', textDecoration: 'none',
    color: '#111111', align: 'start', direction: 'auto', lineHeight: 1.3, letterSpacing: 0,
    backgroundColor: 'transparent', padding: 4, borderColor: '#111111', borderWidth: 0, borderRadius: 0, opacity: 1,
  },
  mark: { color: '#ffe83d', opacity: 1 },
  underline: { color: '#1f8f3a', opacity: 1 },
  strikethrough: { color: '#d92020', opacity: 1 },
  draw: { color: '#1d4ed8', strokeWidth: 2.5, opacity: 1 },
  eraser: { size: 18, whole: false },
  shape: { shape: 'rect', strokeColor: '#d92020', fillColor: 'transparent', strokeWidth: 2, opacity: 1 },
  redact: { fillColor: '#000000', erase: true },
  stamp: { text: 'אושר', color: '#c81e1e', isHebrew: true },
}

export const INKS: Array<[string, string]> = [
  ['#111111', 'שחור'], ['#6b7280', 'אפור'], ['#1d4ed8', 'כחול'], ['#0e7490', 'טורקיז'], ['#1f8f3a', 'ירוק'],
  ['#d92020', 'אדום'], ['#ea580c', 'כתום'], ['#7c3aed', 'סגול'],
]
/** Light enough for black print to stay black underneath. */
export const MARKERS: Array<[string, string]> = [
  ['#ffe83d', 'צהוב'], ['#a4f0a0', 'ירוק'], ['#ffb8d9', 'ורוד'], ['#a9dcff', 'כחול'], ['#ffcf8a', 'כתום'], ['#dcc2ff', 'סגול'],
]
export const PAPERS: Array<[string, string]> = [
  ['#ffffff', 'לבן'], ['#fff6b0', 'צהוב'], ['#dcfce0', 'ירוק'], ['#dbeafe', 'כחול'], ['#fde2e2', 'אדום'], ['#111111', 'שחור'],
]
export const STAMPS = ['אושר', 'שולם', 'טיוטה', 'סודי', 'התקבל', 'בוטל', 'דחוף', 'לבדיקה', 'העתק', 'APPROVED', 'PAID', 'DRAFT', 'CONFIDENTIAL', 'URGENT']

/** Colours that were saved as "rgba(…)" are drawn as the plain colour. */
export function solid(color: string): string {
  const m = /^rgba?\(([^)]+)\)/.exec(color)
  return m ? '#' + m[1].split(',').slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, '0')).join('') : color
}
