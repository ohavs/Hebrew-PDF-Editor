import { create, type StoreApi, type UseBoundStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useLibrary } from './library'
import { subscribeWithSelector } from 'zustand/middleware'
import { v4 as uuidv4 } from 'uuid'
import type {
  ToolType, ViewMode, SidePanel, Annotation, FormField,
  PageInfo, HistoryEntry, TextBoxAnnotation
} from './types'
import { ensureAnnotationFonts } from '../utils/textUtils'
import { flowed, putBy } from '../edit/flow'
import { isLoose, moved, turnedWithPage } from '../edit/geometry'
import { respan, settled } from '../edit/text'
import { STYLES, type Styles } from '../edit/styles'

/**
 * Some fields of a store. A component that takes the whole store is drawn again
 * at every change in it, which with a page's worth of objects is what makes
 * dragging one of them crawl.
 */
export function usePick<S, K extends keyof S>(store: UseBoundStore<StoreApi<S>>, ...keys: K[]): Pick<S, K> {
  return store(useShallow((s: S) => {
    const some = {} as Pick<S, K>
    for (const k of keys) some[k] = s[k]
    return some
  }))
}

const MAX_HISTORY = 50
const MAX_RECENT = 10

// ────────────────────────────────────────────────
// UI Store
// ────────────────────────────────────────────────
interface UIState {
  activeTool: ToolType
  /** On a PC a document opens to be read; its tools come when they are asked for */
  editing: boolean
  /** Whether the pages stand beside the document, in each of the two */
  sideOpen: { read: boolean; edit: boolean }
  sidePanel: SidePanel
  rightPanelOpen: boolean
  darkMode: boolean
  isFullscreen: boolean
  isMobileMenuOpen: boolean
  showDropOverlay: boolean
  toasts: Array<{ id: string; message: string; type: 'info'|'success'|'error'|'warning'; undo?: () => void; undoLabel?: string; /** How many times it was said anew while it was there */ again?: number }>
  toolboxOpen: boolean
  toolboxCategory: string
  settingsOpen: boolean
  searchOpen: boolean
  /** Merge tool file list — lives in the store so switching tools keeps it */
  mergeItems: Array<{ id: string; kind: 'current' } | { id: string; kind: 'file'; file: File }>
  /** Page-level merge order as "<itemId>:<pageIndex>" keys */
  mergePageOrder: string[]
  confirmDialog: {
    open: boolean
    title: string
    message: string
    confirmLabel: string
    cancelLabel: string
    danger: boolean
    /** A second way to go on, besides the main one */
    other: string
    resolve: ((v: boolean | 'other') => void) | null
  }
  promptDialog: {
    open: boolean
    title: string
    value: string
    suffix: string
    /** Mask the field, for a password rather than a name. */
    password: boolean
    /** Wording of the confirming button — "download" does not fit every ask. */
    confirmLabel: string
    /** A line under the field, for explaining what went wrong. */
    hint: string
    note: string
    kinds: Array<{ value: string; label: string }>
    resolve: ((v: string | null) => void) | null
  }

  /** How each tool draws. Kept for the next time. */
  styles: Styles
  setStyle: <K extends keyof Styles>(kind: K, patch: Partial<Styles[K]>) => void

  // Settings
  authorName: string
  autoSaveInterval: number
  dateFormat: 'gregorian' | 'hebrew'

  // Saved signatures
  savedSignatures: Array<{ id: string; name: string; imageData: string }>
  addSavedSignature: (sig: { name: string; imageData: string }) => void
  removeSavedSignature: (id: string) => void

