import React, { useEffect, useMemo, useRef, useState } from 'react'
import * as m from 'motion/react-m'
import { usePDFStore, useUIStore } from '../store'
import { Icon } from '../ui/Icon'
import { IconButton, Toggle } from '../ui/controls'
import { glide } from '../ui/motion'
import { ReadPages } from '../ocr/ReadPages'
import { explainEmptySearch } from '../utils/pageInspect'
import { boxesFor, choose, endSearch, search, searchWhole, step, useSearch } from './find'

const close = () => useUIStore.getState().setSearchOpen(false)

const Field: React.FC<{ onUse?: () => void; onDone?: () => void }> = ({ onUse, onDone }) => {
  const query = useSearch(s => s.query), n = useSearch(s => s.hits.length), active = useSearch(s => s.active), busy = useSearch(s => s.busy)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { const wait = setTimeout(() => ref.current?.select(), 50); return () => clearTimeout(wait) }, [])
  return (
    <div className="find-field" role="search">
      <Icon name="search" size={20} />
      <input ref={ref} value={query} placeholder="חיפוש במסמך…" aria-label="חיפוש במסמך" enterKeyHint="search" onFocus={onUse} onChange={e => { onUse?.(); search(e.target.value) }}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); if (onDone) { onDone(); e.currentTarget.blur() } }
          if (e.key === 'ArrowDown') { e.preventDefault(); step(1) }
          if (e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
          if (e.key === 'Escape') close()
        }} />
      <span className="m" role="status">{n ? `${active + 1} מתוך ${n}` : query.trim() ? busy ? '…' : 'לא נמצא' : ''}</span>
    </div>
  )
}

const Arrows: React.FC = () => {
  const none = useSearch(s => !s.hits.length)
  return <><IconButton icon="up" label="הקודם" size={20} disabled={none} onClick={() => step(-1)} /><IconButton icon="down2" label="הבא" size={20} disabled={none} onClick={() => step(1)} /></>
}

/** Every place it was found in, page by page, with the words around it. */
const Hits: React.FC<{ onPick?: () => void }> = ({ onPick }) => {
  const hits = useSearch(s => s.hits), active = useSearch(s => s.active), mute = useSearch(s => s.mute)
  const pageOrder = usePDFStore(s => s.pageOrder)
  const list = useRef<HTMLDivElement>(null)
  const [most, setMost] = useState(200)
  const query = useSearch(s => s.query)
  useEffect(() => setMost(200), [query])
  useEffect(() => { if (active >= most) setMost(active + 100) }, [active, most])
  useEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [active, hits.length > 0])
  if (mute) return <div className="m stack" data-search-explains style={{ padding: '4px 14px 12px', gap: 10, justifyItems: 'start' }}><p>{explainEmptySearch(mute)}</p><ReadPages /></div>
  if (!hits.length) return null
  return (
    <div className="hits" ref={list}>
      {hits.slice(0, most).map((h, i) => (
        <React.Fragment key={i}>
          {h.page !== hits[i - 1]?.page && <h3>דף {pageOrder.indexOf(h.page) + 1}</h3>}
          <button type="button" aria-current={i === active || undefined} dir={h.way} onClick={() => { choose(i); onPick?.() }}>{h.says[0]}<mark>{h.says[1]}</mark>{h.says[2]}</button>
        </React.Fragment>
      ))}
      {hits.length > most && <button type="button" className="more" onClick={() => setMost(most + 300)}>עוד {hits.length - most} תוצאות</button>}
    </div>
  )
}

/** On a PC: beside the document, instead of its pages. */
export const SearchPanel: React.FC = () => {
  const whole = useSearch(s => s.whole)
  useEffect(() => endSearch, [])
  return (
    <>
      <div className="row" style={{ padding: '10px 14px 0' }}><b className="grow">חיפוש</b><Arrows /><IconButton icon="x" label="סגירת החיפוש" size={20} onClick={close} /></div>
      <div style={{ padding: '6px 10px' }}><Field /></div>
      <label className="row m" style={{ padding: '0 16px 8px' }}><span className="grow">מילים שלמות בלבד</span><Toggle label="מילים שלמות בלבד" checked={whole} onChange={searchWhole} /></label>
      <Hits />
    </>
  )
}

/** On a phone: over the document, and the list folds away once a result is chosen. */
export const SearchCard: React.FC = () => {
  const [list, setList] = useState(true)
  const any = useSearch(s => s.hits.length > 0)
  useEffect(() => endSearch, [])
  return (
    <m.div className="find no-print" initial={{ y: -14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={glide}>
      <div className="row" style={{ gap: 0 }}>
        <Field onUse={() => setList(true)} onDone={() => setList(false)} />
        <IconButton icon="x" label="סגירת החיפוש" size={20} onClick={close} />
      </div>
      {any && <div className="row" style={{ gap: 0 }}><button type="button" className="tx grow" aria-expanded={list} onClick={() => setList(!list)}>{list ? 'הסתרת הרשימה' : 'כל התוצאות'}</button><Arrows /></div>}
      {list && <Hits onPick={() => { setList(false); (document.activeElement as HTMLElement | null)?.blur() }} />}
    </m.div>
  )
}

/** What was found, on the page itself. */
export const Found: React.FC<{ pageIndex: number; width: number; height: number; zoom: number }> = ({ pageIndex, width, height, zoom }) => {
  const hits = useSearch(s => s.hits), chosen = useSearch(s => s.hits[s.active])
  const here = useMemo(() => hits.filter(h => h.page === pageIndex).map(h => ({ h, boxes: boxesFor(h) })), [hits, pageIndex])
  if (!here.length) return null
  return (
    <div className="layer found" style={{ width, height, transform: `scale(${zoom})`, zIndex: 9 }}>
      {here.flatMap(({ h, boxes }, i) => boxes.map((r, k) => <i key={`${i} ${k}`} className="obj" data-chosen={h === chosen || undefined} style={{ left: r.x - 1, top: r.y, width: r.width + 2, height: r.height }} />))}
    </div>
  )
}
