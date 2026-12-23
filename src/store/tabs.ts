import { create } from 'zustand'
import { useAnnotationsStore, usePDFStore, useUIStore } from '.'
import { stopTyping } from '../edit/gestures'
import { useEdit } from '../edit/state'
import { useForm } from '../forms/state'
import { applySizes, belongs, held, letGo, openForDrawing } from '../render/renderer'
import { useDisplay } from '../read/view'
import { passwordOf } from '../utils/lock'
import { freeName, listSessions, sessionBytes, sessionIdForName, getSession, type SessionMeta } from '../utils/sessions'
import { persistCurrentSession } from './keep'

/**
 * The open documents. One of them is on the screen, and is what the stores
 * hold; the others are parked here whole, with what can be undone in them, so
 * that going between them is instant. When they weigh too much, those not
 * looked at for the longest are let go and opened again from where they are kept.
 */
type Pdf = ReturnType<typeof usePDFStore.getState>
type Notes = ReturnType<typeof useAnnotationsStore.getState>
interface Parked { pdf: Partial<Pdf>; notes: Partial<Notes>; form: { count: number; state: ReturnType<typeof useForm.getState>['state'] }; place: Place | null; editing: boolean; at: number }
export interface Place { page: number; x: number; y: number }
export interface Tab {
  key: number
  /** Under which it is kept */
  id: string
  name: string
  unsaved: boolean
  origin: string | null
  /** Null for the one on the screen, or on its way there */
  parked: Parked | 'kept' | null
}
export const useTabs = create<{ tabs: Tab[]; active: number | null }>()(() => ({ tabs: [], active: null }))
const set = useTabs.setState, get = useTabs.getState
let next = 1

const phone = () => document.documentElement.classList.contains('phone')
const HERE = ['pdfDoc', 'pdfBytes', 'fileName', 'pageCount', 'currentPage', 'zoom', 'pageOrder', 'pageInfos', 'pageLabels', 'watermark', 'pageNumbers', 'unsaved', 'formDeclined', 'origin', 'authored'] as const

// The tab follows the document on the screen: its name, whether it is saved, and that it is gone
usePDFStore.subscribe((s, was) => {
  if (s.pdfDoc === was.pdfDoc && s.fileName === was.fileName && s.unsaved === was.unsaved && s.origin === was.origin) return
  const { tabs, active } = get()
  if (!s.pdfDoc) { if (was.pdfDoc && active !== null) set({ tabs: tabs.filter(t => t.key !== active || t.parked), active: null }); return }
  const now = { id: sessionIdForName(s.fileName), name: s.fileName, unsaved: s.unsaved, origin: s.origin, parked: null }
  if (active === null) { const key = next++; set({ tabs: [...tabs, { key, ...now }], active: key }) }
  else set({ tabs: tabs.map(t => t.key === active ? { ...t, ...now } : t) })
})

/** What was in the middle of being done ends, before the document changes under it. */
function aside() {
  stopTyping()
  useUIStore.setState({ activeTool: 'select', searchOpen: false })
  useDisplay.setState({ text: false })
  useEdit.setState({ placing: null, menu: null, note: null, over: null })
  useAnnotationsStore.getState().selectAnnotation(null)
}

function placeNow(): Place | null {
  const box = document.querySelector('.pdf-scroll-container'), { currentPage } = usePDFStore.getState()
  const page = document.getElementById(`page-${currentPage}`)?.getBoundingClientRect()
  if (!box || !page?.width) return null
  const view = box.getBoundingClientRect()
  return { page: currentPage, x: (view.left - page.left) / page.width, y: (view.top - page.top) / page.height }
}

/** What is on the screen, put away whole. */
function snapshot(): Tab[] {
  aside()
  const s = usePDFStore.getState(), a = useAnnotationsStore.getState(), f = useForm.getState(), { tabs, active } = get()
  persistCurrentSession()
  held.add(s.pdfDoc)
  const parked: Parked = {
    pdf: Object.fromEntries(HERE.map(k => [k, s[k]])),
    notes: { annotations: a.annotations, formFields: a.formFields, past: a.past, future: a.future },
    form: { count: f.count, state: f.state === 'reading' ? 'asking' : f.state },
    place: placeNow(), editing: useUIStore.getState().editing, at: Date.now(),
  }
  return lighter(tabs.map(t => t.key === active ? { ...t, parked } : t))
}

function lighter(tabs: Tab[]): Tab[] {
  // Each has a thread of its own besides its bytes
  const many = phone() ? 2 : 8
  let room = (phone() ? 40 : 160) * 1024 * 1024
  const heavy = tabs.filter(t => t.parked && t.parked !== 'kept').sort((a, b) => (b.parked as Parked).at - (a.parked as Parked).at)
    // The last one is always at hand
    .filter((t, i) => (room -= (t.parked as Parked).pdf.pdfBytes!.byteLength) < 0 && i > 0 || i >= many)
  heavy.forEach(forget)
  return tabs.map(t => heavy.includes(t) ? { ...t, parked: 'kept' as const } : t)
}
const forget = (t: Tab) => { if (t.parked && t.parked !== 'kept') letGo(t.parked.pdf.pdfDoc) }