  setTool: (tool: ToolType) => void
  setEditing: (v: boolean) => void
  setSideOpen: (v: boolean) => void
  setSidePanel: (panel: SidePanel) => void
  toggleSidePanel: (panel: SidePanel) => void
  setRightPanelOpen: (open: boolean) => void
  toggleDarkMode: () => void
  setFullscreen: (v: boolean) => void
  setMobileMenuOpen: (v: boolean) => void
  setShowDropOverlay: (v: boolean) => void
  addToast: (message: string, type?: 'info'|'success'|'error'|'warning', undo?: () => void, undoLabel?: string) => void
  removeToast: (id: string) => void
  setToolboxOpen: (v: boolean) => void
  setToolboxCategory: (cat: string) => void
  setSettingsOpen: (v: boolean) => void
  setSearchOpen: (v: boolean) => void
  setMergeItems: (items: UIState['mergeItems']) => void
  /** Files for one action on all, and how many more are on their way from another app */
  batch: { files: File[]; coming: number }
  setBatch: (batch: Partial<UIState['batch']>) => void
  setMergePageOrder: (keys: string[]) => void
  confirm: (opts: { title: string; message?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean; other?: string }) => Promise<boolean | 'other'>
  resolveConfirm: (v: boolean | 'other') => void
  /** Ask the user for a text value (e.g. a file name). Resolves null on cancel. */
  promptText: (opts: {
    title: string
    value: string
    suffix?: string
    password?: boolean
    confirmLabel?: string
    /** What was wrong with the last answer */
    hint?: string
    /** What may be written, as long as nothing was wrong */
    note?: string
    /** Endings to choose from, each with what it is called. What is chosen comes with the answer */
    kinds?: Array<{ value: string; label: string }>
  }) => Promise<string | null>
  resolvePrompt: (v: string | null) => void
  setAuthorName: (n: string) => void
  setAutoSaveInterval: (n: number) => void
  setDateFormat: (f: 'gregorian'|'hebrew') => void
}

function savedStyles(): Styles {
  let saved: Partial<Styles> = {}
  try { saved = JSON.parse(localStorage.getItem('toolStyles') || '{}') } catch { /* starts over */ }
  return Object.fromEntries(Object.entries(STYLES).map(([k, v]) => [k, { ...v, ...saved[k as keyof Styles] }])) as unknown as Styles
}

const savedSides = () => { try { return JSON.parse(localStorage.getItem('sideOpen') || '{}') } catch { return {} } }

