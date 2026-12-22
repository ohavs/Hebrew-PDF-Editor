import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePDFStore, useAnnotationsStore, useUIStore, usePick } from '../../store'
import { useMayLeave } from '../../hooks/useLeave'
import { useInsertImage } from '../../hooks/useInsertImage'
import { useDownloadDocument } from '../../hooks/usePageOps'
import { closeDocument } from '../../hooks/useDocuments'
import { computeFitZoom } from '../../utils/fitZoom'
import type { ToolType } from '../../store/types'
import { Icon, type IconName } from '../../ui/Icon'
import { IconButton, Tile } from '../../ui/controls'
import { useBack } from './EditorPhone'
import { findFields, useForm } from '../../forms/state'
import { EDIT_TOOLS } from './tools'
import { Popover } from '../../ui/Popover'
import { DisplayOptions } from '../../read/Display'
import { turnPage } from '../../read/view'
import { toggleBookmark, useMine } from '../../read/places'
import { OptionsRow } from '../../edit/Options'
import { useTarget } from '../../edit/target'

const ROW: Array<ToolType | null> = ['select', null, 'text', 'signature', 'highlight', 'draw', 'redact', null, 'edit-text', 'eraser', 'image', 'comment', 'shapes', 'stamp', null]

/** The PC editor's three rows: the document, the tools, and what the tool needs. */
export const EditorTop: React.FC = () => {
  const navigate = useNavigate()
  const back = useBack()
  const may = useMayLeave()
  const { pdfDoc, fileName, zoom, setZoom, currentPage, setCurrentPage, pageCount, unsaved } = usePick(usePDFStore, 'pdfDoc', 'fileName', 'zoom', 'setZoom', 'currentPage', 'setCurrentPage', 'pageCount', 'unsaved')
  const pageOrder = usePDFStore(s => s.pageOrder), at = pageOrder.indexOf(currentPage)
  const { past, future, undo, redo } = usePick(useAnnotationsStore, 'past', 'future', 'undo', 'redo')
  const { activeTool, setTool, toolboxOpen, setToolboxOpen, searchOpen, setSearchOpen, setSettingsOpen, rightPanelOpen, setRightPanelOpen } = usePick(useUIStore, 'activeTool', 'setTool', 'toolboxOpen', 'setToolboxOpen', 'searchOpen', 'setSearchOpen', 'setSettingsOpen', 'rightPanelOpen', 'setRightPanelOpen')
  const { insertImageFiles } = useInsertImage()
  const { download, share } = useDownloadDocument()
  const { kind, objects } = useTarget()
  const form = useForm()
  const isMarked = useMine().some(b => b.page === currentPage)
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState<string | null>(null)
  const images = useRef<HTMLInputElement>(null)
  const eye = useRef<HTMLSpanElement>(null)
  const [shows, setShows] = useState(false)

  const pick = (id: ToolType) => {
    // A picture is an action, not a mode: choose the file, then move it about
    if (id === 'image') { setTool('select'); images.current?.click(); return }
    setTool(id)
  }
  const finish = async (how: () => Promise<boolean>) => { setBusy(true); try { await how() } finally { setBusy(false) } }
  const close = async () => {
    if (!await may()) return
    navigate('/')
    // Gone once the screen has left, so it does not empty before the eyes
    setTimeout(() => closeDocument(pdfDoc), 500)
  }
  const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()

  const tool = (key: string, label: string, icon: IconName, on: boolean, run: () => void, disabled = !pdfDoc, group = 'tool') => (
    <button key={key} type="button" className="k" aria-pressed={on} disabled={disabled} onClick={run}>
      {on && <Tile group={group} />}<Icon name={icon} />{label}
    </button>
  )

  return (
    <div className="ed-top no-print">
      <div className="tabs">
        <IconButton icon="back" label="חזור" onClick={back} />
        <IconButton icon="home" label="דף ראשי" onClick={async () => { if (await may()) navigate('/') }} />
        {pdfDoc && (
          <div className="tab">
            <span className="el">{fileName}</span>
            {unsaved && <span title="יש שינויים שעוד לא נשמרו לקובץ" style={{ width: 8, height: 8, borderRadius: 9, background: 'var(--fill)', flex: 'none', marginInlineStart: 4 }} />}
            <IconButton icon="x" label="סגירת הלשונית" size={16} onClick={close} />
          </div>
        )}
        <span className="grow" />
        {pdfDoc && <>
          <IconButton icon="undo" label="בטל (Ctrl+Z)" disabled={!past.length} onClick={undo} />
          <IconButton icon="redo" label="בצע שוב (Ctrl+Y)" disabled={!future.length} onClick={redo} />
          <IconButton icon="share" label="שתף" disabled={busy} onClick={() => finish(share)} />
          <button type="button" className="pill" onClick={() => navigate('/print')}><Icon name="print" />הדפסה</button>
          <button type="button" className="pill dark-pill" disabled={busy} onClick={() => finish(download)}><Icon name="down" />שמירה</button>
        </>}
      </div>

      <div className="ed-tools" role="toolbar" aria-label="כלים" onWheel={e => { if (e.deltaY) e.currentTarget.scrollLeft += e.deltaY }}>
        {ROW.map((id, i) => id === null ? <hr key={i} />
          : tool(id, EDIT_TOOLS[id].label, EDIT_TOOLS[id].icon, id !== 'image' && activeTool === id, () => pick(id), !pdfDoc && id !== 'select'))}
        {tool('toolbox', 'כלי PDF', 'tools', toolboxOpen, () => setToolboxOpen(!toolboxOpen), false, 'toolbox')}
        {form.count > 0 && tool('form', 'טופס', 'form', form.state === 'on' || form.state === 'ready', () => form.state === 'none' || form.state === 'asking' ? findFields() : form.state !== 'reading' && useForm.setState({ state: form.state === 'on' ? 'ready' : 'on' }), false, 'form')}
        <span className="grow" />
        {tool('search', 'חיפוש', 'search', searchOpen, () => setSearchOpen(!searchOpen), !pdfDoc, 'search')}
        <input ref={images} type="file" accept="image/*" multiple hidden
          onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; insertImageFiles(files) }} />
      </div>

      <div className="ctx">
        {pdfDoc && <OptionsRow />}
        {pdfDoc && kind && <IconButton icon="sliders" label="הגדרות הכלי" on={rightPanelOpen} onClick={() => setRightPanelOpen(!rightPanelOpen)} />}
        {(!pdfDoc || !kind || !objects.length) && <span className="el m">{EDIT_TOOLS[activeTool]?.hint || EDIT_TOOLS.select.hint}</span>}
        <span className="grow" />
        {pdfDoc && <>
          <span className="row" style={{ gap: 2 }}>
            <IconButton icon="back" label="הקודם" size={18} disabled={at <= 0} onClick={() => turnPage(-1)} />
            <input className="input num" aria-label="עמוד" dir="ltr" inputMode="numeric" style={{ width: 52, padding: 0, textAlign: 'center' }}
              value={typed ?? String(at + 1)} onChange={e => setTyped(e.target.value)} onFocus={e => { setTyped(String(at + 1)); e.target.select() }}
              onBlur={() => setTyped(null)}
              onKeyDown={e => { if (e.key === 'Enter') { const n = parseInt(typed ?? ''); if (n) setCurrentPage(pageOrder[Math.max(0, Math.min(pageOrder.length, n) - 1)]); e.currentTarget.blur() } }} />
            <span className="m">מתוך {pageCount}</span>
            <IconButton icon="next" label="הבא" size={18} disabled={at >= pageCount - 1} onClick={() => turnPage(1)} />
          </span>
          <span className="row" style={{ gap: 2 }}>
            <IconButton icon="zoomout" label="הקטן" size={20} onClick={() => setZoom(zoom - 0.1)} />
            <select aria-label="גודל התצוגה" value="" dir="ltr" onChange={e => {
              const v = e.target.value, fit = v === 'fit-width' || v === 'fit-page' ? computeFitZoom(v === 'fit-width' ? 'width' : 'page') : parseFloat(v)
              if (fit) setZoom(fit)
            }}>
              <option value="" disabled>{Math.round(zoom * 100)}%</option>
              <option value="fit-width">התאם רוחב</option>
              <option value="fit-page">התאם דף</option>
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map(v => <option key={v} value={v}>{v * 100}%</option>)}
            </select>
            <IconButton icon="zoomin" label="הגדל" size={20} onClick={() => setZoom(zoom + 0.1)} />
          </span>
          <IconButton icon="ribbon" label={isMarked ? 'הסרת הסימנייה מהדף (B)' : 'סימנייה בדף הזה (B)'} size={20} on={isMarked} onClick={() => toggleBookmark()} />
          <span ref={eye}><IconButton icon="book" label="תצוגה" on={shows} onClick={() => setShows(!shows)} /></span>
          {shows && <Popover anchor={eye.current!} onClose={() => setShows(false)} label="תצוגה" className="wide"><DisplayOptions onDone={() => setShows(false)} /></Popover>}
          <IconButton icon="full" label="מסך מלא" size={20} onClick={fullscreen} />
        </>}
        <IconButton icon="gear" label="הגדרות" onClick={() => setSettingsOpen(true)} />
      </div>
    </div>
  )
}
