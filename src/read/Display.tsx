import React, { useEffect, useRef, useState } from 'react'
import * as m from 'motion/react-m'
import { usePDFStore } from '../store'
import type { ViewMode } from '../store/types'
import { linesNow } from './selection'
import { readText } from '../edit/pageText'
import { onSystemBack } from '../native/back'
import { IconButton, Stepper, Toggle } from '../ui/controls'
import { glide } from '../ui/motion'
import { ReadPages } from '../ocr/ReadPages'
import { explainEmptySearch } from '../utils/pageInspect'
import { fitToText, setDisplay, setView, useDisplay, type Paper } from './view'
import { paragraphsOf, type Paragraph } from './paragraphs'
import { eyeLine, reveal } from './reveal'

const PAPERS: Array<[Paper, string]> = [['white', 'רגיל'], ['warm', 'חם'], ['night', 'לילה']]
const Papers = () => {
  const paper = useDisplay(s => s.paper)
  return (
    <div className="looks" role="group" aria-label="צבע הנייר">
      {PAPERS.map(([id, name]) => <button key={id} type="button" aria-pressed={paper === id} onClick={() => setDisplay({ paper: id })}><span className={`leaf ${id}`}><i /><i /><i /><i /></span>{name}</button>)}
    </div>
  )
}

const VIEWS: Array<[ViewMode, string]> = [['continuous', 'ברצף'], ['single', 'דף אחר דף'], ['two-page', 'שני דפים']]
/** How the document is shown. In a small window on a PC, in a sheet on the phone. */
export const DisplayOptions: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const view = usePDFStore(s => s.viewMode), cover = useDisplay(s => s.cover)
  return (
    <div className="stack display" style={{ gap: 14 }}>
      <div className="stack" style={{ gap: 7 }}><b>צבע הנייר</b><Papers /></div>
      <div className="stack" style={{ gap: 7 }}><b>הדפים</b>
        <div className="looks" role="group" aria-label="הדפים">
          {VIEWS.map(([id, name]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}><span className={`flow ${id}`}><span className="leaf"><i /><i /><i /></span>{id !== 'single' && <span className="leaf"><i /><i /><i /></span>}</span>{name}</button>)}
        </div>
      </div>
      {view === 'two-page' && <label className="row"><span className="grow">הדף הראשון לבד, כמו כריכה</span><Toggle label="הדף הראשון לבד, כמו כריכה" checked={cover} onChange={cover => setDisplay({ cover })} /></label>}
      <div className="stack" style={{ gap: 6 }}>
        <button type="button" className="f row" onClick={() => { onDone(); fitToText() }}><span className="grow"><b>הגדלה לרוחב הטקסט</b><span className="m">השוליים יוצאים מהמסך</span></span></button>
        <button type="button" className="f row" onClick={() => { onDone(); useDisplay.setState({ text: true }) }}><span className="grow"><b>רק הטקסט</b><span className="m">בלי הדף, באותיות בגודל שנוח לך</span></span></button>
      </div>
    </div>
  )
}

interface Sheet { page: number; paragraphs: Paragraph[] | null }

/** The words of the document without its pages: they fill the screen at any size. */
export const TextOnly: React.FC = () => {
  const { pdfDoc, pageOrder, fileName } = usePDFStore.getState()
  const letters = useDisplay(s => s.letters), paper = useDisplay(s => s.paper), texts = usePDFStore(s => s.texts)
  const [sheets, setSheets] = useState<Sheet[]>(() => pageOrder.map(page => ({ page, paragraphs: null })))
  const [painted, setPainted] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const start = useRef(usePDFStore.getState().currentPage)
  const near = useRef(start.current)

  const close = () => {
    useDisplay.setState({ text: false })
    if (near.current !== start.current) requestAnimationFrame(() => reveal(near.current, { x: 0, y: 0, width: 1, height: 1 }, 'top'))
  }
  const leave = useRef(close)
  leave.current = close
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); leave.current() } }
    window.addEventListener('keydown', key, true)
    const back = onSystemBack(() => leave.current())
    return () => { window.removeEventListener('keydown', key, true); back?.() }
  }, [])
  useEffect(() => {
    let live = true
    const here = Math.max(0, pageOrder.indexOf(start.current)), order = [...pageOrder.slice(here), ...pageOrder.slice(0, here).reverse()]
    ;(async () => {
      let batch = new Map<number, Paragraph[]>(), shown = 0
      const show = () => { const ready = batch; batch = new Map(); shown = performance.now(); setSheets(all => all.map(s => ready.has(s.page) ? { ...s, paragraphs: ready.get(s.page)! } : s)) }
      for (const page of order) {
        const read = await readText(pdfDoc!, page)
        if (!live) return
        if (read.raw.painted > 0 && !read.raw.runs.length) setPainted(true)
        batch.set(page, paragraphsOf(linesNow(page, read.lines)))
        if (performance.now() - shown > 150) show()
      }
      show()
    })()
    return () => { live = false }
  }, [texts]) // eslint-disable-line react-hooks/exhaustive-deps

  // Opens where the reader is, and stays there while what is above fills up
  const settled = useRef(false)
  useEffect(() => {
    if (settled.current || !sheets.some(s => s.page === start.current && s.paragraphs)) return
    settled.current = true
    box.current!.querySelector(`[data-sheet="${start.current}"]`)?.scrollIntoView({ block: 'start' })
  }, [sheets])
  const onScroll = () => {
    const top = eyeLine(box.current!)
    for (const el of box.current!.querySelectorAll<HTMLElement>('[data-sheet]')) if (el.getBoundingClientRect().top <= top) near.current = +el.dataset.sheet!; else break
  }

  const done = sheets.every(s => s.paragraphs), empty = done && !sheets.some(s => s.paragraphs!.length)
  return (
    <m.div className={`text-only ${paper}`} role="dialog" aria-label="רק הטקסט" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={glide}>
      <header className="row">
        <IconButton icon="back" label="חזרה לדף" onClick={close} />
        <b className="el grow">{fileName}</b>
        <span className="tints" role="group" aria-label="צבע הנייר">{PAPERS.map(([id, name]) => <button key={id} type="button" className={id} aria-label={name} title={name} aria-pressed={paper === id} onClick={() => setDisplay({ paper: id })} />)}</span>
        <Stepper label="גודל האותיות" value={letters} min={12} max={44} onChange={letters => setDisplay({ letters })} />
      </header>
      <div className="scr" ref={box} onScroll={onScroll}>
        <div className="readable" style={{ fontSize: letters }}>
          {empty ? <div className="stack" style={{ gap: 14, justifyItems: 'start' }}><p>{explainEmptySearch(painted ? 'unreadable' : 'no-text')}</p><ReadPages /></div> : sheets.map((s, n) => (
            <section key={s.page} data-sheet={s.page} aria-label={`דף ${n + 1}`}>
              <small>{n + 1}</small>
              {s.paragraphs?.map((p, i) => p.kind === 'heading' ? <h3 key={i} dir={p.way} style={{ fontSize: `${Math.min(1.7, p.scale)}em` }}>{p.text}</h3>
                : p.kind === 'row' ? <div key={i} className="cells-row" dir={p.way}>{p.cells!.map((c, k) => <span key={k}>{c}</span>)}</div>
                : <p key={i} dir={p.way}>{p.text}</p>)}
            </section>
          ))}
        </div>
      </div>
    </m.div>
  )
}
