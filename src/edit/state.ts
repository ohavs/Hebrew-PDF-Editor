import { create } from 'zustand'
import type { Annotation, Point, Rect } from '../store/types'
import type { Guide } from '../utils/snapping'

/** What is going on with the page right now. None of it belongs to the document. */
interface Edit {
  /** The text box being typed in, and where in it to begin */
  typing: string | null
  caret: number | null
  /** The box was made for this: left empty, it was never there */
  fresh: string | null
  /** What it said when it was taken from the page: left as it was, nothing happened */
  was: string | null
  /** The comment that is open */
  note: string | null
  /** The object being drawn */
  draft: Annotation | null
  marquee: { page: number; rect: Rect } | null
  guides: { page: number; lines: Guide[] } | null
  /** A number that follows the pointer: the angle while turning */
  badge: { x: number; y: number; text: string } | null
  /** Something is being dragged */
  busy: boolean
  /** A signature waiting to be put down with the mouse */
  placing: { imageData: string; width: number; height: number } | null
  /** Where the mouse is over a page, for the tools that show what they are about to do */
  over: { page: number; at: Point } | null
  menu: { x: number; y: number; page: number; at: Point; ids: string[] } | null
}

export const useEdit = create<Edit>()(() => ({
  typing: null, caret: null, fresh: null, was: null, note: null, draft: null, marquee: null, guides: null,
  badge: null, busy: false, placing: null, over: null, menu: null,
}))
export const edit = useEdit.setState
