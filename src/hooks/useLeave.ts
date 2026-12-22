import { useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePDFStore, useUIStore } from '../store'
import { persistCurrentSession } from '../store/keep'
import { drop, useTabs, type Tab } from '../store/tabs'
import { closeDocument, closeTab, goToTab } from './useDocuments'
import { useDownloadDocument } from './usePageOps'
import { onSystemBack } from '../native/back'
import { isNative } from '../native/host'

/**
 * Asks before leaving work that is in no file. True: go ahead. The work itself
 * stays in the documents list either way, and the question says so.
 */
export function useMayLeave() {
  const { download } = useDownloadDocument()
  const save = useRef(download)
  save.current = download
  return useCallback(async () => {
    const { unsaved, pdfDoc, fileName } = usePDFStore.getState()
    if (!unsaved || !pdfDoc) return true
    const answer = await useUIStore.getState().confirm({
      title: 'לצאת בלי לשמור לקובץ?',
      message: `השינויים ב"${fileName}" עוד לא נשמרו לקובץ. אפשר לצאת ולהמשיך אחר כך: הם מחכים ברשימת המסמכים.`,
      confirmLabel: 'שמירה לקובץ', other: 'יציאה בלי לשמור', cancelLabel: 'להמשיך לערוך',
    })
    // Said to be waiting in the list, so it is put there now
    if (answer === 'other') { persistCurrentSession(); return true }
    return answer && save.current()
  }, [])
}

/** Closing a document, from its tab. The next one comes up, and after the last the home page. */
export function useCloseTab() {
  const may = useMayLeave(), navigate = useNavigate()
  return useCallback(async (tab: Tab) => {
    // The question is asked over the document it is about
    if (tab.unsaved && tab.parked && !await goToTab(tab)) return
    if (tab.key === useTabs.getState().active && !await may()) return
    const { pdfDoc } = usePDFStore.getState()
    if (await closeTab(tab.key)) return
    navigate('/')
    // Gone once the screen has left, so it does not empty before the eyes
    setTimeout(async () => { await closeDocument(pdfDoc); if (useTabs.getState().tabs.some(t => t.key === tab.key && t.parked)) drop(tab.key) }, 500)
  }, [may, navigate])
}

/** The same question about everything that is open, before the app itself goes. */
export function useMayQuit() {
  const may = useMayLeave()
  return useCallback(async () => {
    const { tabs, active } = useTabs.getState(), unsaved = tabs.filter(t => t.unsaved)
    if (!unsaved.length || unsaved.length === 1 && unsaved[0].key === active) return may()
    const answer = await useUIStore.getState().confirm({
      title: 'לצאת בלי לשמור לקובץ?',
      message: `${unsaved.length === 1 ? 'במסמך אחד יש שינויים שעוד לא נשמרו לקובץ' : `ב־${unsaved.length} מסמכים יש שינויים שעוד לא נשמרו לקובץ`}:\n${unsaved.map(t => t.name).join('\n')}\nאפשר לצאת ולהמשיך אחר כך: הם מחכים ברשימת המסמכים.`,
      confirmLabel: 'להמשיך לערוך', cancelLabel: 'יציאה בלי לשמור',
    })
    if (!answer) return true
    if (!unsaved.some(t => t.key === active)) await goToTab(unsaved[0])
    return false
  }, [may])
}

/** The ways out the page's own buttons do not cover: closing the tab, and Android's back button. */
export function useGuardedExit(back: () => void) {
  const unsaved = usePDFStore(s => s.unsaved && !!s.pdfDoc)
  const go = useRef(back)
  go.current = back
  useEffect(() => { if (unsaved) return onSystemBack(() => go.current()) }, [unsaved])
  const any = useTabs(s => s.tabs.some(t => t.unsaved))
  useEffect(() => {
    if (!any || isNative) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [any])
}
