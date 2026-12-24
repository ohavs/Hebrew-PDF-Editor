import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { usePDFStore, useAnnotationsStore, useUIStore, usePick } from '../../store'
import { useMayLeave } from '../../hooks/useLeave'
import { useInsertImage } from '../../hooks/useInsertImage'
import { useDownloadDocument } from '../../hooks/usePageOps'
import { TOOL_GROUPS } from '../../tools/catalog'
import type { ToolType } from '../../store/types'
import { Icon, type IconName } from '../../ui/Icon'
import { IconButton, Tile } from '../../ui/controls'
import { Shelf } from '../../shell/Shelf'
import { Sheet } from '../../ui/Sheet'
import { glide } from '../../ui/motion'
import { PageListPanel } from '../panels/PageListPanel'
import { DisplayOptions } from '../../read/Display'
import { Contents } from '../../read/Contents'
import { SelectionActions } from '../../read/SelectionLayer'
import { useSelected } from '../../read/selection'
import { ObjectRow, OptionsRow } from '../../edit/Options'
import { keepCaret } from '../../edit/fields'
import { useTarget } from '../../edit/target'
import { stopTyping } from '../../edit/gestures'
import { FieldRow } from '../../forms/FormBar'
import { findFields, useForm } from '../../forms/state'
import { EDIT_TOOLS } from './tools'
import { OpenDocuments, TabCount } from './Tabs'
import { useTabs } from '../../store/tabs'

/** Goes back a step, or home when this was the first thing opened. */
export function useStepBack() {
  const navigate = useNavigate()
  return () => window.history.state?.idx > 0 ? navigate(-1) : navigate('/')
}
/** The same out of the editor, after asking about unsaved work. */
export function useBack() {
  const step = useStepBack()
  const may = useMayLeave()
  return async () => { if (await may()) step() }
}

export const EditorHeader: React.FC<{ title: string }> = ({ title }) => {
  const back = useBack()
  const { pdfDoc, fileName } = usePick(usePDFStore, 'pdfDoc', 'fileName')
  const { past, undo } = usePick(useAnnotationsStore, 'past', 'undo')
  const { download } = useDownloadDocument()
  const [busy, setBusy] = useState(false)
  const [more, setMore] = useState(false)
  const [switching, setSwitching] = useState(false)
  const save = async () => { setBusy(true); try { await download() } finally { setBusy(false) } }
  return (
    <>
      <header className="ph vh no-print">
        <IconButton icon="back" label="חזור" onClick={back} />
        <b className="el grow">{fileName || title}</b>
        {pdfDoc && <>
          <IconButton icon="undo" label="בטל" disabled={!past.length} onClick={undo} />
          <IconButton icon="down" label="הורד" disabled={busy} onClick={save} />
        </>}
        <TabCount onClick={() => setSwitching(true)} />
        <IconButton icon="more" label="עוד" onClick={() => setMore(true)} />
      </header>
      <MoreSheet open={more} onClose={() => setMore(false)} title={fileName || title} switching={switching} onSwitched={() => setSwitching(false)} />
    </>
  )
}

const BAR: ToolType[] = ['signature', 'text', 'highlight', 'draw', 'redact']
const NAMES: Partial<Record<ToolType, string>> = { highlight: 'סימון', draw: 'עט' }

