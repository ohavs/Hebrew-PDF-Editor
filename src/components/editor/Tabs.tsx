import React, { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePDFStore, usePick } from '../../store'
import { useLibrary } from '../../store/library'
import { useTabs, type Tab } from '../../store/tabs'
import { pickFor } from '../../native/original'
import { goToTab, useDocuments } from '../../hooks/useDocuments'
import { useCloseTab } from '../../hooks/useLeave'
import { DocRow, Thumb, pagesText, useDocActions } from '../../shell/Docs'
import { Icon } from '../../ui/Icon'
import { IconButton } from '../../ui/controls'
import { Popover } from '../../ui/Popover'

const Unsaved = () => <i className="unsaved" role="img" aria-label="יש שינויים שעוד לא נשמרו לקובץ" title="יש שינויים שעוד לא נשמרו לקובץ" />

/** The open documents, as tabs on the PC. */
export const TabStrip: React.FC<{ create: boolean }> = ({ create }) => {
  const { tabs, active } = useTabs()
  const documents = useLibrary(s => s.documents)
  const { rename } = useDocActions()
  const loading = usePDFStore(s => s.isLoading && !s.pdfDoc)
  const close = useCloseTab()
  const navigate = useNavigate()
  const strip = useRef<HTMLDivElement>(null), plus = useRef<HTMLSpanElement>(null)
  const [adding, setAdding] = useState(false)
  useEffect(() => { strip.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [active])
  const blank = create && active === null && !loading
  return (
    <>
      <div className="strip" role="tablist" aria-label="מסמכים פתוחים" ref={strip}
        onKeyDown={e => {
          const by = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0, all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')]
          if (by) { e.stopPropagation(); all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus() }
        }}>
        {tabs.map(t => (
          <div key={t.key} className={`tab ${t.key === active ? '' : 'idle'}`} onAuxClick={e => { if (e.button === 1) close(t) }} onMouseDown={e => { if (e.button === 1) e.preventDefault() }}>
            <button type="button" role="tab" aria-selected={t.key === active} tabIndex={t.key === active || active === null ? 0 : -1} title={t.key === active ? `${t.name}\nלחיצה כפולה לשינוי השם` : t.name} onClick={() => { if (t.key !== active) goToTab(t) }}
              onDoubleClick={() => { const d = documents.find(d => d.id === t.id); if (d && t.key === active) rename(d) }}>
              <span className="el">{t.name}</span>{t.unsaved && <Unsaved />}
            </button>
            <IconButton icon="x" label={t.key === active ? 'סגירת הלשונית' : `סגירת ${t.name}`} size={16} onClick={() => close(t)} />
          </div>
        ))}
        {(blank || loading && active === null) && <div className="tab"><button type="button" role="tab" aria-selected><span className="el">{blank ? 'מסמך חדש' : 'פותח…'}</span></button></div>}
      </div>
      {(tabs.length > 0 || blank) && <span ref={plus}><IconButton icon="plus" label="פתיחת מסמך נוסף" on={adding} onClick={() => setAdding(!adding)} /></span>}
      {adding && <Popover anchor={plus.current!} onClose={() => setAdding(false)} label="פתיחת מסמך נוסף" className="wide"><Another onDone={() => setAdding(false)} onNew={() => navigate('/create')} /></Popover>}
    </>
  )
}

/** Where another document comes from. */
const Another: React.FC<{ onDone: () => void; onNew: () => void }> = ({ onDone, onNew }) => {
  const { openFile, openSaved } = useDocuments()
  const file = useRef<HTMLInputElement>(null)
  const open = useTabs(s => s.tabs), documents = useLibrary(s => s.documents)
  const others = documents.filter(d => !open.some(t => t.id === d.id)).slice(0, 5)
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row">
        <button type="button" className="pill dark-pill grow" onClick={() => pickFor(file.current!)}><Icon name="open" />פתיחת קובץ</button>
        <button type="button" className="pill grow" onClick={() => { onDone(); onNew() }}><Icon name="plus" />מסמך חדש</button>
      </div>
      <input ref={file} type="file" accept=".pdf,application/pdf" hidden aria-label="קובץ PDF נוסף"
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { onDone(); openFile(f, '/editor') } }} />
      {others.length > 0 && <><b>אחרונים</b><div className="stack" style={{ gap: 2 }}>{others.map(d => <DocRow key={d.id} d={d} onOpen={() => { onDone(); openSaved(d, '/editor') }} />)}</div></>}
    </div>
  )
}

/** The same on the phone: how many are open, and a sheet to go between them. */
export const TabCount: React.FC<{ onClick: () => void }> = ({ onClick }) => {
  const n = useTabs(s => s.tabs.length)
  return n > 1 ? <button type="button" className="ib" aria-label={`${n} מסמכים פתוחים`} onClick={onClick}><span className="count">{n}</span></button> : null
}

export const OpenDocuments: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const { tabs, active } = useTabs()
  const navigate = useNavigate()
  const close = useCloseTab()
  const documents = useLibrary(s => s.documents)
  const { fileName } = usePick(usePDFStore, 'fileName')
  const row = (t: Tab) => {
    const d = documents.find(d => d.id === t.id)
    return (
      <div className="f" key={t.key} data-tab={t.key} aria-current={t.key === active || undefined}>
        <button type="button" className="row grow" onClick={() => { onDone(); if (t.key !== active) goToTab(t) }}>
          <span className="th"><Thumb d={d ?? { thumbnail: '' }} /></span>
          <span className="grow"><b className="el">{t.name}</b><span className="m">{t.key === active ? 'על המסך עכשיו' : d ? pagesText(d.pageCount) : ''}{t.unsaved ? ' · לא נשמר לקובץ' : ''}</span></span>
        </button>
        <IconButton icon="x" label={`סגירת ${t.name}`} onClick={() => { if (t.key === active) onDone(); close(t) }} />
      </div>
    )
  }
  return (
    <div className="stack" style={{ gap: 14 }} data-open={fileName}>
      <h2>{tabs.length > 1 ? 'מסמכים פתוחים' : 'מסמך נוסף'}</h2>
      {tabs.length > 1 && <div className="stack" style={{ gap: 6 }}>{tabs.map(row)}</div>}
      <Another onDone={onDone} onNew={() => navigate('/create')} />
    </div>
  )
}

