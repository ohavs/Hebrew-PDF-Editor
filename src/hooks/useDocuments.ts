import { useMemo } from 'react'
import { useNavigate, type NavigateFunction } from 'react-router-dom'
import { usePDFStore, useAnnotationsStore, useUIStore } from '../store'
import { persistCurrentSession, persisted } from '../store/keep'
import { follow, useLibrary } from '../store/library'
import { beside, comeBack, drop, nameFor, openedBefore, originOf, park, renameTab, show, startAnew, tabOf, useTabs, type Tab } from '../store/tabs'
import { freeName, listSessions, renameSession, sessionIdForName, type SessionMeta } from '../utils/sessions'
import { setBookmarks, useBookmarks } from '../read/places'
import { cameFrom, originalFollows, originalOf, type Original } from '../native/original'
import { loadPDF } from './usePDF'
import { resumeSession } from './useSessions'

/** Put the open document away, with everything done to it. */
export async function closeDocument(only?: unknown) {
  const { pdfDoc, clearPdf } = usePDFStore.getState()
  if (!pdfDoc || (only && only !== pdfDoc)) return
  await persistCurrentSession()
  if (usePDFStore.getState().pdfDoc !== pdfDoc) return
  clearPdf()
  useAnnotationsStore.setState({ annotations: [], formFields: [], past: [], future: [], selectedIds: [], selectedId: null })
}

export const isOpen = (d: SessionMeta) => {
  const { pdfDoc, fileName } = usePDFStore.getState()
  return !!pdfDoc && sessionIdForName(fileName) === d.id
}

/** Goes to an open document. */
export async function goToTab(tab: Tab): Promise<boolean> {
  if (show(tab.key)) return true
  comeBack(tab.key)
  usePDFStore.getState().setIsLoading(true, 0)
  if (await resumeSession(tab.id)) return true
  usePDFStore.getState().setIsLoading(false)
  drop(tab.key)
  return false
}

/** Takes the document off the screen, and brings up the one beside it. False when it was the last. */
export async function closeTab(key: number): Promise<boolean> {
  const { active } = useTabs.getState(), after = beside(key)
  if (key !== active) { drop(key); return true }
  if (!after) return false
  if (!await goToTab(after)) return false
  drop(key)
  return true
}

/** A file from outside. Work that was done on it and is in no file yet comes back with it. */
async function fromOutside(data: ArrayBuffer | Promise<ArrayBuffer>, name: string, from?: Original | null | Promise<Original | null>) {
  const opened = await openOutside(data, name)
  if (opened && from) cameFrom(await from)
  return opened
}
async function openOutside(data: ArrayBuffer | Promise<ArrayBuffer>, name: string) {
  const bytes = await data, origin = await originOf(bytes)
  const { tab, kept } = await openedBefore(name, origin, bytes.byteLength)
  if (tab) return goToTab(tab)
  if (!kept) return loadPDF(bytes, { name, origin })
  const back = await resumeSession(kept.id)
  if (back) useUIStore.getState().addToast('נפתח עם השינויים שעוד לא שמרת לקובץ', 'info', () => { park(); loadPDF(bytes, { name }) }, 'לפתוח בלעדיהם')
  return back
}

function documents(navigate: NavigateFunction) {
  /** Go first and load there: the screen answers the finger at once. */
  const go = async (to: string | null, load: () => Promise<unknown>) => {
    const { active } = useTabs.getState(), inside = /^#\/(editor|create)/.test(location.hash)
    if (inside) park()
    else startAnew()
    usePDFStore.getState().setIsLoading(true, 0)
    if (to) navigate(to)
    const loaded = await load()
    if (!loaded) {
      usePDFStore.getState().setIsLoading(false)
      useLibrary.getState().setHero(null)
      // Back to what was there before
      const tab = useTabs.getState().tabs.find(t => t.key === active)
      if (to && !(inside && tab)) navigate('/', { replace: true })
      if (tab?.parked) await goToTab(tab)
    }
    return !!loaded
  }

  return {
    openFile: (file: File, to: string | null = '/editor') => go(to, () => fromOutside(file.arrayBuffer(), file.name, originalOf(file))),
    openBytes: (data: ArrayBuffer | Promise<ArrayBuffer>, name: string, to: string | null = '/editor', from?: Original | null) => go(to, () => fromOutside(data, name, from)),
    openUrl: (url: string) => go('/editor', () => loadPDF(url)),
    openSaved: async (d: SessionMeta, to: string | null = '/editor') => {
      const tab = tabOf(d.id)
      if (!tab) return go(to, () => resumeSession(d.id))
      if (to) navigate(to)
      return tab.parked ? goToTab(tab) : true
    },
  }
}

/** Opening documents, from anywhere, and going to where they are used. */
export function useDocuments() {
  const navigate = useNavigate()
  return useMemo(() => documents(navigate), [navigate])
}

/** Gives a document another name; one that is taken gets a number. The name it has now, or null if it is gone. */
export async function renameDocument(from: string, to: string): Promise<string | null> {
  const id = sessionIdForName(from), onScreen = () => !!usePDFStore.getState().pdfDoc && usePDFStore.getState().fileName === from
  await (onScreen() ? persistCurrentSession() : persisted())
  const others = [...(await listSessions()).filter(d => !d.trashed), ...useTabs.getState().tabs].map(d => d.id).filter(x => x !== id)
  const name = freeName(`${to.trim().replace(/\.pdf$/i, '')}.pdf`, new Set(others)), next = sessionIdForName(name)
  if (!await renameSession(id, name)) return null
  if (next !== id) {
    follow(id, next)
    const { [id]: marks } = useBookmarks.getState().all
    if (marks) { setBookmarks(marks, next); setBookmarks([], id) }
  }
  if (onScreen()) usePDFStore.setState({ fileName: name })
  else renameTab(id, name)
  originalFollows(from, name)
  await useLibrary.getState().refresh()
  return name
}

/** To the recycle bin, with everything done to it so far. */
export async function trashDocument(d: SessionMeta) {
  const tab = tabOf(d.id)
  if (tab?.parked) { await persisted(); drop(tab.key) }
  if (isOpen(d)) await closeDocument()
  return useLibrary.getState().trash(d.id)
}
