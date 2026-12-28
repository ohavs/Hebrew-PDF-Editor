export type ToolType =
  | 'select' | 'text' | 'highlight' | 'underline' | 'strikethrough'
  | 'draw' | 'eraser' | 'shapes' | 'stamp' | 'redact'
  | 'signature' | 'comment' | 'image' | 'edit-text' | 'toolbox'

export type ShapeType = 'rect' | 'ellipse' | 'line' | 'arrow'
export type ViewMode = 'continuous' | 'single' | 'two-page'
export type HighlightColor = 'yellow' | 'green' | 'pink' | 'blue'
/** 'start' is the side the writing starts at: right in Hebrew, left in English. */
export type AlignType = 'left' | 'center' | 'right' | 'justify' | 'start'
export type ExportFormat = 'pdf' | 'flattened' | 'pdfa'
export type SidePanel = 'thumbnails' | 'contents' | 'annotations' | null

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }

export interface BaseAnnotation {
  id: string
  pageIndex: number
  type: string
  createdAt: number
  author?: string
  /** Where it leads in the saved file: see edit/link.ts */
  link?: string
  /** Its place on a page that was made here, where what is over it pushes it down. See edit/flow.ts */
  flow?: Flow
  /** The lines and colours of such a page: seen, and not taken hold of */
  fixed?: boolean
}

export interface Flow {
  /** Which part of the page, one under the other, and which column of it */
  part: number
  column: number
  /** Where it is as long as nothing over it has grown */
  y: number
  height: number
  /** What ends over this pushes it. One that was moved by hand has none, and stays */
  at?: number
  /** Of a text: where it ends, and pushes from there */
  low?: number
  /** Of a text in a table: its cell, where that ends, and how much more goes in before it has to grow */
  cell?: { n: number; end: number; free: number }
}

/** A stretch of a text box that looks different from the rest of it. */
export interface Span {
  from: number
  to: number
  fontWeight?: string
  fontStyle?: string
  textDecoration?: string
  color?: string
  /** Behind the letters */
  backgroundColor?: string
}

export interface HighlightAnnotation extends BaseAnnotation {
  type: 'highlight' | 'underline' | 'strikethrough'
  /** Around all of it */
  rect: Rect
  /** The marked lines of text. Without them it is one free rectangle. */
  quads?: Rect[]
  color: string
  opacity: number
}

export interface DrawAnnotation extends BaseAnnotation {
  type: 'draw'
  points: Point[]
  color: string
  strokeWidth: number
  opacity: number
}

export interface ShapeAnnotation extends BaseAnnotation {
  type: 'shape'
  shape: ShapeType
  rect: Rect
  strokeColor: string
  fillColor: string
  strokeWidth: number
  opacity: number
  /** From where to where, for a line or an arrow. Without them: corner to corner. */
  points?: [Point, Point]
  /** Made by the covering tool */
  redact?: boolean
}

export interface TextBoxAnnotation extends BaseAnnotation {
  type: 'textbox'
  rect: Rect
  content: string
  fontFamily: string
  fontSize: number
  fontWeight: string
  fontStyle: string
  textDecoration: string
  color: string
  align: AlignType
  direction: 'rtl' | 'ltr' | 'auto'
  // Layout extras. All optional so documents saved before they existed keep
  // opening; every reader falls back to the value the box used to have.
  /** Multiplier on the font size. Default 1.4. */
  lineHeight?: number
  /** Extra tracking in points. Default 0. */
  letterSpacing?: number
  /** Fill behind the text — 'transparent' or a hex colour. Default transparent. */
  backgroundColor?: string
  /** Inner spacing in points. Default 7. */
  padding?: number
  borderColor?: string
  /** Default 0 — no border. */
  borderWidth?: number
  borderRadius?: number
  /** Degrees clockwise. Default 0. */
  rotation?: number
  /** 0..1. Default 1. */
  opacity?: number
  /** As wide as what is written, instead of a width the text wraps at. */
  autoWidth?: boolean
  /** The height it was stretched to; it is never lower than its text. */
  minHeight?: number
  /** Replaces text of the page: where that was, and the paper colour to hide it with. */
  cover?: { rect: Rect; color: string }
  /** The replaced text was deleted: only the cover is left. */
  gone?: boolean
  /** In the order of the text, and not over each other */
  spans?: Span[]
}

export interface StickyAnnotation extends BaseAnnotation {
  type: 'sticky'
  position: Point
  content: string
  color: string
  author: string
  isOpen: boolean
}

export interface StampAnnotation extends BaseAnnotation {
  type: 'stamp'
  rect: Rect
  text: string
  isHebrew: boolean
  color: string
  fontSize: number
  rotation: number
  opacity?: number
}

export interface SignatureAnnotation extends BaseAnnotation {
  type: 'signature'
  rect: Rect
  imageData: string
  rotation: number
  opacity?: number
}

/**
 * A placed picture: pasted, dropped, or inserted. Distinct from a signature,
 * which is a fixed-purpose stamp of one's name — this one rotates, carries an
 * opacity and a corner radius, and resizes from any corner.
 */
export interface ImageAnnotation extends BaseAnnotation {
  type: 'image'
  rect: Rect
  imageData: string
  rotation: number
  opacity: number
  cornerRadius: number
  /** height / width of the source, so aspect-locked resize stays true. */
  naturalRatio: number
}

export interface FormField {
  id: string
  pageIndex: number
  type: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'date'
  rect: Rect
  name: string
  value: string | boolean
  options?: string[]
  required: boolean
  placeholder: string
  pdfFieldRef?: string
  /** What the file itself says. Unknown for fields read before version 0.4 */
  was?: string | boolean
  /** What the form calls it, for people */
  label?: string
  /** What the file writes for each option, and for a ticked box */
  exports?: string[]
  on?: string
  /** As the form asks for it; size 0 means as fits */
  font?: { size: number; color: string; family: string }
  align?: 'center' | 'right'
  /** Several lines, one letter to a cell, and how many letters at most */
  lines?: boolean
  cells?: number
  max?: number
  /** The page is read from right to left */
  rtl?: boolean
  /** How far it is turned on the page as shown, clockwise */
  turn?: number
  edge?: { color?: string; fill?: string; width: number }
}

export type Annotation =
  | HighlightAnnotation | DrawAnnotation | ShapeAnnotation
  | TextBoxAnnotation | StickyAnnotation | StampAnnotation | SignatureAnnotation
  | ImageAnnotation

export interface PageInfo {
  index: number
  width: number
  height: number
  rotation: number
  scale: number
}

export interface HistoryEntry {
  annotations: Annotation[]
  formFields: FormField[]
}
