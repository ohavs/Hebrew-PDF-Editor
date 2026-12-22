import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { usePDFStore, useUIStore } from '../store'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/controls'
import { glide } from '../ui/motion'
import { eyeLine } from './reveal'
import { contentsOf, follow, goBack, goTo, headingsOf, linksOn, setBookmarks, toggleBookmark, useMine, useTrail, type Bookmark, type Entry, type Link } from './places'

/** The last heading that is not below the upper part of the screen. */
function useReading(entries: Entry[] | undefined): number {
  const [at, setAt] = useState(-1)
  const zoom = usePDFStore(s => s.zoom), pageOrder = usePDFStore(s => s.pageOrder)
  const single = usePDFStore(s => s.viewMode === 'single'), currentPage = usePDFStore(s => s.currentPage)
  useEffect(() => {
    const box = document.querySelector<HTMLElement>('.pdf-scroll-container')
    if (!box || !entries) return setAt(-1)
    let frame = 0
    const look = () => {
      frame = 0
      const line = eyeLine(box), tops = new Map<number, number>()
      let best = -1, near = -Infinity
      entries.forEach(({ target }, i) => {
        if (!target) return
        if (!tops.has(target.page)) {
          const r = document.getElementById(`page-${target.page}`)?.getBoundingClientRect()
          // Not shown, when there is one page at a time
          const { currentPage } = usePDFStore.getState(), n = pageOrder.indexOf(target.page) - pageOrder.indexOf(currentPage)
          tops.set(target.page, !r || n > 0 && !r.width ? Infinity : r.width ? r.top : n * 1e5)
        }
        const y = tops.get(target.page)! + target.y * zoom
        if (y <= line && y >= near) { near = y; best = i }
      })
      setAt(best)
    }
    const soon = () => { frame ||= requestAnimationFrame(look) }
    look()
    box.addEventListener('scroll', soon, { passive: true })
    return () => { cancelAnimationFrame(frame); box.removeEventListener('scroll', soon) }
  }, [entries, zoom, pageOrder, single && currentPage])
  return at
}

/** The contents of the document, and the places the reader marked in it. */
export const Contents: React.FC<{ onGo?: () => void }> = ({ onGo }) => {
  const pdfDoc = usePDFStore(s => s.pdfDoc), currentPage = usePDFStore(s => s.currentPage), pageOrder = usePDFStore(s => s.pageOrder)
  const mine = useMine()
  const [list, setList] = useState<{ of: 'file' | 'headings'; entries: Entry[] } | null>(null)
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set())
  useEffect(() => {
    let live = true
    setList(null)
    setClosed(new Set())
    if (pdfDoc) (async () => {
      const entries = await contentsOf(pdfDoc)
      if (!live) return
      if (entries.length) return setList({ of: 'file', entries })
      const guess = await headingsOf(pdfDoc, () => live)
      if (guess) setList({ of: 'headings', entries: guess })
    })()
    return () => { live = false }
  }, [pdfDoc])

  const place = useMemo(() => new Map(pageOrder.map((p, i) => [p, i])), [pageOrder])
  const here = place.get(currentPage) ?? 0
  const current = useReading(list?.entries)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.querySelector('[aria-current=location]')?.scrollIntoView({ block: 'nearest' }) }, [current])
  if (!pdfDoc) return <p className="m" style={{ padding: 18, textAlign: 'center' }}>כאן יופיע תוכן העניינים של המסמך.</p>

  const isMarked = mine.some(b => b.page === currentPage)
  const shown: Array<[Entry, number]> = []
  let under = Infinity
  list?.entries.forEach((e, i) => {
    if (e.depth > under) return
    under = closed.has(i) ? e.depth : Infinity
    shown.push([e, i])
  })
  const flip = (i: number) => setClosed(s => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n })
  return (
    <div className="contents" ref={ref}>
      <button type="button" className="add" aria-pressed={isMarked} onClick={() => toggleBookmark()}><Icon name="ribbon" size={20} />{isMarked ? `הסרת הסימנייה מדף ${here + 1}` : `סימנייה בדף ${here + 1}`}</button>
      {mine.length > 0 && (
        <section aria-label="הסימניות שלי">
          <h3>הסימניות שלי</h3>
          {[...mine].sort((a, b) => (place.get(a.page) ?? 0) - (place.get(b.page) ?? 0)).filter(b => place.has(b.page)).map(b => <Mine key={b.page} b={b} n={place.get(b.page)! + 1} all={mine} onGo={() => { goTo({ page: b.page, y: 0 }); onGo?.() }} />)}
        </section>
      )}
      {!list ? <p className="m" role="status" style={{ padding: 12 }}>קורא את המסמך…</p> : list.entries.length ? (
        <section aria-label="תוכן העניינים">
          <h3>{list.of === 'file' ? 'תוכן העניינים' : 'הכותרות במסמך'}</h3>
          {shown.map(([e, i]) => {
            const n = e.target ? place.get(e.target.page) : undefined, more = (list.entries[i + 1]?.depth ?? 0) > e.depth
            return (
              <div key={i} className="toc-line" style={{ paddingInlineStart: e.depth * 14 }}>
                {more ? <button type="button" className="fold-it" aria-label={closed.has(i) ? 'פתיחה' : 'סגירה'} aria-expanded={!closed.has(i)} onClick={() => flip(i)}><Icon name="down2" size={16} /></button> : <span className="fold-it" />}
                <button type="button" className="go-to" disabled={n === undefined && !e.url} aria-current={i === current ? 'location' : undefined} title={e.title}
                  onClick={() => { if (e.url) follow(e); else { goTo(e.target!); onGo?.() } }}><span className="grow" dir="auto">{e.title}</span>{n !== undefined && <small>{n + 1}</small>}</button>
              </div>
            )
          })}
        </section>
      ) : <p className="m" style={{ padding: 12 }}>אין במסמך תוכן עניינים. אפשר לסמן כאן דפים שרוצים לחזור אליהם.</p>}
    </div>
  )
}