export const useUIStore = create<UIState>()((set, get) => ({
  activeTool: 'select',
  editing: false,
  sideOpen: { read: false, edit: true, ...savedSides() },
  sidePanel: 'thumbnails',
  rightPanelOpen: localStorage.getItem('toolPanel') !== 'closed',
  darkMode: localStorage.getItem('darkMode') === 'true',
  isFullscreen: false,
  isMobileMenuOpen: false,
  showDropOverlay: false,
  toasts: [],
  toolboxOpen: false,
  toolboxCategory: 'organize',
  settingsOpen: false,
  searchOpen: false,
  mergeItems: [],
  batch: { files: [], coming: 0 },
  mergePageOrder: [],
  confirmDialog: {
    open: false, title: '', message: '', confirmLabel: 'אישור', cancelLabel: 'ביטול',
    danger: false, other: '', resolve: null,
  },
  promptDialog: {
    open: false, title: '', value: '', suffix: '',
    password: false, confirmLabel: 'אישור', hint: '', note: '', kinds: [], resolve: null,
  },

  styles: savedStyles(),

  authorName: localStorage.getItem('authorName') || '',
  autoSaveInterval: 30,
  dateFormat: 'gregorian',

  savedSignatures: JSON.parse(localStorage.getItem('savedSignatures') || '[]'),

  setTool: (tool) => {
    if (tool === 'text') ensureAnnotationFonts()
    if (tool === 'redact' && get().styles.redact.erase && !localStorage.getItem('eraseTold')) {
      localStorage.setItem('eraseTold', '1')
      setTimeout(() => useUIStore.getState().addToast('דף שיש בו כיסוי נשמר כתמונה, כדי שמה שמתחת לא יישאר בקובץ. אפשר לשנות את זה בהגדרות הכיסוי.', 'info'), 300)
    }
    // From here on the options are the tool's, not those of what was selected
    if (tool !== 'select') useAnnotationsStore.getState().select([])
    set(tool === 'select' ? { activeTool: tool } : { activeTool: tool, editing: true })
  },
  setEditing: (v) => {
    if (!v) get().setTool('select')
    set(v ? { editing: true } : { editing: false, toolboxOpen: false })
  },
  setSideOpen: (v) => {
    const sideOpen = { ...get().sideOpen, [get().editing ? 'edit' : 'read']: v }
    localStorage.setItem('sideOpen', JSON.stringify(sideOpen))
    set({ sideOpen })
  },
  setSidePanel: (panel) => set({ sidePanel: panel }),
  toggleSidePanel: (panel) => set((s) => ({ sidePanel: s.sidePanel === panel ? null : panel })),
  setRightPanelOpen: (open) => { localStorage.setItem('toolPanel', open ? 'open' : 'closed'); set({ rightPanelOpen: open }) },
  toggleDarkMode: () => set((s) => {
    const v = !s.darkMode
    localStorage.setItem('darkMode', String(v))
    document.documentElement.classList.toggle('dark', v)
    // Keep the mobile status bar / PWA chrome in sync with the app theme
    document.querySelectorAll('meta[name="theme-color"]').forEach(m =>
      m.setAttribute('content', v ? '#1e293b' : '#ffffff'))
    return { darkMode: v }
  }),
  setFullscreen: (v) => set({ isFullscreen: v }),
  setMobileMenuOpen: (v) => set({ isMobileMenuOpen: v }),
  setShowDropOverlay: (v) => set({ showDropOverlay: v }),
  addToast: (message, type = 'info', undo, undoLabel) => {
    // The result sheet on screen already says that it worked
    if (type === 'success' && useLibrary.getState().result) return
    const id = uuidv4()
    set((s) => ({ toasts: [...s.toasts, { id, message, type, undo, undoLabel }].slice(-3) }))
    // One that can be undone goes when the line under it has run out
    if (!undo) setTimeout(() => get().removeToast(id), 3500)
  },
  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) })),
  setToolboxOpen: (v) => set(v ? { toolboxOpen: true, searchOpen: false, editing: true } : { toolboxOpen: false }),
  setToolboxCategory: (cat) => set({ toolboxCategory: cat }),
  setSettingsOpen: (v) => set({ settingsOpen: v }),
  setSearchOpen: (v) => set(v ? { searchOpen: true, toolboxOpen: false } : { searchOpen: false }),
  setMergeItems: (items) => set({ mergeItems: items }),
  setBatch: batch => set(s => ({ batch: { ...s.batch, ...batch } })),
  setMergePageOrder: (keys) => set({ mergePageOrder: keys }),
  confirm: (opts) => new Promise<boolean | 'other'>((resolve) => {
    // A question that replaces another answers it with no
    useUIStore.getState().confirmDialog.resolve?.(false)
    set({
      confirmDialog: {
        open: true,
        title: opts.title,
        message: opts.message || '',
        confirmLabel: opts.confirmLabel || 'אישור',
        cancelLabel: opts.cancelLabel || 'ביטול',
        danger: opts.danger || false,
        other: opts.other || '',
        resolve,
      }
    })
  }),
  resolveConfirm: (v) => set((s) => {
    s.confirmDialog.resolve?.(v)
    return { confirmDialog: { ...s.confirmDialog, open: false, resolve: null } }
  }),
  promptText: (opts) => new Promise<string | null>((resolve) => {
    set({
      promptDialog: {
        open: true,
        title: opts.title,
        value: opts.value,
        suffix: opts.suffix || '',
        password: opts.password ?? false,
        confirmLabel: opts.confirmLabel || 'אישור',
        hint: opts.hint || '',
        note: opts.note || '',
        kinds: opts.kinds || [],
        resolve,
      },
    })
  }),
  resolvePrompt: (v) => set((s) => {
    s.promptDialog.resolve?.(v)
    return { promptDialog: { ...s.promptDialog, open: false, resolve: null } }
  }),
  setStyle: (kind, patch) => set((s) => {
    const styles = { ...s.styles, [kind]: { ...s.styles[kind], ...patch } }
    localStorage.setItem('toolStyles', JSON.stringify(styles))
    return { styles }
  }),
  setAuthorName: (n) => { localStorage.setItem('authorName', n); set({ authorName: n }) },
  setAutoSaveInterval: (n) => set({ autoSaveInterval: n }),
  setDateFormat: (f) => set({ dateFormat: f }),
  addSavedSignature: (sig) => set((s) => {
    const updated = [...s.savedSignatures, { ...sig, id: Math.random().toString(36).slice(2) }]
    localStorage.setItem('savedSignatures', JSON.stringify(updated))
    return { savedSignatures: updated }
  }),
  removeSavedSignature: (id) => set((s) => {
    const updated = s.savedSignatures.filter(s => s.id !== id)
    localStorage.setItem('savedSignatures', JSON.stringify(updated))
    return { savedSignatures: updated }
  }),
}))