/** Makes room for another document, which will be one to read. */
export function park() {
  if (usePDFStore.getState().pdfDoc && get().active !== null) {
    set({ tabs: snapshot(), active: null })
    usePDFStore.getState().clearPdf()
    useAnnotationsStore.setState({ annotations: [], formFields: [], past: [], future: [], selectedIds: [], selectedId: null })
  }
  useUIStore.setState({ editing: false })
}

/**
 * The same, for a document that is opened from outside the editor. On a phone
 * nothing shows there what is open, so whatever was is put away: only what is
 * opened from inside the editor stands beside another.
 */
export function startAnew() {
  park()
  if (phone()) for (const t of get().tabs) drop(t.key)
}

let place: Place | null = null
/** Where the document that has just come up was being read. Once only. */
export function takePlace() { const p = place; place = null; return p }

/** Brings a parked document to the screen. False if it has to be opened again from where it is kept. */
export function show(key: number): boolean {
  const tab = get().tabs.find(t => t.key === key)
  if (!tab || !tab.parked) return !!tab
  if (tab.parked === 'kept') return false
  const { pdf, notes, form, place: at, editing } = tab.parked
  const tabs = usePDFStore.getState().pdfDoc && get().active !== null ? snapshot() : get().tabs
  belongs(pdf.pdfDoc, openForDrawing(pdf.pdfBytes!.slice().buffer, passwordOf(pdf.pdfBytes) || undefined))
  held.delete(pdf.pdfDoc)
  place = at
  set({ tabs: tabs.map(t => t.key === key ? { ...t, parked: null } : t), active: key })
  useAnnotationsStore.setState({ ...notes, selectedIds: [], selectedId: null })
  usePDFStore.setState({ ...pdf, hasUnsavedChanges: false, isLoading: false })
  useForm.setState({ ...form, field: null })
  useUIStore.setState({ editing })
  applySizes()
  return true
}

/** The tab a kept document is opened into again. */
export function comeBack(key: number) {
  park()
  set({ tabs: get().tabs.map(t => t.key === key ? { ...t, parked: null } : t), active: key })
}

/** Takes a tab away. What was done in it is kept in the list of documents. */
export function drop(key: number) {
  const tab = get().tabs.find(t => t.key === key)
  if (tab) forget(tab)
  set(s => ({ tabs: s.tabs.filter(t => t.key !== key), active: s.active === key ? null : s.active }))
}

/** A parked document that has another name now. */
export function renameTab(id: string, name: string) {
  set({ tabs: get().tabs.map(t => {
    if (t.id !== id) return t
    if (t.parked && t.parked !== 'kept') t.parked.pdf.fileName = name
    return { ...t, id: sessionIdForName(name), name }
  }) })
}

export const tabOf = (id: string) => get().tabs.find(t => t.id === id)
/** The one to fall back on when the document on the screen goes: its neighbour. */
export function beside(key: number | null): Tab | undefined {
  const { tabs } = get(), at = tabs.findIndex(t => t.key === key)
  return at < 0 ? tabs[tabs.length - 1] : tabs[at + 1] ?? tabs[at - 1]
}

// ── Names ────────────────────────────────────────────────────────────────────
// A document is known by its name, and two files may well have the same one.
// Work that is in no file is never given up for a newcomer of that name.

/** What a file from outside holds, in short: tells whether it is the one that was opened before. */
export async function originOf(bytes: BufferSource): Promise<string> {
  // A plain http address has no digest: then every file is a stranger, and nothing is lost by that
  if (!crypto.subtle) return ''
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(sum.subarray(0, 16), b => b.toString(16).padStart(2, '0')).join('')
}

/** `name`, or the same with a number, when it belongs to an open document or to unsaved work. */
export async function nameFor(name: string): Promise<string> {
  const taken = new Set([...(await listSessions()).filter(d => !d.trashed && d.unsaved), ...get().tabs].map(d => d.id))
  return freeName(name, taken)
}

const plain = (name: string) => name.replace(/( \(\d+\))?\.pdf$/i, '')
/** The document that was opened from this same file before, if it is still known. */
export async function openedBefore(name: string, origin: string, size: number): Promise<{ tab?: Tab; kept?: SessionMeta }> {
  if (!origin) return {}
  const tab = get().tabs.find(t => t.origin === origin && plain(t.name) === plain(name))
  if (tab) return { tab }
  for (const d of await listSessions()) {
    if (d.trashed || !d.unsaved || plain(d.name) !== plain(name)) continue
    if (d.origin === origin) return { kept: d }
    if (d.origin || d.fileSize !== size) continue
    // Kept by an earlier version, which did not note where it came from
    const s = await getSession(d.id), bytes = s && await sessionBytes(s).catch(() => null)
    if (bytes && await originOf(bytes) === origin) return { kept: d }
  }
  return {}
}
