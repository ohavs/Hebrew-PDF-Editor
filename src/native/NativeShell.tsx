import { useCallback, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { usePDFStore, useUIStore } from '../store'
import { useDocuments } from '../hooks/useDocuments'
import { persistCurrentSession } from '../hooks/useSessions'
import { useMayLeave } from '../hooks/useLeave'
import { isAndroid, setSystemBars, takeOpenedFile } from './host'
import { startedWith } from './start'
import './fonts'

async function keepUnsavedWork() {
  if (usePDFStore.getState().hasUnsavedChanges) await persistCurrentSession()
}

/** Ties the app to the system around it. Draws nothing. */
export default function NativeShell() {
  const { openBytes } = useDocuments()
  const open = useRef(openBytes)
  open.current = openBytes
  const go = useRef(useNavigate())
  const leave = useRef(useMayLeave())
  const darkMode = useUIStore(s => s.darkMode)

  // "Open with" and "share to": a file may be waiting at launch, and on
  // Android also whenever the app comes back to the front
  const openWaiting = useCallback(async () => {
    // Already in the editor, waiting for it
    const first = startedWith()
    try {
      const file = first ?? await takeOpenedFile()
      if (!file) return
      const opened = await open.current(file.data, file.name, first ? null : '/editor')
      if (!opened && first) go.current('/', { replace: true })
    } catch (e) {
      console.error(e)
      usePDFStore.getState().setIsLoading(false)
      if (first) go.current('/', { replace: true })
      useUIStore.getState().addToast('לא ניתן לפתוח את הקובץ', 'error')
    }
  }, [])

  useEffect(() => {
    openWaiting()
    if (!isAndroid) return
    const onShow = () => { if (document.visibilityState === 'visible') openWaiting() }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [openWaiting])

  useEffect(() => {
    setSystemBars(darkMode ? '#1e293b' : '#ffffff', darkMode).catch(console.error)
  }, [darkMode])

  // Closing the window asks about unsaved work, and waits for the autosave, which a closing page cannot do
  useEffect(() => {
    if (isAndroid) return
    const unlisten = getCurrentWindow().onCloseRequested(async e => {
      if (!await leave.current()) { e.preventDefault(); return }
      await keepUnsavedWork()
    })
    return () => { unlisten.then(f => f()) }
  }, [])

  return null
}
