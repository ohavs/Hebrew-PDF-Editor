import { create, type StoreApi, type UseBoundStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useLibrary } from './library'
import { subscribeWithSelector } from 'zustand/middleware'
import { v4 as uuidv4 } from 'uuid'
import type {
  ToolType, ViewMode, SidePanel, Annotation, FormField,
  PageInfo, HistoryEntry, AlignType, ShapeType, HighlightColor
} from './types'
import { ensureAnnotationFonts } from '../utils/textUtils'
import type { Guide } from '../utils/snapping'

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
  sidePanel: SidePanel
  rightPanelOpen: boolean
  darkMode: boolean
  isFullscreen: boolean
  isMobileMenuOpen: boolean
  showDropOverlay: boolean
  toasts: Array<{ id: string; message: string; type: 'info'|'success'|'error'|'warning'; undo?: () => void }>
  toolboxOpen: boolean
  toolboxCategory: string
  settingsOpen: boolean
  searchOpen: boolean
  searchMatches: Array<{ pageIndex: number; rect: { x: number; y: number; width: number; height: number }; snippet: string }>
  searchActiveIdx: number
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
    resolve: ((v: string | null) => void) | null
  }

  // Tool properties
  drawColor: string
  drawWidth: number
  drawOpacity: number
  shapeType: ShapeType
  shapeFill: string
  shapeStroke: string
  shapeWidth: number
  highlightColor: string
  highlightOpacity: number
  stampText: string
  stampColor: string
  stampIsHebrew: boolean

  // Text tool
  textFont: string
  textSize: number
  textBold: boolean
  textItalic: boolean
  textUnderline: boolean
  textColor: string
  textAlign: AlignType
  textDirection: 'rtl' | 'ltr' | 'auto'

  // Settings
  authorName: string
  autoSaveInterval: number
  dateFormat: 'gregorian' | 'hebrew'

  // Saved signatures
  savedSignatures: Array<{ id: string; name: string; imageData: string }>
  addSavedSignature: (sig: { name: string; imageData: string }) => void
  removeSavedSignature: (id: string) => void

  setTool: (tool: ToolType) => void
  setSidePanel: (panel: SidePanel) => void
  toggleSidePanel: (panel: SidePanel) => void
  setRightPanelOpen: (open: boolean) => void
  toggleDarkMode: () => void
  setFullscreen: (v: boolean) => void
  setMobileMenuOpen: (v: boolean) => void
  setShowDropOverlay: (v: boolean) => void
  addToast: (message: string, type?: 'info'|'success'|'error'|'warning', undo?: () => void) => void
  removeToast: (id: string) => void
  setToolboxOpen: (v: boolean) => void
  setToolboxCategory: (cat: string) => void
  setSettingsOpen: (v: boolean) => void
  /** Alignment lines to draw while an object is being dragged. */
  alignGuides: Guide[]
  alignGuidesPage: number
  setAlignGuides: (guides: Guide[], pageIndex: number) => void
  /**
   * A text box that should open for typing as soon as it mounts. Used when a
   * box is created to replace existing text: it arrives pre-filled, so the
   * empty-box auto-focus does not apply, but editing is the whole point.
   */
  pendingEditId: string | null
  setPendingEditId: (id: string | null) => void
  setSearchOpen: (v: boolean) => void
  setSearchMatches: (m: UIState['searchMatches']) => void
  setSearchActiveIdx: (i: number) => void
  setMergeItems: (items: UIState['mergeItems']) => void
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
    hint?: string
  }) => Promise<string | null>
  resolvePrompt: (v: string | null) => void
  setDrawColor: (c: string) => void
  setDrawWidth: (w: number) => void
  setDrawOpacity: (o: number) => void
  setShapeType: (t: ShapeType) => void
  setShapeFill: (c: string) => void
  setShapeStroke: (c: string) => void
  setShapeWidth: (w: number) => void
  setHighlightColor: (c: string) => void
  setHighlightOpacity: (o: number) => void
  setStampText: (t: string) => void
  setStampColor: (c: string) => void
  setStampIsHebrew: (v: boolean) => void
  setTextFont: (f: string) => void
  setTextSize: (s: number) => void
  setTextBold: (v: boolean) => void
  setTextItalic: (v: boolean) => void
  setTextUnderline: (v: boolean) => void
  setTextColor: (c: string) => void
  setTextAlign: (a: AlignType) => void
  setTextDirection: (d: 'rtl'|'ltr'|'auto') => void
  setAuthorName: (n: string) => void
  setAutoSaveInterval: (n: number) => void
  setDateFormat: (f: 'gregorian'|'hebrew') => void
}

