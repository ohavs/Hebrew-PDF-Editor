import React, { useEffect, useRef, useState } from 'react'
import { useAnnotationsStore, usePDFStore, useUIStore, usePick } from './store'
import { MobilePropertiesDrawer } from './components/panels/MobilePropertiesDrawer'
import { LeftPanel } from './components/panels/LeftPanel'
import { RightPanel } from './components/panels/RightPanel'
import { PDFViewer } from './components/viewer/PDFViewer'
import { NewDocumentPanel } from './components/create/NewDocumentPanel'
import { AddPageBar } from './components/create/AddPageBar'
import { SearchBar } from './components/ui/SearchBar'
import { PDFToolsMobileSheet } from './components/tools/PDFToolsMobileSheet'
import { EditorTop } from './components/editor/EditorTop'
import { EditorBar, EditorHeader, useBack } from './components/editor/EditorPhone'
import { SignSheet } from './components/editor/SignSheet'
import { useGuardedExit } from './hooks/useLeave'
import { useKeyboard } from './hooks/useKeyboard'
import { usePasteAndDrop } from './hooks/usePasteAndDrop'
import { useDocuments } from './hooks/useDocuments'
import { useIsMobile } from './hooks/useIsMobile'
import { persistCurrentSession } from './hooks/useSessions'

/**
 * The reader and editor. The authoring area is the same screen; it just starts
 * from blank pages instead of a file, so every tool applies unchanged.
 */
export default function App({ create }: { create: boolean }) {
  const phone = useIsMobile()
  const setShowDropOverlay = useUIStore(s => s.setShowDropOverlay)
  const { openFile } = useDocuments()
  const open = useRef(openFile)
  open.current = openFile

  useKeyboard()
  useGuardedExit(useBack())
  usePasteAndDrop()

  // Leaving puts the work away at once, not at the next autosave
  useEffect(() => () => {
    if (usePDFStore.getState().hasUnsavedChanges) persistCurrentSession()
    useUIStore.setState({ activeTool: 'select', searchOpen: false, searchMatches: [], toolboxOpen: false, rightPanelOpen: false })
    useAnnotationsStore.getState().selectAnnotation(null)
  }, [])

  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setShowDropOverlay(true) }
    }
    const onDragLeave = (e: DragEvent) => { if (!e.relatedTarget) setShowDropOverlay(false) }
    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      setShowDropOverlay(false)
      const file = e.dataTransfer?.files[0]
      if (file?.type === 'application/pdf') open.current(file, null)
    }
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('dragleave', onDragLeave)
    document.addEventListener('drop', onDrop)
    return () => {
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('dragleave', onDragLeave)
      document.removeEventListener('drop', onDrop)
    }
  }, [setShowDropOverlay])

  const viewer = <PDFViewer emptyState={create ? <NewDocumentPanel /> : undefined} footer={create ? <AddPageBar /> : undefined} />

  return (
    <>
      {phone ? <PhoneEditor title={create ? 'מסמך חדש' : 'עורך PDF'}>{viewer}</PhoneEditor> : <>
        <EditorTop />
        <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
          <LeftPanel />
          {viewer}
          <RightPanel />
        </div>
      </>}
      <SearchBar />
      <SignSheet />
      {phone && <PDFToolsMobileSheet />}
    </>
  )
}

/** The page fills the screen; the bars float over it and step aside while reading. */
const PhoneEditor: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const box = useRef<HTMLDivElement>(null)
  const { pdfDoc, currentPage, pageCount, pageOrder } = usePick(usePDFStore, 'pdfDoc', 'currentPage', 'pageCount', 'pageOrder')
  const [quiet, setQuiet] = useState(false)
  const [settings, setSettings] = useState(false)
  const busy = useUIStore(s => s.activeTool !== 'select' || s.searchOpen)
  const selected = useAnnotationsStore(s => !!s.selectedId)
  const hide = quiet && !busy && !selected && !!pdfDoc

  useEffect(() => {
    const el = box.current!
    let last = 0
    // Going to the page where reading stopped is not the reader scrolling
    const opened = performance.now()
    setQuiet(false)
    const onScroll = (e: Event) => {
      const t = e.target as HTMLElement
      if (!t.classList?.contains('pdf-scroll-container')) return
      const y = t.scrollTop
      if (Math.abs(y - last) <= 8) return
      if (performance.now() - opened > 700) setQuiet(y > last && y > 60)
      last = y
    }
    // Scrolling does not bubble
    el.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => el.removeEventListener('scroll', onScroll, true)
  }, [pdfDoc])

  return (
    <div ref={box} className={`ed ${hide ? 'quiet' : ''} ${busy || selected ? 'ctxon' : ''}`}
      onClick={e => {
        // A tap on the page itself brings the bars back or sends them away
        if (busy || selected || !(e.target as HTMLElement).closest('.pdf-scroll-container')) return
        if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [data-annotation]')) return
        setQuiet(q => !q)
      }}>
      {children}
      {pdfDoc && pageCount > 0 && <div className="pno no-print">{Math.max(0, pageOrder.indexOf(currentPage)) + 1} מתוך {pageCount}</div>}
      <EditorHeader title={title} />
      <EditorBar onSettings={() => setSettings(true)} />
      <MobilePropertiesDrawer open={settings} onClose={() => setSettings(false)} />
    </div>
  )
}
