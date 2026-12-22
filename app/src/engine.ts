// Everything the UI asks of the Rust side, typed in one place.
import { convertFileSrc, invoke } from '@tauri-apps/api/core'

export interface PageSize { width: number; height: number }
export interface Rect { x: number; y: number; width: number; height: number }
export interface Doc { id: number; name: string; pages: PageSize[] }
export interface SearchHit { page: number; rects: Rect[] }
export interface Startup { readyMs: number; platform: string; file: string | null }
export type Point = [number, number]
export type Rgb = [number, number, number]
export interface InkStyle { color: Rgb; width: number; opacity: number; multiply: boolean }
export interface TextStyle {
  family: 'heebo' | 'notoSansHebrew'
  size: number
  bold: boolean
  color: Rgb
  lineHeight: number
}
export interface TextBox { x: number; y: number; width: number; text: string; style: TextStyle }

export const engine = {
  startup: () => invoke<Startup>('startup'),
  open: (path: string, password?: string) => invoke<Doc>('open_document', { path, password }),
  create: () => invoke<Doc>('new_document'),
  sample: (pages: number) => invoke<Doc>('sample_document', { pages }),
  close: (id: number) => invoke<void>('close_document', { id }),
  addText: (id: number, page: number, text: TextBox) => invoke<string[]>('add_text', { id, page, text }),
  addInk: (id: number, page: number, points: Point[], style: InkStyle) =>
    invoke<void>('add_ink', { id, page, points, style }),
  search: (id: number, query: string) => invoke<SearchHit[]>('search', { id, query }),
  save: (id: number, path: string) => invoke<void>('save_document', { id, path }),
}

/** `revision` only makes the address new, so an edited page is drawn again. */
export const pageUrl = (doc: number, page: number, width: number, revision: number) =>
  `${convertFileSrc('', 'page')}${doc}/${page}/${width}?r=${revision}`

const MESSAGES: Record<string, string> = {
  password: 'הקובץ נעול בסיסמה',
  badFile: 'הקובץ אינו PDF תקין, או שהוא פגום',
  empty: 'אין מה להוסיף',
  file: 'לא ניתן לגשת לקובץ. ייתכן שהוא פתוח בתוכנה אחרת או שאין הרשאה',
  engine: 'הפעולה נכשלה',
}

export const errorCode = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e ? String(e.code) : 'engine'

export const errorText = (e: unknown) => {
  console.error(e)
  return MESSAGES[errorCode(e)] ?? 'הפעולה נכשלה'
}