export const EditorBar: React.FC<{ onSettings: () => void }> = ({ onSettings }) => {
  const { activeTool, setTool } = usePick(useUIStore, 'activeTool', 'setTool')
  const selected = useAnnotationsStore(s => s.selectedId)
  const { kind } = useTarget()
  const pdfDoc = usePDFStore(s => s.pdfDoc)
  const field = useForm(s => !!s.field)
  const marked = useSelected(s => s.from !== null)
  const row = activeTool !== 'select' || !!selected || field || marked
  return (
    <nav className="nav vb no-print" aria-label="כלים">
      <AnimatePresence initial={false}>
        {row && (
          <m.div key="ctx" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={glide} style={{ overflow: 'hidden' }}>
            <div className={`ctx${marked && !field && activeTool === 'select' ? ' evenly' : ''}`} {...keepCaret}>
              {field ? <FieldRow /> : marked && activeTool === 'select' ? <SelectionActions close /> : <>
              {kind ? <OptionsRow narrow /> : <span className="el grow">{EDIT_TOOLS[activeTool]?.hint}</span>}
              {kind && <IconButton icon="sliders" label="הגדרות כלי" onClick={onSettings} />}
              {selected && <ObjectRow />}
              {(activeTool !== 'select' || selected) && <IconButton icon="check" label="סיום" onClick={() => { stopTyping(); if (activeTool !== 'select') setTool('select'); useAnnotationsStore.getState().select([]) }} />}
              </>}
            </div>
          </m.div>
        )}
      </AnimatePresence>
      <div className="bar">
        {BAR.map(id => {
          const on = activeTool === id
          return (
            <button key={id} type="button" aria-pressed={on} disabled={!pdfDoc} onClick={() => setTool(on ? 'select' : id)}>
              <span>{on && <Tile group="bar" />}<Icon name={EDIT_TOOLS[id].icon} /></span>{NAMES[id] ?? EDIT_TOOLS[id].label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

const REST: ToolType[] = ['edit-text', 'eraser', 'image', 'comment', 'shapes', 'stamp']

const MoreSheet: React.FC<{ open: boolean; onClose: () => void; title: string; switching: boolean; onSwitched: () => void }> = ({ open, onClose, title, switching, onSwitched }) => {
  const navigate = useNavigate()
  const { pdfDoc, pageCount } = usePick(usePDFStore, 'pdfDoc', 'pageCount')
  const { setTool, setSearchOpen, setSettingsOpen, setToolboxOpen, setToolboxCategory } = usePick(useUIStore, 'setTool', 'setSearchOpen', 'setSettingsOpen', 'setToolboxOpen', 'setToolboxCategory')
  const { insertImageFiles } = useInsertImage()
  const { share } = useDownloadDocument()
  const may = useMayLeave()
  const [pages, setPages] = useState(false)
  const [contents, setContents] = useState(false)
  const [display, setDisplay] = useState(false)
  const [docs, setDocs] = useState(false)
  const several = useTabs(s => s.tabs.length > 1)
  const form = useForm(s => s.count > 0 && s.state === 'none')
  const images = useRef<HTMLInputElement>(null)
  const act = (key: string, label: string, icon: IconName, run: () => void, needs = true) => (
    <button key={key} type="button" disabled={needs && !pdfDoc} onClick={() => { onClose(); run() }}><Icon name={icon} size={24} />{label}</button>
  )
  return (
    <>
      <Sheet open={open} onClose={onClose} label="עוד">
        <h2 className="el">{title}</h2>
        <div className="acts two">
          {act('share', 'שתף', 'share', share)}
          {act('print', 'הדפס', 'print', () => navigate('/print'))}
          {act('pages', 'דפים', 'pages', () => setPages(true))}
          {act('contents', 'תוכן וסימניות', 'list', () => setContents(true))}
          {act('display', 'תצוגה', 'book', () => setDisplay(true))}
          {act('docs', several ? 'מסמכים פתוחים' : 'מסמך נוסף', 'file', () => setDocs(true))}
          {act('search', 'חיפוש', 'search', () => setSearchOpen(true))}
          {form && act('form', 'מילוי הטופס', 'form', () => findFields())}
          {act('home', 'דף הבית', 'home', async () => { if (await may()) navigate('/') }, false)}
          {act('settings', 'הגדרות', 'gear', () => setSettingsOpen(true), false)}
        </div>
        <div className="acts two">
          {REST.map(id => act(id, EDIT_TOOLS[id].label, EDIT_TOOLS[id].icon, () => id === 'image' ? (setTool('select'), images.current?.click()) : setTool(id)))}
        </div>
        {TOOL_GROUPS.map(({ group, label, tools }) => (
          <Shelf key={group} title={label} tone={group === 'pages' ? 'mint' : group === 'convert' ? 'ink' : 'plain'} tools={tools.filter(t => t.id !== 'sign')}
            onPick={id => { onClose(); setToolboxCategory(id); setToolboxOpen(true) }} />
        ))}
      </Sheet>
      <Sheet open={docs || switching} onClose={() => { setDocs(false); onSwitched() }} label="מסמכים פתוחים">
        <OpenDocuments onDone={() => { setDocs(false); onSwitched() }} />
      </Sheet>
      <Sheet open={display && !!pdfDoc} onClose={() => setDisplay(false)} label="תצוגה">
        <DisplayOptions onDone={() => setDisplay(false)} />
      </Sheet>
      <Sheet open={contents && !!pdfDoc} onClose={() => setContents(false)} label="תוכן וסימניות">
        <Contents onGo={() => setContents(false)} />
      </Sheet>
      <Sheet open={pages && !!pdfDoc} onClose={() => setPages(false)} label="דפים">
        <h2>{pageCount} דפים</h2>
        <p className="m">גוררים מהידית כדי לשנות סדר. לחיצה על דף מגדילה אותו.</p>
        <PageListPanel onNavigate={() => setPages(false)} />
      </Sheet>
      <input ref={images} type="file" accept="image/*" multiple hidden
        onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; insertImageFiles(files) }} />
    </>
  )
}