// ────────────────────────────────────────────────
// PDF Store
// ────────────────────────────────────────────────
export interface WatermarkSettings {
  text: string
  fontSize: number
  opacity: number
  /** Drag offset from page center, natural display px */
  dx: number
  dy: number
}

export interface PageNumberSettings {
  position: 'center' | 'right' | 'left'
  startAt: number
  /** Drag offset from the default anchor, natural display px */
  dx: number
  dy: number
  /**
   * Everything below is optional so a session saved before these existed still
   * loads; pageStamp.ts holds what each one means when absent.
   */
  /** Text with {n}, {total} and {date} standing in for the page's own values. */
  template?: string
  vertical?: 'top' | 'bottom'
  fontFamily?: string
  fontSize?: number
  color?: string
  bold?: boolean
  /** 1-based inclusive range of pages that carry it; toPage null means to the end. */
  fromPage?: number
  toPage?: number | null
  dateFormat?: 'dd/mm/yyyy' | 'yyyy-mm-dd' | 'long'
  /** Distance from the page edge, display px. */
  margin?: number
}

interface PDFState {
  pdfDoc: any | null
  pdfBytes: Uint8Array | null
  fileName: string
  pageCount: number
  currentPage: number
  zoom: number
  viewMode: ViewMode
  pageOrder: number[]
  pageInfos: PageInfo[]
  /** Optional per-page badge, aligned to natural page index (e.g. "עותק") */
  pageLabels: (string | null)[]
  /** Live document decorations — editable overlays, baked only on export */
  watermark: WatermarkSettings | null
  pageNumbers: PageNumberSettings | null
  isLoading: boolean
  loadingProgress: number
  isSaving: boolean
  /** Changes the autosave has not put away yet */
  hasUnsavedChanges: boolean
  /** Work that is kept in the app but is in no file yet */
  unsaved: boolean
  /** The form was offered, and left as it is */
  formDeclined: boolean
  /** What the file held when it came from outside */
  origin: string | null
  /** Made of blank pages here: another can be added at its end */
  authored: boolean
  recentFiles: Array<{ name: string; size: number; lastOpened: number; dataUrl?: string }>

  /** Grows when words were added to the open file, see edit/pageText.ts */
  texts: number
  setPdfDoc: (doc: any, bytes: Uint8Array, name: string, pageCount: number) => void
  clearPdf: () => void
  setCurrentPage: (page: number) => void
  setZoom: (zoom: number) => void
  setViewMode: (mode: ViewMode) => void
  setPageOrder: (order: number[]) => void
  setPageLabels: (labels: (string | null)[]) => void
  setWatermark: (w: WatermarkSettings | null) => void
  setPageNumbers: (p: PageNumberSettings | null) => void
  /** `turned`: the sizes already count the rotation the user gave the page. */
  setPageSizes: (from: number, sizes: Array<{ width: number; height: number }>, turned?: boolean) => void
  setIsLoading: (v: boolean, progress?: number) => void
  setIsSaving: (v: boolean) => void
  setHasUnsavedChanges: (v: boolean) => void
  addRecentFile: (name: string, size: number, dataUrl?: string) => void
  reorderPages: (fromIdx: number, toIdx: number) => void
  rotatePage: (pageIndex: number, degrees: number) => void
}