export const useUIStore = create<UIState>()((set) => ({
  activeTool: 'select',
  sidePanel: 'thumbnails',
  rightPanelOpen: false,
  darkMode: localStorage.getItem('darkMode') === 'true',
  isFullscreen: false,
  isMobileMenuOpen: false,
  showDropOverlay: false,
  toasts: [],
  toolboxOpen: false,
  toolboxCategory: 'organize',
  settingsOpen: false,
  alignGuides: [],
  alignGuidesPage: -1,
  pendingEditId: null,
  searchOpen: false,
  searchMatches: [],
  searchActiveIdx: 0,
  mergeItems: [],
  mergePageOrder: [],
  confirmDialog: {
    open: false, title: '', message: '', confirmLabel: 'אישור', cancelLabel: 'ביטול',
    danger: false, other: '', resolve: null,
  },
  promptDialog: {
    open: false, title: '', value: '', suffix: '',
    password: false, confirmLabel: 'אישור', hint: '', resolve: null,
  },

  drawColor: '#ef4444',
  drawWidth: 3,
  drawOpacity: 1,
  shapeType: 'rect',
  shapeFill: 'transparent',
  shapeStroke: '#2563eb',
  shapeWidth: 2,
  highlightColor: 'rgba(255,235,59,0.45)',
  highlightOpacity: 0.45,
  stampText: 'אושר',
  stampColor: '#dc2626',
  stampIsHebrew: true,

  textFont: 'Heebo',
  textSize: 16,
  textBold: false,
  textItalic: false,
  textUnderline: false,
  textColor: '#0f172a',
  textAlign: 'right',
  textDirection: 'auto',

  authorName: localStorage.getItem('authorName') || '',
  autoSaveInterval: 30,
  dateFormat: 'gregorian',

  savedSignatures: JSON.parse(localStorage.getItem('savedSignatures') || '[]'),

  setTool: (tool) => {
    if (tool === 'text') ensureAnnotationFonts()
    if (tool === 'redact' && !localStorage.getItem('redactWarned')) {
      localStorage.setItem('redactWarned', '1')
      setTimeout(() => useUIStore.getState().addToast('שים לב: הכיסוי מסתיר ויזואלית בלבד — הטקסט המקורי נשאר בקובץ', 'warning'), 300)
    }
    set({ activeTool: tool })
  },
  setSidePanel: (panel) => set({ sidePanel: panel }),
  toggleSidePanel: (panel) => set((s) => ({ sidePanel: s.sidePanel === panel ? null : panel })),
  setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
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
  addToast: (message, type = 'info', undo) => {
    // The result sheet on screen already says that it worked
    if (type === 'success' && useLibrary.getState().result) return
    const id = uuidv4()
    set((s) => ({ toasts: [...s.toasts, { id, message, type, undo }].slice(-3) }))
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) }))
    }, undo ? 6000 : 3500)
  },
  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) })),
  setToolboxOpen: (v) => set({ toolboxOpen: v }),
  setToolboxCategory: (cat) => set({ toolboxCategory: cat }),
  setSettingsOpen: (v) => set({ settingsOpen: v }),
  setAlignGuides: (guides, pageIndex) => set({ alignGuides: guides, alignGuidesPage: pageIndex }),
  setPendingEditId: (id) => set({ pendingEditId: id }),
  setSearchOpen: (v) => set(v ? { searchOpen: true } : { searchOpen: false, searchMatches: [], searchActiveIdx: 0 }),
  setSearchMatches: (m) => set({ searchMatches: m, searchActiveIdx: 0 }),
  setSearchActiveIdx: (i) => set({ searchActiveIdx: i }),
  setMergeItems: (items) => set({ mergeItems: items }),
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
        resolve,
      },
    })
  }),
  resolvePrompt: (v) => set((s) => {
    s.promptDialog.resolve?.(v)
    return { promptDialog: { ...s.promptDialog, open: false, resolve: null } }
  }),
  setDrawColor: (c) => set({ drawColor: c }),
  setDrawWidth: (w) => set({ drawWidth: w }),
  setDrawOpacity: (o) => set({ drawOpacity: o }),
  setShapeType: (t) => set({ shapeType: t }),
  setShapeFill: (c) => set({ shapeFill: c }),
  setShapeStroke: (c) => set({ shapeStroke: c }),
  setShapeWidth: (w) => set({ shapeWidth: w }),
  setHighlightColor: (c) => set({ highlightColor: c }),
  setHighlightOpacity: (o) => set({ highlightOpacity: o }),
  setStampText: (t) => set({ stampText: t }),
  setStampColor: (c) => set({ stampColor: c }),
  setStampIsHebrew: (v) => set({ stampIsHebrew: v }),
  setTextFont: (f) => set({ textFont: f }),
  setTextSize: (s) => set({ textSize: s }),
  setTextBold: (v) => set({ textBold: v }),
  setTextItalic: (v) => set({ textItalic: v }),
  setTextUnderline: (v) => set({ textUnderline: v }),
  setTextColor: (c) => set({ textColor: c }),
  setTextAlign: (a) => set({ textAlign: a }),
  setTextDirection: (d) => set({ textDirection: d }),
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
  recentFiles: Array<{ name: string; size: number; lastOpened: number; dataUrl?: string }>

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
  recentFiles: JSON.parse(localStorage.getItem('recentFiles') || '[]'),

  setPdfDoc: (doc, bytes, name, pageCount) => {
    const order = Array.from({ length: pageCount }, (_, i) => i)
    const infos: PageInfo[] = order.map(i => ({ index: i, width: 595, height: 842, rotation: 0, scale: 1 }))
    // A watermark or numbering belongs to the document it was put on, and
    // stays through that document's own rebuilds
    if (name !== get().fileName) set({ watermark: null, pageNumbers: null })
    // The same document again: a tool rebuilt it
    const rebuilt = !!get().pdfDoc && name === get().fileName
    set({ unsaved: rebuilt, pdfDoc: doc, pdfBytes: bytes, fileName: name, pageCount, pageOrder: order, pageInfos: infos, pageLabels: new Array(pageCount).fill(null), currentPage: 0, hasUnsavedChanges: false })
  },
  clearPdf: () => set({ pdfDoc: null, pdfBytes: null, fileName: '', pageCount: 0, currentPage: 0, pageOrder: [], pageInfos: [], pageLabels: [], watermark: null, pageNumbers: null, hasUnsavedChanges: false, unsaved: false }),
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

