import { AnimatePresence } from 'motion/react'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigationType, type Location } from 'react-router-dom'
import { useAnnotationsStore, usePDFStore, useUIStore, usePick } from './store'
import { LeftPanel } from './components/panels/LeftPanel'
import { Badge, ContextMenu } from './edit/ContextMenu'
import { useSelected } from './read/selection'
import { OptionsCard, OptionsSheet } from './edit/Options'
import { stopTyping, tapWasUsed } from './edit/gestures'
import { useEdit } from './edit/state'
import { FormBar } from './forms/FormBar'
import { useForm } from './forms/state'
import { PDFViewer } from './components/viewer/PDFViewer'
import { NewDocumentPanel } from './components/create/NewDocumentPanel'
import { AddPageBar } from './components/create/AddPageBar'
import { TextOnly } from './read/Display'
import { useDisplay } from './read/view'
import { Trail } from './read/Contents'
import { justJumped } from './read/reveal'
import { SearchCard } from './read/Search'
import { PDFToolsMobileSheet } from './components/tools/PDFToolsMobileSheet'
import { EditorTop } from './components/editor/EditorTop'
import { EditorBar, EditorHeader, useBack } from './components/editor/EditorPhone'
import { SignSheet } from './components/editor/SignSheet'
import { useGuardedExit } from './hooks/useLeave'
import { useKeyboard } from './hooks/useKeyboard'
import { usePasteAndDrop } from './hooks/usePasteAndDrop'
import { goToTab, useDocuments } from './hooks/useDocuments'
import { beside, park, startAnew } from './store/tabs'
import { useIsMobile } from './hooks/useIsMobile'
import { persistCurrentSession } from './store/keep'

/**
 * The reader and editor. The authoring area is the same screen; it just starts
 * from blank pages instead of a file, so every tool applies unchanged.
 * `location` is its own: on the way out it is still the one it had, and going
 * on from a new document (to print it) is not asking for another.
 */
export default function App({ location }: { location: Location }) {
  const create = location.pathname === '/create'
  const phone = useIsMobile()
  const setShowDropOverlay = useUIStore(s => s.setShowDropOverlay)
  const { openFile } = useDocuments()
  const open = useRef(openFile)
  open.current = openFile

  // A new document begins with nothing on the screen, and coming back to the
  // editor with documents open, one of them is
  const how = useNavigationType()
  const arrived = useRef(false)
  useLayoutEffect(() => {
    const inside = arrived.current
    arrived.current = true
    if (create && how === 'PUSH') return inside ? park() : startAnew()
    const { pdfDoc, isLoading } = usePDFStore.getState(), last = beside(null)
    if (!create && !pdfDoc && !isLoading && last) goToTab(last)
  }, [create, location.key]) // eslint-disable-line react-hooks/exhaustive-deps

  useKeyboard()
  useGuardedExit(useBack())
  usePasteAndDrop()

  // Leaving puts the work away at once, not at the next autosave
  useEffect(() => () => {
    stopTyping()
    if (usePDFStore.getState().hasUnsavedChanges) persistCurrentSession()
    useUIStore.setState({ activeTool: 'select', searchOpen: false, toolboxOpen: false })
    useDisplay.setState({ text: false })
    useEdit.setState({ placing: null, menu: null, note: null, over: null })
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

  const searchOpen = useUIStore(s => s.searchOpen), hasDoc = usePDFStore(s => !!s.pdfDoc), text = useDisplay(s => s.text), authored = usePDFStore(s => s.authored)
  const viewer = <PDFViewer emptyState={create ? <NewDocumentPanel /> : undefined} footer={authored ? <AddPageBar /> : undefined} />

  return (
    <>
      {phone ? <PhoneEditor title={create ? 'מסמך חדש' : 'עורך PDF'}>{viewer}</PhoneEditor> : <>
        <EditorTop create={create} />
        <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
          <LeftPanel />
          {viewer}
          <OptionsCard />
        </div>
      </>}
      <FormBar />
      {phone && hasDoc && searchOpen && <SearchCard />}
      <Trail />
      <AnimatePresence>{text && hasDoc && <TextOnly />}</AnimatePresence>
      <SignSheet />
      <ContextMenu />
      <Badge />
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
  const writing = useEdit(s => !!s.typing), field = useForm(s => !!s.field)
  const marked = useSelected(s => s.from !== null)
  const working = busy || !!field || selected || marked
  const hide = quiet && !working && !!pdfDoc
  // The bars are there when the work is done, however the page moved during it
  useEffect(() => { if (working) return () => setQuiet(false) }, [working])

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
      if (performance.now() - opened > 700 && !justJumped()) setQuiet(y > last && y > 60)
      last = y
    }
    // Scrolling does not bubble
    el.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => el.removeEventListener('scroll', onScroll, true)
  }, [pdfDoc])

  return (
    <div ref={box} className={`ed ${hide ? 'quiet' : ''} ${working ? 'ctxon' : ''} ${writing || field ? 'writing' : ''}`}
      onClick={e => {
        // A tap on the page itself brings the bars back or sends them away
        if (busy || selected || marked || tapWasUsed() || !(e.target as HTMLElement).closest('.pdf-scroll-container')) return
        if ((e.target as HTMLElement).closest('button, a, input, select, textarea, [data-object], [data-ui]')) return
        setQuiet(q => !q)
      }}>
      {children}
      {pdfDoc && pageCount > 0 && <div className="pno no-print">{Math.max(0, pageOrder.indexOf(currentPage)) + 1} מתוך {pageCount}</div>}
      <EditorHeader title={title} />
      <EditorBar onSettings={() => setSettings(true)} />
      <OptionsSheet open={settings} onClose={() => setSettings(false)} />
    </div>
  )
}
