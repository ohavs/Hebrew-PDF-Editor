import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useIsPresent } from 'motion/react'
import * as m from 'motion/react-m'
import { usePDFStore, useUIStore, usePick } from '../store'
import { useEditedBytes } from '../hooks/usePageOps'
import { useStepBack } from '../components/editor/EditorPhone'
import { loadEditedForRender, renderPageCanvas } from '../components/tools/toolsShared'
import { isAndroid, isNative, listPrinters, type Printer } from '../native/host'
import { Cta, IconButton, Seg, Stepper, Toggle } from '../ui/controls'
import { calm, touch } from '../ui/motion'
import { isWide, paperCount, sides, type PrintSetup, type Size } from './compose'
import { sendToPrinter } from './send'

const LAST = 'hpdf-printer'

interface Ready { bytes: Uint8Array; doc: any; sizes: Size[] }

/** Everything about printing, with the paper itself to look at while choosing. */
export const PrintPage: React.FC = () => {
  const navigate = useNavigate()
  const back = useStepBack()
  // On its way out, the document that comes up is not one to be printed
  const here = useIsPresent()
  const { pdfDoc, isLoading, fileName } = usePick(usePDFStore, 'pdfDoc', 'isLoading', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const edited = useEditedBytes()
  const [ready, setReady] = useState<Ready | null>(null)
  const [setup, setSetup] = useState<PrintSetup>({ copies: 1, range: 'all', per: 1, color: true, duplex: false, margin: false })
  const [printers, setPrinters] = useState<Printer[]>([])
  const [printer, setPrinter] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const preview = useRef<HTMLDivElement>(null)
  const set = <K extends keyof PrintSetup>(k: K) => (v: PrintSetup[K]) => setSetup(s => ({ ...s, [k]: v }))

  useEffect(() => { if (here && !pdfDoc && !isLoading) navigate('/', { replace: true }) }, [here, pdfDoc, isLoading, navigate])

  useEffect(() => {
    if (!here || !pdfDoc || isLoading) return
    let live = true, doc: any
    void (async () => {
      const bytes = await edited({ withDecorations: true })
      doc = await loadEditedForRender(async () => bytes.slice())
      const sizes: Size[] = []
      for (let n = 1; live && n <= doc.numPages; n++) {
        const { width, height } = (await doc.getPage(n)).getViewport({ scale: 1 })
        sizes.push({ width, height })
      }
      if (live) setReady({ bytes, doc, sizes })
      else doc.destroy()
    })().catch(e => { console.error(e); addToast('לא ניתן להכין את המסמך להדפסה', 'error') })
    return () => { live = false; doc?.destroy() }
  }, [here, pdfDoc, isLoading]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isNative || isAndroid) return
    listPrinters().then(all => {
      setPrinters(all)
      const last = localStorage.getItem(LAST)
      setPrinter((all.find(p => p.name === last) ?? all.find(p => p.isDefault) ?? all[0])?.name ?? null)
    }, console.error)
  }, [])

  const papers = useMemo(() => ready ? sides(ready.sizes.length, setup) : [], [ready, setup])
  const count = paperCount(papers.length, setup)
  const total = !ready ? '…' : count === 0 ? 'אין דפים להדפסה' : count === 1 ? 'דף נייר אחד' : `${count} דפי נייר`

  const print = async () => {
    if (!ready || busy) return
    setBusy(true)
    try {
      await sendToPrinter(ready.bytes.slice(), fileName, ready.sizes, setup, printer)
      if (printer) {
        localStorage.setItem(LAST, printer)
        if (!calm()) await Promise.all([...preview.current?.children ?? []].slice(0, 6).map((el, i) => el.animate(
          [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-40px) scale(.96)', opacity: 1, offset: 0.3 }, { transform: 'translateY(760px)', opacity: 0 }],
          { duration: 760, delay: i * 90, easing: 'cubic-bezier(.5,0,.7,.4)', fill: 'both' }).finished))
        addToast('נשלח למדפסת', 'success')
        back()
      }
    } catch (e) {
      console.error(e)
      addToast('שגיאה בהדפסה', 'error')
    } finally { setBusy(false) }
  }

  return (
    <div className="print view">
      <header className="ph">
        <IconButton icon="back" label="חזור" onClick={back} />
        <b style={{ fontSize: 19 }}>הדפסה</b>
        <span className="m el grow">{fileName}</span>
      </header>
      <div className="pr">
        <div className="prs">
          {printers.length > 0 && (
            <label className="stack" style={{ gap: 6 }}><b>מדפסת</b>
              <select className="pill" value={printer ?? ''} onChange={e => setPrinter(e.target.value)}>
                {printers.map(p => <option key={p.name}>{p.name}</option>)}
              </select>
            </label>
          )}
          <div className="ln"><b>עותקים</b><Stepper label="עותקים" value={setup.copies} min={1} max={99} onChange={set('copies')} /></div>
          <Seg label="דפים" value={setup.range} onChange={set('range')} options={[{ value: 'all', label: 'הכול' }, { value: 'first', label: 'ראשון' }, { value: 'odd', label: 'אי-זוגיים' }, { value: 'even', label: 'זוגיים' }]} />
          <Seg<1 | 2 | 4> label="עמודים על כל דף" value={setup.per} onChange={set('per')} options={[{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 4, label: '4' }]} />
          <Seg<boolean> label="צבע" value={setup.color} onChange={set('color')} options={[{ value: true, label: 'צבעוני' }, { value: false, label: 'שחור-לבן' }]} />
          <div className="ln"><b>משני צידי הנייר</b><Toggle label="משני צידי הנייר" checked={setup.duplex} onChange={set('duplex')} /></div>
          {setup.duplex && !isNative && <span className="m">בחלון ההדפסה שייפתח בוחרים גם שם "הדפסה דו-צדדית"</span>}
          <div className="ln"><b>שוליים רחבים</b><Toggle label="שוליים רחבים" checked={setup.margin} onChange={set('margin')} /></div>
          <span className="grow" />
          <div className="prend">
            <div className="ln"><span className="m">סך הכול</span>
              <m.b key={total} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={touch}>{total}</m.b></div>
            <Cta onClick={print} busy={busy} disabled={!papers.length}>{busy ? (printer ? 'שולח למדפסת…' : 'מכין להדפסה…') : printer ? 'הדפסה' : 'המשך לבחירת מדפסת'}</Cta>
          </div>
        </div>
        <div ref={preview} className={`prev ${setup.color ? '' : 'bw'}`} aria-label="תצוגה מקדימה">
          {ready && papers.map((side, i) => (
            <div key={i} className={`paper n${setup.per} ${setup.margin ? 'mar' : ''} ${isWide(side, ready.sizes, setup) ? 'land' : ''}`}>
              {side.map(n => <PagePicture key={n} doc={ready.doc} n={n} />)}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Pictures are kept for as long as their document is open here. */
const drawn = new WeakMap<object, Map<number, Promise<string>>>()

/** A page, drawn when it comes near the screen. */
const PagePicture: React.FC<{ doc: any; n: number }> = ({ doc, n }) => {
  const ref = useRef<HTMLSpanElement>(null)
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!drawn.has(doc)) drawn.set(doc, new Map())
    const all = drawn.get(doc)!
    let live = true
    const draw = () => {
      if (!all.has(n)) all.set(n, renderPageCanvas(doc, n + 1, 0.95).then(c => c.toDataURL('image/jpeg', 0.85)))
      all.get(n)!.then(s => { if (live) setSrc(s) }, () => { /* the screen was left */ })
    }
    const seen = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { seen.disconnect(); draw() } }, { rootMargin: '400px' })
    // With a picture up already there is no blank to wait for
    if (ref.current) seen.observe(ref.current)
    else draw()
    return () => { live = false; seen.disconnect() }
  }, [doc, n])
  return src ? <img src={src} alt={`עמוד ${n + 1}`} /> : <span ref={ref} className="blank" />
}