/**
 * Rotate all annotations on a page by `steps` quarter-turns clockwise,
 * starting from a view of size (w, h), so they track the rotated content.
 * One CW step maps a display point (x, y) → (h − y, x).
 */
function rotatePageAnnotations(pageIndex: number, steps: number, w: number, h: number) {
  if (steps === 0) return
  const state = useAnnotationsStore.getState()
  const rotPoint = (p: { x: number; y: number }, vh: number) => ({ x: vh - p.y, y: p.x })
  const rotRect = (r: { x: number; y: number; width: number; height: number }, vh: number) => ({
    x: vh - r.y - r.height, y: r.x, width: r.height, height: r.width,
  })

  const updated = state.annotations.map(a => {
    if (a.pageIndex !== pageIndex) return a
    let vw = w, vh = h
    let ann: any = { ...a }
    for (let s = 0; s < steps; s++) {
      if ('rect' in ann && ann.rect) ann = { ...ann, rect: rotRect(ann.rect, vh) }
      if ('points' in ann && ann.points) ann = { ...ann, points: ann.points.map((p: any) => rotPoint(p, vh)) }
      if ('position' in ann && ann.position) ann = { ...ann, position: rotPoint(ann.position, vh) }
      ;[vw, vh] = [vh, vw]
    }
    return ann
  })
  useAnnotationsStore.setState({ annotations: updated })
}

