import React, { useEffect, useState } from 'react'
import { useAnnotationsStore, usePDFStore, useUIStore, usePick } from '../../../store'
import { pagesWithoutText, useReading } from '../../../ocr/document'
import { ReadPages } from '../../../ocr/ReadPages'
import { KINDS, type Kind } from '../../../privacy/details'
import { coverDetails, findDetails, type Detail } from '../../../privacy/find'
import { useWaiting } from '../../../privacy/waiting'
import { reveal } from '../../../read/reveal'
import { Icon } from '../../../ui/Icon'
import { EmptyHint, InfoBar, Notice, PrimaryButton, Spinner, ToolSide } from '../toolsShared'

const where = ({ places }: Detail, pageOrder: number[]) => {
  const pages = [...new Set(places.map(p => pageOrder.indexOf(p.page) + 1))]
  return `${pages.length === 1 ? 'דף' : 'דפים'} ${pages.slice(0, 5).join(', ')}${pages.length > 5 ? ` ועוד ${pages.length - 5}` : ''}${places.length > pages.length ? ` · ${places.length} פעמים` : ''}`
}

/** Finds identity numbers, telephones and the like, and covers those that are left ticked. */
export const HidePanel: React.FC = () => {
  const { pdfDoc, pageOrder, texts } = usePick(usePDFStore, 'pdfDoc', 'pageOrder', 'texts')
  const annotations = useAnnotationsStore(s => s.annotations)
  const { styles, addToast } = usePick(useUIStore, 'styles', 'addToast'), { erase } = styles.redact
  const reading = useReading(s => !!s.doc)
  const [words, setWords] = useState<string[]>([]), [word, setWord] = useState('')
  const [found, setFound] = useState<Detail[] | null>(null)
  /** Those that were ticked otherwise than they come: companies are known to all, and of some numbers there is no telling, so they come without */
  const [other, setOther] = useState<Set<string>>(new Set())
  const [pictures, setPictures] = useState(0), [busy, setBusy] = useState(false), [covered, setCovered] = useState(0)

  useEffect(() => { setFound(null); setOther(new Set()); setCovered(0); setWords([]) }, [pdfDoc])
  useEffect(() => {
    let live = true
    // While something is dragged over the page this comes many times in a second
    const soon = setTimeout(() => findDetails(words, () => live).then(f => { if (live && f) setFound(f) }), found ? 150 : 0)
    return () => { live = false; clearTimeout(soon) }
  }, [pdfDoc, pageOrder, texts, words, annotations]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true
    if (pdfDoc && !reading) pagesWithoutText(() => live).then(p => { if (live) setPictures(p.length) })
    return () => { live = false }
  }, [pdfDoc, texts, reading])

  const on = (d: Detail) => (d.kind !== 'company' && d.kind !== 'maybe') !== other.has(d.id)
  const flip = (ds: Detail[]) => setOther(was => { const now = new Set(was); ds.forEach(d => now.has(d.id) ? now.delete(d.id) : now.add(d.id)); return now })
  const chosen = (found ?? []).filter(on), places = chosen.reduce((n, d) => n + d.places.length, 0)
  const waiting = !!pdfDoc && places > 0
  useEffect(() => { useWaiting.setState({ waiting }); return () => useWaiting.setState({ waiting: false }) }, [waiting])
  if (!pdfDoc) return <EmptyHint />
  const kinds = (Object.keys(KINDS) as Kind[]).map(kind => ({ kind, all: (found ?? []).filter(d => d.kind === kind) })).filter(g => g.all.length)

  const add = () => { const w = word.trim(); if (!w) return; if (!words.includes(w)) setWords([...words, w]); setWord('') }
  const cover = async () => {
    setBusy(true)
    try {
      if (!await coverDetails(chosen)) return
      setCovered(places)
      addToast(places === 1 ? 'הפרט כוסה' : `כוסו ${places} מקומות`, 'success')
    } catch (e) { console.error(e); addToast('הכיסוי לא הצליח', 'error') } finally { setBusy(false) }
  }

  return (
    <div className="panel">
      {!found ? <div className="row"><Spinner /><span className="m">מחפש פרטים אישיים…</span></div>
        : !found.length ? <InfoBar text={covered ? 'כל מה שנמצא כוסה. כדאי לעבור על הדפים בעין לפני ששולחים.' : 'לא נמצאו פרטים אישיים בטקסט של המסמך.'} />
        : kinds.map(({ kind, all }) => {
          const every = all.every(on)
          return (
            <section key={kind} className="ticks" aria-label={KINDS[kind]}>
              <div className="row"><h3 className="grow">{KINDS[kind]}</h3>
                {all.length > 1 && <button type="button" className="pill" onClick={() => flip(all.filter(d => on(d) === every))}>{every ? 'ביטול הבחירה' : 'בחירת הכול'}</button>}</div>
              {all.map(d => (
                <button key={d.id} type="button" role="checkbox" aria-checked={on(d)} aria-label={d.says[1]} className="tick"
                  onClick={() => { flip([d]); const { page, pieces: [p] } = d.places[0]; reveal(page, { ...p.line, x: p.from, width: p.to - p.from }) }}>
                  <i><Icon name="check" /></i>
                  <span className="grow"><span dir={/[a-z]/i.test(d.says[0] + d.says[2]) && !/[א-ת]/.test(d.says.join('')) ? 'ltr' : 'rtl'}>{d.says[0]}<bdi>{d.says[1]}</bdi>{d.says[2]}</span><span className="m">{where(d, pageOrder)}</span></span>
                </button>))}
            </section>)
        })}

      <ToolSide>
        <form className="stack" style={{ gap: 6 }} onSubmit={e => { e.preventDefault(); add() }}>
          <label htmlFor="hide-word"><b>שם או מילה נוספת לכיסוי</b></label>
          <span className="row"><input id="hide-word" className="t" value={word} dir="auto" autoComplete="off" placeholder="למשל שם משפחה" onChange={e => setWord(e.target.value)} />
            <button type="submit" className="pill" disabled={!word.trim()}>הוספה</button></span>
          {words.length > 0 && <span className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{words.map(w => <button key={w} type="button" className="pill" aria-label={`הסרת ${w}`} onClick={() => setWords(words.filter(x => x !== w))}><bdi>{w}</bdi><Icon name="x" size={14} /></button>)}</span>}
        </form>
        {(pictures > 0 || reading) && <Notice><p style={{ margin: '0 0 10px' }}>{reading ? 'הטקסט בדפים הסרוקים מזוהה עכשיו.' : `${pictures === 1 ? 'דף אחד הוא תמונה' : `${pictures} דפים הם תמונות`}, ולכן עוד לא חיפשתי שם.`}</p><ReadPages /></Notice>}
        {!!chosen.length && <PrimaryButton onClick={cover} busy={busy} disabled={busy}>{busy ? 'מכסה…' : places === 1 ? 'כיסוי הפרט שסומן' : `כיסוי ${places} מקומות`}</PrimaryButton>}
        <p className="m">{erase ? 'מה שמתחת לכיסוי לא יהיה בקובץ שנשמר, והדף יישמר כתמונה.' : 'הכיסוי רק מסתיר: הטקסט נשאר בקובץ. אפשר לשנות את זה בהגדרות הכיסוי.'} החיפוש הוא בטקסט המודפס, ובדף סרוק הוא עלול לפספס. לפני ששולחים צריך לעבור על הדפים בעין, גם בשביל שמות, כתובות, כתב יד ושדות של טופס.</p>
      </ToolSide>
    </div>
  )
}
