import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { useIsMobile } from '../../../hooks/useIsMobile'
import { useGridReorder } from '../../../hooks/useGridReorder'
import { usePageOps } from '../../../hooks/usePageOps'
import { downloadBlob, triggerDownload } from '../../../utils/pdfExport'
import { askFileName } from '../../ui/PromptDialog'
import { Camera } from '../../../scan/Camera'
import { LOOKS, PageView } from '../../../scan/PageView'
import { PickPhotos, addPhotos } from '../../../scan/PickPhotos'
import { allMade, bringBack, moveShot, setLook, startOver, useWritten, usePages, type Shot } from '../../../scan/pages'
import { coolDown, warmUp } from '../../../scan/scanner'
import { doneReading, hold, wordsOf } from '../../../scan/words'
import type { Line } from '../../../ocr/words'
import { pagesText } from '../../../shell/Docs'
import { Icon } from '../../../ui/Icon'
import { Seg } from '../../../ui/controls'
import { FilePicker, GhostButton, PrimaryButton, ToolSide, loadEditedForRender } from '../toolsShared'

const today = () => { const d = new Date(); return [d.getDate(), d.getMonth() + 1, d.getFullYear()].map(n => String(n).padStart(2, '0')).join('.') }

/** Photographs of paper become pages. On a phone it begins with the camera, on a PC with pictures that are there. */
export const ScanPanel: React.FC = () => {
  const navigate = useNavigate(), phone = useIsMobile()
  const { shots, look } = usePages()
  const { pdfDoc, fileName } = usePick(usePDFStore, 'pdfDoc', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const { addPages } = usePageOps()
  const [camera, setCamera] = useState(false), [page, setPage] = useState<number | null>(null), [busy, setBusy] = useState('')

  useEffect(() => {
    let live = true
    warmUp()
    // Pages that were written to a file are done with; any others wait here, also if the app was closed
    if (useWritten.getState().done) startOver(true)
    bringBack().then(() => { if (live && phone && !usePages.getState().shots.length) setCamera(true) })
    return () => { live = false; coolDown(); doneReading() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // The words of the pages are read while they are looked at here, so that they are ready with the file
  const elsewhere = camera || page !== null
  useEffect(() => { if (elsewhere) return hold() }, [elsewhere])
  useEffect(() => { for (const { made, ready } of shots) if (made && ready) wordsOf(made) }, [shots])
  const [reading, setReading] = useState<{ at: number; of: number } | null>(null), skip = useRef(() => {})
  /** All their words, or none of those that are left if nobody wants to wait */
  const readAll = async (made: Shot[]): Promise<Line[][]> => {
    const out: Line[][] = [], enough = new Promise<null>(done => { skip.current = () => done(null) })
    try {
      for (const [i, s] of made.entries()) {
        const soon = setTimeout(() => setReading({ at: i + 1, of: made.length }), i ? 0 : 400)
        const words = await Promise.race([wordsOf(s.made!), enough])
        clearTimeout(soon)
        if (!words) break
        out.push(words)
      }
    } finally { setReading(null) }
    return out
  }

  const order = useGridReorder(moveShot)
  const closeCamera = useCallback(() => setCamera(false), [])
  const same = shots.every(s => s.look === shots[0].look)

  const work = async (what: string, run: () => Promise<unknown>) => {
    setBusy(what)
    try { await run() } catch (e) { console.error(e); addToast('לא ניתן ליצור את הקובץ', 'error') } finally { setBusy('') }
  }
  const save = () => work('new', async () => {
    const name = await askFileName(`סריקה ${today()}.pdf`, '.pdf')
    if (!name) return
    const { scanToPdf } = await import('../../../scan/write'), made = await allMade()
    await downloadBlob(await scanToPdf(made, await readAll(made)), name)
    useWritten.setState({ done: true })
  })
  /** The same page again, written anew: to be changed as any other document */
  const word = () => work('word', async () => {
    const name = await askFileName(`סריקה ${today()}.docx`, '.docx')
    if (!name) return
    const { scanToPdf } = await import('../../../scan/write'), made = await allMade(), words = await readAll(made)
    if (words.length < made.length) return
    const doc = await loadEditedForRender(() => scanToPdf(made, words), true), docx = await (await import('../../../layout/word')).wordOf(doc).finally(() => doc.destroy())
    if (!docx) return addToast('לא נמצא בצילום טקסט מודפס שאפשר לקרוא', 'warning')
    await triggerDownload(new Blob([docx.buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), name)
    addToast('קובץ Word ירד. כדאי לעבור עליו מול הדף', 'success')
    useWritten.setState({ done: true })
  })
  const append = () => work('add', async () => {
    const { addShots } = await import('../../../scan/write'), made = await allMade(), words = await readAll(made)
    if (!await addPages(doc => addShots(doc, made, words), made.length, 'סריקה')) return
    useWritten.setState({ done: true })
    navigate('/editor')
  })
  const restart = () => { const back = startOver(); addToast('הדפים נמחקו', 'info', back) }

  return (
    <div className="panel">
      {shots.length === 0 ? (
        phone ? <>
          <button type="button" className="cta" style={{ position: 'static', boxShadow: 'none' }} onClick={() => setCamera(true)}><s /><Icon name="camera" />צילום מסמך</button>
          <PickPhotos className="pill">בחירת תמונות מהמכשיר</PickPhotos>
        </> : <FilePicker accept="image/*" multiple label="בחירת צילומים של מסמכים" onPick={addPhotos} />
      ) : <>
        <div ref={order.gridRef} className="scans" data-one={shots.length === 1 || undefined}>
          {shots.map((s, i) => {
            const drag = order.dragIdx === i, by = drag ? order.delta : order.shiftFor(i)
            return (
              <div key={s.id} data-grid-cell className={drag ? 'held' : ''} style={{ transform: `translate(${by.x}px, ${by.y}px)` }}>
                <button type="button" aria-label={`דף ${i + 1}`} onClick={() => setPage(s.id)}>
                  {s.view ? <img src={s.view} alt="" draggable={false} aria-busy={!s.ready || undefined} /> : <><img src={s.url} alt="" className="raw" /><span role="status">{s.failed ? 'לא ניתן לעבד' : 'מכין…'}</span></>}
                </button>
                <span className="row">
                  <b className="grow">{i + 1}{!s.found && <span className="m"> · לא נמצאו קצוות</span>}</b>
                  {shots.length > 1 && <span className="ib" role="img" aria-label="גרירה לשינוי הסדר" onPointerDown={e => order.start(e, i)}><Icon name="grip" /></span>}
                </span>
              </div>
            )
          })}
        </div>
        {phone ? <div className="row">
          <button type="button" className="pill grow" onClick={() => setCamera(true)}><Icon name="camera" />עוד דף</button>
          <PickPhotos className="pill" label="תמונות מהמכשיר"><Icon name="image" /></PickPhotos>
        </div> : <FilePicker accept="image/*" multiple again label="עוד צילומים" onPick={addPhotos} />}
      </>}

      {shots.length > 0 && <ToolSide>
        <Seg label="איך הדפים ייראו" value={same ? shots[0].look : look} options={LOOKS} onChange={v => setLook(v, null)} />
        <PrimaryButton onClick={save} busy={busy === 'new'} disabled={!!busy}>{busy === 'new' ? reading ? reading.of === 1 ? 'קורא את הטקסט…' : `קורא את הטקסט, דף ${reading.at} מתוך ${reading.of}…` : 'מכין…' : `יצירת PDF, ${pagesText(shots.length)}`}</PrimaryButton>
        <GhostButton onClick={word} disabled={!!busy}>{busy === 'word' ? reading ? 'קורא את הטקסט…' : 'מכין מסמך…' : 'מסמך Word לעריכה'}</GhostButton>
        {pdfDoc && <GhostButton onClick={append} disabled={!!busy}><span className="el">{busy === 'add' ? 'מוסיף…' : <>הוספה לסוף <bdi>{fileName}</bdi></>}</span></GhostButton>}
        {reading ? <GhostButton onClick={() => skip.current()}>{busy === 'word' ? 'עצירה' : 'בלי לחכות לטקסט'}</GhostButton> : <GhostButton onClick={restart} disabled={!!busy}>התחלה מחדש</GhostButton>}
      </ToolSide>}
      {camera && <Camera onClose={closeCamera} />}
      {page !== null && <PageView id={page} onGo={setPage} />}
    </div>
  )
}
