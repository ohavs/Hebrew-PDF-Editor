import { useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { usePDFStore, useUIStore } from '../store'
import { usePDF } from '../hooks/usePDF'
import { persistCurrentSession } from '../hooks/useSessions'
import { isAndroid, setSystemBars, takeOpenedFile } from './host'
import './fonts'

async function keepUnsavedWork() {
  if (usePDFStore.getState().hasUnsavedChanges) await persistCurrentSession()
}

/** Ties the app to the system around it. Draws nothing. */
export default function NativeShell() {
  const navigate = useNavigate()
  const { loadPDF } = usePDF()
  const darkMode = useUIStore(s => s.darkMode)

  // "Open with" and "share to": a file may be waiting at launch, and on
  // Android also whenever the app comes back to the front
  const openWaiting = useCallback(async () => {
    try {
      const file = await takeOpenedFile()
      if (!file) return
      await keepUnsavedWork()
      navigate('/editor')
      await loadPDF(file.data, { name: file.name })
    } catch (e) {
      console.error(e)
      useUIStore.getState().addToast('לא ניתן לפתוח את הקובץ', 'error')
    }
  }, [loadPDF, navigate])

  useEffect(() => {
    openWaiting()
    if (!isAndroid) return
    const onShow = () => { if (document.visibilityState === 'visible') openWaiting() }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [openWaiting])

  useEffect(() => {
    setSystemBars(darkMode ? '#0f172a' : '#ffffff', darkMode).catch(console.error)
  }, [darkMode])

  // Closing the window waits for the autosave, which a closing page cannot do
  useEffect(() => {
    if (isAndroid) return
    const unlisten = getCurrentWindow().onCloseRequested(keepUnsavedWork)
    return () => { unlisten.then(f => f()) }
  }, [])

  return null
}