export const usePDFStore = create<PDFState>()((set, get) => ({
  texts: 0,
  pdfDoc: null,
  pdfBytes: null,
  fileName: '',
  pageCount: 0,
  currentPage: 0,
  zoom: 1.0,
  viewMode: 'continuous',
  pageOrder: [],
  pageInfos: [],
  pageLabels: [],
  watermark: null,
  pageNumbers: null,
  isLoading: false,
  loadingProgress: 0,
  isSaving: false,
  hasUnsavedChanges: false,
  unsaved: false,
  formDeclined: false,
  origin: null,
  authored: false,
  recentFiles: JSON.parse(localStorage.getItem('recentFiles') || '[]'),

  setPdfDoc: (doc, bytes, name, pageCount) => {
    const order = Array.from({ length: pageCount }, (_, i) => i)
    const infos: PageInfo[] = order.map(i => ({ index: i, width: 595, height: 842, rotation: 0, scale: 1 }))
    // A watermark or numbering belongs to the document it was put on, and
    // stays through that document's own rebuilds
    if (name !== get().fileName) set({ watermark: null, pageNumbers: null, formDeclined: false, origin: null, authored: false })
    // The same document again: a tool rebuilt it
    const rebuilt = !!get().pdfDoc && name === get().fileName
    set({ unsaved: rebuilt, pdfDoc: doc, pdfBytes: bytes, fileName: name, pageCount, pageOrder: order, pageInfos: infos, pageLabels: new Array(pageCount).fill(null), currentPage: 0, hasUnsavedChanges: false })
  },
  clearPdf: () => set({ pdfDoc: null, pdfBytes: null, fileName: '', pageCount: 0, currentPage: 0, pageOrder: [], pageInfos: [], pageLabels: [], watermark: null, pageNumbers: null, hasUnsavedChanges: false, unsaved: false, formDeclined: false, origin: null, authored: false }),
  setCurrentPage: (page) => set({ currentPage: Math.max(0, Math.min(page, get().pageCount - 1)) }),
  setZoom: (zoom) => set({ zoom: Math.max(0.25, Math.min(zoom, 5.0)) }),
  setViewMode: (mode) => set({ viewMode: mode }),
  setPageOrder: (order) => set({ pageOrder: order }),
  setPageLabels: (labels) => set({ pageLabels: labels }),
  setWatermark: (w) => set({ watermark: w, hasUnsavedChanges: true, unsaved: true }),
  setPageNumbers: (p) => set({ pageNumbers: p, hasUnsavedChanges: true, unsaved: true }),
  setPageSizes: (from, sizes, turned = false) => set((s) => {
    let infos: PageInfo[] | null = null
    sizes.forEach((size, i) => {
      const info = s.pageInfos[from + i]
      if (!info) return
      const flip = !turned && info.rotation % 180 !== 0
      const width = flip ? size.height : size.width, height = flip ? size.width : size.height
      if (info.width === width && info.height === height) return
      infos ??= [...s.pageInfos]
      infos[from + i] = { ...info, width, height }
    })
    return infos ? { pageInfos: infos } : s
  }),
  setIsLoading: (v, progress = 0) => set({ isLoading: v, loadingProgress: progress }),
  setIsSaving: (v) => set({ isSaving: v }),
  // Called for every step of a drag: it must cost nothing once it is so
  setHasUnsavedChanges: (v) => set(s => v
    ? s.hasUnsavedChanges && s.unsaved ? s : { hasUnsavedChanges: true, unsaved: true }
    : { hasUnsavedChanges: false }),
  addRecentFile: (name, size, dataUrl) => {
    const prev = get().recentFiles
    const updated = [
      { name, size, lastOpened: Date.now(), dataUrl },
      ...prev.filter(f => f.name !== name)
    ].slice(0, MAX_RECENT)
    localStorage.setItem('recentFiles', JSON.stringify(updated.map(f => ({ ...f, dataUrl: undefined }))))
    set({ recentFiles: updated })
  },
  reorderPages: (fromIdx, toIdx) => set((s) => {
    const order = [...s.pageOrder]
    const [moved] = order.splice(fromIdx, 1)
    order.splice(toIdx, 0, moved)
    return { pageOrder: order, hasUnsavedChanges: true, unsaved: true }
  }),
  rotatePage: (pageIndex, degrees) => set((s) => {
    const infos = [...s.pageInfos]
    const info = infos[pageIndex]
    if (!info) return s
    const steps = (((degrees / 90) % 4) + 4) % 4
    infos[pageIndex] = {
      ...info,
      rotation: ((info.rotation || 0) + degrees) % 360,
      // Natural display dims swap on quarter turns
      width: steps % 2 === 1 ? info.height : info.width,
      height: steps % 2 === 1 ? info.width : info.height,
    }
    // Rotate this page's annotations so they stay glued to the content.
    // For each 90° CW step in old view dims (w,h): (x,y) → (h - y, x)
    rotatePageAnnotations(pageIndex, steps, info.width, info.height)
    return { pageInfos: infos, hasUnsavedChanges: true, unsaved: true }
  }),
}))

