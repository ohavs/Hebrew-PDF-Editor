import { useCallback, useEffect, useRef } from 'react'
import { usePDFStore, useUIStore } from '../store'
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
    return answer === 'other' || (answer && save.current())
  }, [])
}

/** The ways out the page's own buttons do not cover: closing the tab, and Android's back button. */
export function useGuardedExit(back: () => void) {
  const unsaved = usePDFStore(s => s.unsaved && !!s.pdfDoc)
  const go = useRef(back)
  go.current = back
  useEffect(() => { if (unsaved) return onSystemBack(() => go.current()) }, [unsaved])
  useEffect(() => {
    if (!unsaved || isNative) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved])
}