const Mine: React.FC<{ b: Bookmark; n: number; all: Bookmark[]; onGo: () => void }> = ({ b, n, all, onGo }) => {
  const [name, setName] = useState<string | null>(null)
  const done = () => { if (name?.trim()) setBookmarks(all.map(x => x === b ? { ...b, title: name.trim() } : x)); setName(null) }
  const remove = () => { setBookmarks(all.filter(x => x !== b)); useUIStore.getState().addToast('הסימנייה הוסרה', 'info', () => setBookmarks(all)) }
  if (name !== null) return <input className="input" autoFocus aria-label="שם הסימנייה" value={name} onFocus={e => e.target.select()} onChange={e => setName(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') done(); if (e.key === 'Escape') setName(null) }} />
  return (
    <div className="toc-line">
      <button type="button" className="go-to" title={b.title} onClick={onGo}><span className="grow" dir="auto">{b.title}</span><small>{n}</small></button>
      <IconButton icon="edit" label={`שינוי השם: ${b.title}`} size={16} onClick={() => setName(b.title)} />
      <IconButton icon="trash" label={`הסרת הסימנייה: ${b.title}`} size={16} onClick={remove} />
    </div>
  )
}

/** What leads elsewhere on a page. */
export const Links: React.FC<{ pageIndex: number; zoom: number }> = ({ pageIndex, zoom }) => {
  const pdfDoc = usePDFStore(s => s.pdfDoc), turn = usePDFStore(s => s.pageInfos[pageIndex]?.rotation ?? 0)
  const reading = useUIStore(s => s.activeTool === 'select')
  const [links, setLinks] = useState<Link[]>([])
  useEffect(() => {
    let live = true
    setLinks([])
    linksOn(pdfDoc, pageIndex).then(l => { if (live) setLinks(l) }).catch(() => {})
    return () => { live = false }
  }, [pdfDoc, pageIndex, turn])
  if (!reading) return null
  return links.map((l, i) => (
    <a key={i} className="doc-link" href={l.url ?? '#'} rel="noopener noreferrer" title={l.url ?? 'מעבר למקום אחר במסמך'} aria-label={l.url ?? 'קישור בתוך המסמך'} draggable={false}
      style={{ left: l.rect.x * zoom, top: l.rect.y * zoom, width: l.rect.width * zoom, height: l.rect.height * zoom }} onClick={e => { e.preventDefault(); follow(l) }} />
  ))
}

/** The corner of a page that was marked. */
export const Ribbon: React.FC<{ pageIndex: number }> = ({ pageIndex }) => {
  const mine = useMine()
  return <AnimatePresence initial={false}>{mine.some(b => b.page === pageIndex) && (
    <m.svg className="page-ribbon" viewBox="0 0 20 34" aria-hidden="true" initial={{ y: '-100%' }} animate={{ y: 0 }} exit={{ y: '-100%' }} transition={glide}><path d="M0 0h20v34l-10-8-10 8z" /></m.svg>
  )}</AnimatePresence>
}

/** After a jump: the way back. */
export const Trail: React.FC = () => {
  const from = useTrail(s => s.from), pageOrder = usePDFStore(s => s.pageOrder)
  return <AnimatePresence>{from && (
    <m.button type="button" className="trail no-print" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }} transition={glide} onClick={goBack}>
      <Icon name="undo" size={18} />חזרה לדף {pageOrder.indexOf(from.page) + 1}
    </m.button>
  )}</AnimatePresence>
}