// ────────────────────────────────────────────────
// Annotations Store
// ────────────────────────────────────────────────
interface AnnotationsState {
  annotations: Annotation[]
  selectedId: string | null
  past: HistoryEntry[]
  future: HistoryEntry[]
  formFields: FormField[]

  addAnnotation: (ann: Omit<Annotation, 'id' | 'createdAt'>) => string
  updateAnnotation: (id: string, changes: Partial<Annotation>) => void
  deleteAnnotation: (id: string) => void
  /** The user's own delete: says so, and offers it back. */
  removeAnnotation: (id: string) => void
  deleteAllOnPage: (pageIndex: number) => void
  /** Stacking: annotations paint in array order, so this is a reorder. */
  reorderAnnotation: (id: string, to: 'front' | 'back' | 'forward' | 'backward') => void
  /** Copy an object slightly offset from the original, and select the copy. */
  duplicateAnnotation: (id: string) => string | null
  /** Move an object by a delta in natural page units. */
  nudgeAnnotation: (id: string, dx: number, dy: number) => void
  selectAnnotation: (id: string | null) => void
  undo: () => void
  redo: () => void
  pushHistory: () => void
  clearHistory: () => void
  getPageAnnotations: (pageIndex: number) => Annotation[]

  addFormField: (field: Omit<FormField, 'id'>) => string
  updateFormField: (id: string, changes: Partial<FormField>) => void
  deleteFormField: (id: string) => void
  getPageFormFields: (pageIndex: number) => FormField[]
  clearFormData: () => void
  importFormFields: (fields: FormField[]) => void

  loadFromStorage: (fileName: string) => void
  saveToStorage: (fileName: string) => void
}

