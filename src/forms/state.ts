import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { create } from 'zustand'
import { useAnnotationsStore, usePDFStore, useUIStore } from '../store'
import type { FormField } from '../store/types'
import type { Blank } from '../render/blank'
import { changed, countFields, readFields } from './read'

interface Form {
  /** Fields the document has that can be filled in */
  count: number
  /** `asking`: found, and offered. `ready`: just found. `on`: being filled in */
  state: 'none' | 'asking' | 'reading' | 'ready' | 'on'
  page: number
  /** The field being written in */
  field: string | null
}
export const useForm = create<Form>()(() => ({ count: 0, state: 'none', page: 0, field: null }))
const set = useForm.setState

const fieldsNow = () => useAnnotationsStore.getState().formFields
const put = (formFields: FormField[]) => useAnnotationsStore.setState({ formFields })
let reading: AbortController | null = null

/** A document was opened. Its fields are not touched before someone says so. */
export async function lookForForm(pdfDoc: any, goOn = false) {
  reading?.abort()
  set({ count: 0, state: 'none', page: 0, field: null })
  if (goOn) return findFields(true)
  const count = await countFields(pdfDoc).catch(e => { console.warn('no form read', e); return 0 })
  if (usePDFStore.getState().pdfDoc !== pdfDoc || !count) return
  const kept = fieldsNow()
  if (!kept.length) return set({ count, state: usePDFStore.getState().formDeclined ? 'none' : 'asking' })
  // Read by an earlier version, which knew less about them, and without asking
  if (kept.some(f => f.pdfFieldRef && f.was === undefined)) {
    if (kept.some(f => f.value)) return findFields(true)
    put([])
    return set({ count, state: 'asking' })
  }
  set({ count, state: 'on' })
}

/** Finds the fields and lays them on the pages. Answers given before stay. */
export async function findFields(quiet = false) {
  const { pdfDoc } = usePDFStore.getState()
  reading?.abort()
  const stop = reading = new AbortController()
  usePDFStore.setState({ formDeclined: false })
  if (!quiet) set({ state: 'reading', page: 0 })
  const found = await readFields(pdfDoc, page => { if (!quiet) set({ page }) }, stop.signal)
  if (stop.signal.aborted || usePDFStore.getState().pdfDoc !== pdfDoc) return
  const before = new Map(fieldsNow().map(f => [f.pdfFieldRef, f.value]))
  put(found.map(f => before.has(f.pdfFieldRef) ? { ...f, value: before.get(f.pdfFieldRef)! } : f))
  set({ count: found.length, state: !found.length ? 'none' : quiet ? 'on' : 'ready' })
  if (!found.length && !quiet) useUIStore.getState().addToast('אין במסמך הזה שדות שאפשר למלא. אפשר לכתוב עליו בכלי הטקסט', 'info')
}

/** No, thank you: the document stays as it was, and is not asked about again. */
export function leaveForm() {
  reading?.abort()
  usePDFStore.setState({ formDeclined: true })
  set({ state: 'none', field: null })
  const fields = fieldsNow()
  if (!fields.length) return
  put([])
  if (!fields.some(changed)) return
  usePDFStore.getState().setHasUnsavedChanges(true)
  useUIStore.getState().addToast('השדות הוסרו, יחד עם מה שנכתב בהם', 'info', () => { put(fields); usePDFStore.setState({ formDeclined: false }); set({ state: 'on' }) })
}

let writing: string | null = null
/** Leaving a field ends what one "undo" takes back. */
export function writingIn(id: string | null) { writing = null; set({ field: id }) }

/** Writes an answer. Fields that share a name share their answer, and of a group only one is chosen. */
export function fill(field: FormField, value: string | boolean) {
  const { pushHistory, formFields } = useAnnotationsStore.getState()
  if (field.type !== 'text' || writing !== field.id) pushHistory()
  writing = field.type === 'text' ? field.id : null
  const box = typeof value === 'boolean'
  put(formFields.map(f => {
    if (f.name !== field.name || (typeof f.value === 'boolean') !== box) return f
    const now = box ? (f.on === field.on ? value : value ? false : f.value) : value
    return f.value === now ? f : { ...f, value: now }
  }))
  usePDFStore.getState().setHasUnsavedChanges(true)
}

/** To the next field there is something to write in, or the one before. */
export function step(from: string, by: 1 | -1) {
  const { pageOrder, setCurrentPage } = usePDFStore.getState()
  const list = fieldsNow().filter(f => typeof f.value === 'string').sort((a, b) => pageOrder.indexOf(a.pageIndex) - pageOrder.indexOf(b.pageIndex))
  const next = list[list.findIndex(f => f.id === from) + by]
  if (!next) return (document.activeElement as HTMLElement)?.blur()
  const find = () => document.querySelector<HTMLElement>(`[data-field="${CSS.escape(next.id)}"]`)
  const el = find()
  if (el) return el.focus()
  // On a page that is not drawn yet
  setCurrentPage(next.pageIndex)
  let left = 40
  const wait = setInterval(() => { const el = find(); el?.focus(); if (el || !--left) clearInterval(wait) }, 50)
}

/** What the drawing of a page leaves out, because the fields on top of it show it. */
export function useBlank(pageIndex: number): Blank | undefined {
  const ids = useAnnotationsStore(useShallow(s => s.formFields.filter(f => f.pageIndex === pageIndex && f.pdfFieldRef).map(f => (typeof f.value === 'boolean' ? '1' : '0') + f.pdfFieldRef)))
  return useMemo(() => ids.length ? ids.map(id => [id.slice(1), id[0] === '1' ? false : '']) : undefined, [ids])
}