/** The page's objects turn with it, by quarter-turns, starting from a view w × h. */
function rotatePageAnnotations(pageIndex: number, steps: number, w: number, h: number) {
  if (!steps) return
  const turned = ({ annotations, formFields }: HistoryEntry): HistoryEntry => ({
    annotations: annotations.map(a => {
      if (a.pageIndex !== pageIndex) return a
      for (let i = 0; i < steps; i++) a = turnedWithPage(a, i % 2 ? w : h)
      return a
    }),
    formFields: formFields.map(f => {
      if (f.pageIndex !== pageIndex) return f
      let r = f.rect
      for (let i = 0; i < steps; i++) r = { x: (i % 2 ? w : h) - r.y - r.height, y: r.x, width: r.height, height: r.width }
      return { ...f, rect: r, turn: ((f.turn ?? 0) + steps * 90) % 360 }
    }),
  })
  // A step that is taken back finds the page as it is now
  useAnnotationsStore.setState(s => ({ ...turned(s), past: s.past.map(turned), future: s.future.map(turned) }))
}

// ────────────────────────────────────────────────
// Annotations Store
// ────────────────────────────────────────────────
interface AnnotationsState {
  annotations: Annotation[]
  /** All that is selected, and the last of them */
  selectedIds: string[]
  selectedId: string | null
  past: HistoryEntry[]
  future: HistoryEntry[]
  formFields: FormField[]

  addAnnotation: (ann: Omit<Annotation, 'id' | 'createdAt'>) => string
  updateAnnotation: (id: string, changes: Partial<Annotation>) => void
  /** Several objects at once, each with its own change. A text box gets the size its text needs. */
  change: (patches: Record<string, Partial<Annotation>>) => void
  deleteAnnotation: (id: string) => void
  /** The user's own delete: says so, and offers it back. */
  removeAnnotation: (id: string) => void
  remove: (ids: string[]) => void
  deleteAllOnPage: (pageIndex: number) => void
  /** Stacking: annotations paint in array order, so this is a reorder. */
  reorder: (ids: string[], to: 'front' | 'back' | 'forward' | 'backward') => void
  /** Copies, slightly off the originals, and selected in their place. */
  duplicate: (ids: string[]) => void
  /** Puts in copies of objects that were cut or copied. */
  paste: (objects: Annotation[], pageIndex: number, dx: number, dy: number) => void
  selectAnnotation: (id: string | null) => void
  select: (ids: string[]) => void
  undo: () => void
  redo: () => void
  pushHistory: () => void
  /**
   * The same before a row of small steps of one thing (a slider, arrow keys):
   * together they are one step back.
   */
  remember: (what: string) => void
  /** Takes back the last pushHistory: nothing came of it. */
  forgetHistory: () => void
  clearHistory: () => void
  getPageAnnotations: (pageIndex: number) => Annotation[]

  loadFromStorage: (fileName: string) => void
  saveToStorage: (fileName: string) => void
}

/** Looks that a text box and a stretch of it can both have. */
const LOOKS = ['fontWeight', 'fontStyle', 'textDecoration', 'color'] as const
/** Where some of its words look different, they keep to their words, and a look that is given to the whole box is theirs too. */
function relooked(next: Annotation, was: Annotation, patch: Partial<Annotation>): Annotation {
  if (next.type !== 'textbox' || was.type !== 'textbox' || !was.spans || 'spans' in patch) return next
  let spans = next.content === was.content ? was.spans : respan(was.spans, was.content, next.content)
  const given = LOOKS.filter(k => k in patch)
  if (given.length) spans = spans.map(s => { const rest = { ...s }; for (const k of given) delete rest[k]; return rest }).filter(s => Object.keys(s).length > 2)
  return { ...next, spans: spans.length ? spans : undefined }
}