export const useAnnotationsStore = create<AnnotationsState>()(subscribeWithSelector((set, get) => ({
  annotations: [],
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
  updateAnnotation: (id, changes) => {
    set((s) => ({
      annotations: s.annotations.map(a => a.id === id ? { ...a, ...changes } as Annotation : a),
      future: []
    }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },
  deleteAnnotation: (id) => {
    set((s) => ({ annotations: s.annotations.filter(a => a.id !== id), selectedId: s.selectedId === id ? null : s.selectedId }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },

  removeAnnotation: (id) => {
    const gone = get().annotations.find(a => a.id === id)
    if (!gone) return
    get().pushHistory()
    get().deleteAnnotation(id)
    useUIStore.getState().addToast('נמחק מהדף', 'info', () => {
      const list = get().annotations
      if (list.some(a => a.id === id)) return
      get().pushHistory()
      set({ annotations: [...list, gone] })
      usePDFStore.getState().setHasUnsavedChanges(true)
    })
  },

  reorderAnnotation: (id, to) => {
    set((s) => {
      const list = [...s.annotations]
      const from = list.findIndex(a => a.id === id)
      if (from < 0) return {}
      // Only objects sharing the page compete for stacking, so a step moves
      // past the next one ON THIS PAGE, not the next one in the array
      const page = list[from].pageIndex
      const samePage = list.map((a, i) => ({ a, i })).filter(x => x.a.pageIndex === page)
      const pos = samePage.findIndex(x => x.i === from)
      let targetIndex: number
      if (to === 'front') targetIndex = samePage[samePage.length - 1].i
      else if (to === 'back') targetIndex = samePage[0].i
      else if (to === 'forward') targetIndex = samePage[Math.min(pos + 1, samePage.length - 1)].i
      else targetIndex = samePage[Math.max(pos - 1, 0)].i
      if (targetIndex === from) return {}
      const [moved] = list.splice(from, 1)
      list.splice(targetIndex, 0, moved)
      return { annotations: list, future: [] }
    })
    usePDFStore.getState().setHasUnsavedChanges(true)
  },

  duplicateAnnotation: (id) => {
    const original = get().annotations.find(a => a.id === id)
    if (!original) return null
    const copy: any = { ...original, id: uuidv4(), createdAt: Date.now() }
    if ('rect' in copy && copy.rect) copy.rect = { ...copy.rect, x: copy.rect.x + 14, y: copy.rect.y + 14 }
    if ('position' in copy && copy.position) copy.position = { x: copy.position.x + 14, y: copy.position.y + 14 }
    if ('points' in copy && Array.isArray(copy.points)) copy.points = copy.points.map((p: any) => ({ x: p.x + 14, y: p.y + 14 }))
    set((s) => ({ annotations: [...s.annotations, copy], selectedId: copy.id, future: [] }))
    usePDFStore.getState().setHasUnsavedChanges(true)
    return copy.id
  },

  nudgeAnnotation: (id, dx, dy) => {
    set((s) => ({
      annotations: s.annotations.map(a => {
        if (a.id !== id) return a
        const next: any = { ...a }
        if (next.rect) next.rect = { ...next.rect, x: next.rect.x + dx, y: next.rect.y + dy }
        else if (next.position) next.position = { x: next.position.x + dx, y: next.position.y + dy }
        else if (Array.isArray(next.points)) next.points = next.points.map((p: any) => ({ x: p.x + dx, y: p.y + dy }))
        return next
      }),
      future: [],
    }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },
  deleteAllOnPage: (pageIndex) => {
    set((s) => ({ annotations: s.annotations.filter(a => a.pageIndex !== pageIndex) }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },
  selectAnnotation: (id) => set({ selectedId: id }),

  pushHistory: () => set((s) => ({
    past: [...s.past.slice(-MAX_HISTORY), { annotations: s.annotations, formFields: s.formFields }],
    future: []
  })),
  undo: () => set((s) => {
    if (!s.past.length) return s
    const prev = s.past[s.past.length - 1]
    return {
      past: s.past.slice(0, -1),
      future: [{ annotations: s.annotations, formFields: s.formFields }, ...s.future],
      annotations: prev.annotations,
      formFields: prev.formFields
    }
  }),
  redo: () => set((s) => {
    if (!s.future.length) return s
    const next = s.future[0]
    return {
      past: [...s.past, { annotations: s.annotations, formFields: s.formFields }],
      future: s.future.slice(1),
      annotations: next.annotations,
      formFields: next.formFields
    }
  }),
  clearHistory: () => set({ past: [], future: [] }),
  getPageAnnotations: (pageIndex) => get().annotations.filter(a => a.pageIndex === pageIndex),

  // Every form mutation marks the document dirty — autosave only persists
  // when that flag is set, so without it a filled-in form was lost on reload.
  addFormField: (field) => {
    const id = uuidv4()
    set((s) => ({ formFields: [...s.formFields, { ...field, id }] }))
    usePDFStore.getState().setHasUnsavedChanges(true)
    return id
  },
  updateFormField: (id, changes) => {
    set((s) => ({ formFields: s.formFields.map(f => f.id === id ? { ...f, ...changes } : f) }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },
  deleteFormField: (id) => {
    set((s) => ({ formFields: s.formFields.filter(f => f.id !== id) }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },
  getPageFormFields: (pageIndex) => get().formFields.filter(f => f.pageIndex === pageIndex),
  clearFormData: () => {
    set((s) => ({ formFields: s.formFields.map(f => ({ ...f, value: f.type === 'checkbox' ? false : '' })) }))
    usePDFStore.getState().setHasUnsavedChanges(true)
  },
  importFormFields: (fields) => {
    set({ formFields: fields })
    usePDFStore.getState().setHasUnsavedChanges(true)
  },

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