/** The pages that are full, and what was written when it was told */
const fullPages = new Map<number, string | null>(), FULL = 'אין בדף מקום לכל הטקסט'
/** The page with its pieces in their places. On one that lies on its side for now, down is another way. */
function inPlace(page: number) {
  const { annotations: all } = useAnnotationsStore.getState(), info = usePDFStore.getState().pageInfos[page]
  return (info?.rotation || 0) % 360 ? { all, full: false } : flowed(all, page, info?.height ?? 842)
}
/** After something on these pages has grown: see edit/flow.ts */
export function reflow(pages: number[]) {
  for (const page of new Set(pages)) {
    const { all, full } = inPlace(page), { selectedId } = useAnnotationsStore.getState(), told = fullPages.get(page)
    useAnnotationsStore.setState({ annotations: all })
    if (full) { fullPages.set(page, selectedId); if (told !== selectedId) tellFull(page) }
    else if (fullPages.delete(page)) useUIStore.setState(s => ({ toasts: s.toasts.filter(t => t.message !== FULL) }))
  }
}
/** Says that a page is full, if it is, and what can be done about it. */
export function tellFull(page: number) {
  if (!inPlace(page).full) return
  const { toasts, addToast } = useUIStore.getState(), undo = () => { import('../hooks/usePageOps').then(m => m.goOnNextPage(page)) }
  // One that is there already may be about to go: its time starts again
  if (toasts.some(t => t.message === FULL)) useUIStore.setState({ toasts: toasts.map(t => t.message === FULL ? { ...t, undo, again: (t.again ?? 0) + 1 } : t) })
  else addToast(FULL, 'warning', undo, 'להמשיך בדף חדש')
}

const chosen = (ids: string[]) => ({ selectedIds: ids, selectedId: ids[ids.length - 1] ?? null })
let row = '', rowAt = 0

function step(get: () => AnnotationsState, set: (s: Partial<AnnotationsState>) => void, from: 'past' | 'future', to: 'past' | 'future') {
  const s = get()
  // The past ends with the nearest step, the future starts with it
  const entry = from === 'past' ? s.past[s.past.length - 1] : s.future[0]
  if (!entry) return
  row = ''
  const now = { annotations: s.annotations, formFields: s.formFields }
  set({
    ...entry,
    ...(from === 'past' ? { past: s.past.slice(0, -1), future: [now, ...s.future] } : { past: [...s.past, now], future: s.future.slice(1) }),
    ...chosen(s.selectedIds.filter(id => entry.annotations.some(a => a.id === id))),
  })
  usePDFStore.getState().setHasUnsavedChanges(true)
}

export const useAnnotationsStore = create<AnnotationsState>()(subscribeWithSelector((set, get) => ({
  annotations: [],
  selectedIds: [],
  selectedId: null,
  past: [],
  future: [],
  formFields: [],

  addAnnotation: (ann) => {
    const id = uuidv4()
    const full = { ...ann, id, createdAt: Date.now() } as Annotation
    set((s) => ({ annotations: [...s.annotations, full], future: [] }))
    usePDFStore.getState().setHasUnsavedChanges(true)
    return id
  },
  updateAnnotation: (id, changes) => get().change({ [id]: changes }),
  change: (patches) => {
    const { pageInfos } = usePDFStore.getState()
    set((s) => ({
      annotations: s.annotations.map(a => {
        const patch = patches[a.id]
        if (!patch) return a
        const next = putBy(relooked({ ...a, ...patch } as Annotation, a, patch), a)
        return next.type === 'textbox' ? settled(next, pageInfos[next.pageIndex] ?? { width: 595 }) : next
      }),
      future: [],
    }))
    reflow(get().annotations.filter(a => a.flow && patches[a.id]).map(a => a.pageIndex))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },
  deleteAnnotation: (id) => {
    const gone = get().annotations.find(a => a.id === id)
    set((s) => ({ annotations: s.annotations.filter(a => a.id !== id), ...chosen(s.selectedIds.filter(x => x !== id)) }))
    if (gone?.flow) reflow([gone.pageIndex])
    usePDFStore.getState().setHasUnsavedChanges(true)
  },

  removeAnnotation: (id) => get().remove([id]),
  remove: (ids) => {
    const before = get().annotations
    const gone = before.filter(a => ids.includes(a.id))
    if (!gone.length) return
    get().pushHistory()
    // Text that replaced the page's own leaves its place covered
    set((s) => ({
      annotations: s.annotations.flatMap(a => !ids.includes(a.id) ? [a] : a.type === 'textbox' && a.cover && !a.gone ? [{ ...a, gone: true, content: '' } as TextBoxAnnotation] : []),
      ...chosen([]),
    }))
    reflow(gone.filter(a => a.flow).map(a => a.pageIndex))
    usePDFStore.getState().setHasUnsavedChanges(true)
    useUIStore.getState().addToast(gone.length > 1 ? `${gone.length} אובייקטים נמחקו מהדף` : 'נמחק מהדף', 'info', () => {
      get().pushHistory()
      set((s) => {
        const list = s.annotations.filter(a => !ids.includes(a.id))
        for (const a of gone) list.splice(Math.min(before.indexOf(a), list.length), 0, a)
        return { annotations: list }
      })
      reflow(gone.filter(a => a.flow).map(a => a.pageIndex))
      usePDFStore.getState().setHasUnsavedChanges(true)
    })
  },

  reorder: (ids, to) => {
    set((s) => {
      const list = [...s.annotations]
      const picked = list.filter(a => ids.includes(a.id))
      for (const a of to === 'front' || to === 'backward' ? picked : picked.reverse()) {
        const from = list.indexOf(a)
        // Only objects sharing the page compete, so a step moves past the next
        // one on this page and not the next one in the list
        const mates = list.map((b, i) => ({ b, i })).filter(x => x.b.pageIndex === a.pageIndex)
        const pos = mates.findIndex(x => x.i === from)
        // Nothing goes under the lines of the page itself
        const low = mates.filter(x => x.b.fixed).length
        const at = to === 'front' ? mates.length - 1 : to === 'back' ? low : to === 'forward' ? Math.min(pos + 1, mates.length - 1) : Math.max(pos - 1, low)
        list.splice(from, 1)
        list.splice(mates[at].i, 0, a)
      }
      return { annotations: list, future: [] }
    })
    usePDFStore.getState().setHasUnsavedChanges(true)
  },

  duplicate: (ids) => {
    const objects = get().annotations.filter(a => ids.includes(a.id))
    if (objects.length) get().paste(objects, objects[0].pageIndex, 14, 14)
  },
  paste: (objects, pageIndex, dx, dy) => {
    const copies = objects.map(a => {
      const copy = { ...a, ...moved(a, dx, dy), id: uuidv4(), createdAt: Date.now(), pageIndex } as Annotation
      // The page's own text is covered once; a copy is just text
      if (copy.type === 'textbox') delete copy.cover
      delete copy.flow
      return copy
    })
    set((s) => ({ annotations: [...s.annotations, ...copies], future: [], ...chosen(copies.map(a => a.id)) }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },

  deleteAllOnPage: (pageIndex) => get().remove(get().annotations.filter(a => a.pageIndex === pageIndex && isLoose(a) && !a.flow).map(a => a.id)),
  selectAnnotation: (id) => get().select(id ? [id] : []),
  select: (ids) => { const s = get().selectedIds; if (ids.length !== s.length || ids.some((id, i) => id !== s[i])) set(chosen(ids)) },

  pushHistory: () => { row = ''; set((s) => ({
    past: [...s.past.slice(-MAX_HISTORY), { annotations: s.annotations, formFields: s.formFields }],
    future: []
  })) },
  remember: (what) => {
    const now = performance.now()
    if (row !== what || now - rowAt > 1000) get().pushHistory()
    row = what
    rowAt = now
  },
  forgetHistory: () => set((s) => ({ past: s.past.slice(0, -1) })),
  undo: () => step(get, set, 'past', 'future'),
  redo: () => step(get, set, 'future', 'past'),
  clearHistory: () => set({ past: [], future: [] }),
  getPageAnnotations: (pageIndex) => get().annotations.filter(a => a.pageIndex === pageIndex),

  loadFromStorage: (fileName) => {
    try {
      const key = `pdf_annotations_${fileName}`
      const data = localStorage.getItem(key)
      if (data) {
        const parsed = JSON.parse(data)
        set({ annotations: parsed.annotations || [], formFields: parsed.formFields || [] })
      } else {
        set({ annotations: [], formFields: [] })
      }
    } catch { set({ annotations: [], formFields: [] }) }
  },
  saveToStorage: (fileName) => {
    const { annotations, formFields } = get()
    const key = `pdf_annotations_${fileName}`
    localStorage.setItem(key, JSON.stringify({ annotations, formFields, savedAt: Date.now() }))
  }
})))
