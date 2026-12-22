import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUIStore, usePick } from '../../../store'
import { embedAnnotationsIntoPdf, triggerDownload } from '../../../utils/pdfExport'
import { lock, passwordOf } from '../../../utils/lock'
import { STAMP_DEFAULTS } from '../../../utils/pageStamp'
import { askToUnlock } from '../../ui/PromptDialog'
import { Options, Seg } from '../../../ui/controls'
import { FilePicker, FileRow, GhostButton, InfoBar, PrimaryButton, Spinner, ToolSide, loadEditedForRender, pagesAsPictures } from '../toolsShared'

type Action = 'merge' | 'compress' | 'watermark' | 'page-numbers' | 'size' | 'protect' | 'unlock'
const ACTIONS: Array<{ value: Action; label: string; desc: string; suffix: string }> = [
  { value: 'merge', label: 'מיזוג', desc: 'כולם לקובץ אחד', suffix: '' },
  { value: 'compress', label: 'דחיסה', desc: 'הדפים הופכים לתמונות', suffix: '-דחוס' },
  { value: 'watermark', label: 'סימן מים', desc: 'טקסט על כל הדפים', suffix: '-סימן-מים' },
  { value: 'page-numbers', label: 'מספור עמודים', desc: 'בתחתית הדף, כל קובץ מ-1', suffix: '-ממוספר' },
  { value: 'size', label: 'גודל A4', desc: 'כל הדפים בגודל אחד', suffix: '-A4' },
  { value: 'protect', label: 'הוספת סיסמה', desc: 'אותה סיסמה לכולם', suffix: '-מוגן' },
  { value: 'unlock', label: 'הסרת סיסמה', desc: 'והגבלות של הדפסה והעתקה', suffix: '-ללא-הגנה' },
]
/** What became of a file. */
const SAID = { done: 'מוכן', small: 'כבר קטן, אין מה לדחוס', skipped: 'דולג, אין סיסמה', failed: 'הקובץ לא נקרא' } as const

export const BatchPanel: React.FC = () => {
  const { batch, setBatch, setMergeItems, setMergePageOrder, addToast } = usePick(useUIStore, 'batch', 'setBatch', 'setMergeItems', 'setMergePageOrder', 'addToast')
  const navigate = useNavigate()
  const { files, coming } = batch
  const [action, setAction] = useState<Action>('merge')
  const [quality, setQuality] = useState('0.6')
  const [text, setText] = useState('טיוטה'), [password, setPassword] = useState('')
  const [said, setSaid] = useState<Map<File, keyof typeof SAID>>(new Map())
  const [at, setAt] = useState(0)
  const stop = useRef(false)
  const busy = at > 0

  const choose = (a: Action) => { setAction(a); setSaid(new Map()) }

  /** The file after the action. The bytes come without a password, and go back with the one they had. */
  const act = async (plain: Uint8Array): Promise<Uint8Array> => {
    if (action === 'compress') return pagesAsPictures(await loadEditedForRender(async () => plain), Number(quality))
    if (action === 'watermark') return embedAnnotationsIntoPdf(plain, [], [], [], [], { watermark: { text: text.trim(), fontSize: 80, opacity: 0.2, dx: 0, dy: 0 } })
    if (action === 'page-numbers') return embedAnnotationsIntoPdf(plain, [], [], [], [], { pageNumbers: { ...STAMP_DEFAULTS, position: 'center', startAt: 1, dx: 0, dy: 0 } })
    if (action === 'size') {
      const [{ PDFDocument }, { PAPERS, resizePages }] = await Promise.all([import('pdf-lib'), import('../../../utils/pageSize')])
      const doc = await PDFDocument.load(plain)
      resizePages(doc, doc.getPageIndices(), PAPERS.A4)
      return doc.save()
    }
    return plain
  }

  const run = async () => {
    if (action === 'merge') {
      setMergePageOrder([])
      setMergeItems(files.map((file, i) => ({ id: `batch-${i}-${file.name}`, kind: 'file' as const, file })))
      navigate('/tools/merge')
      return
    }
    stop.current = false
    const became = new Map<File, keyof typeof SAID>(), out: Array<{ blob: Blob; name: string }> = []
    // The same password often opens all of them
    let known = ''
    setSaid(became)
    try {
      for (const [i, file] of files.entries()) {
        setAt(i + 1)
        try {
          const bytes = new Uint8Array(await file.arrayBuffer()), plain = await askToUnlock(bytes, { name: file.name, known })
          if (plain) {
            const own = passwordOf(bytes), made = await act(plain.slice())
            known = own || known
            if (action === 'compress' && made.length >= bytes.length) became.set(file, 'small')
            else {
              const closed = action === 'protect' ? await lock(made, password) : own && action !== 'unlock' ? await lock(made, own) : made
              // Kept as blobs, which the browser may put on the disk
              out.push({ blob: new Blob([closed as BlobPart], { type: 'application/pdf' }), name: file.name.replace(/\.pdf$/i, '') + ACTIONS.find(a => a.value === action)!.suffix + '.pdf' })
              became.set(file, 'done')
            }
          } else became.set(file, 'skipped')
        } catch (e) { console.error(file.name, e); became.set(file, 'failed') }
        setSaid(new Map(became))
        if (stop.current) { setSaid(new Map()); addToast('נעצר. שום קובץ לא נשמר', 'info'); return }
      }
      // All at the end, so that stopping leaves nothing behind
      for (const { blob, name } of out) {
        await triggerDownload(blob, name)
        await new Promise(r => setTimeout(r, 250))
      }
      const left = files.length - out.length
      if (left) addToast(left === 1 ? 'קובץ אחד לא נשמר, והסיבה כתובה לידו' : `${left} קבצים לא נשמרו, והסיבה כתובה ליד כל אחד`, out.length ? 'info' : 'warning')
    } catch (e) { console.error(e); addToast('השמירה נעצרה באמצע', 'error') } finally { setAt(0) }
  }

  const ready = files.length > 0 && !coming && (action !== 'watermark' || !!text.trim()) && (action !== 'protect' || !!password.trim())
  return (
    <div className="panel">
      <FilePicker accept=".pdf" multiple again={files.length > 0} label={files.length ? 'הוספת קבצים' : 'בחירת קבצים'} onPick={fs => { setSaid(new Map()); setBatch({ files: [...useUIStore.getState().batch.files, ...fs] }) }} />
      {coming > 0 && <div className="f"><Spinner /><b>{coming === 1 ? 'קובץ אחד בדרך…' : `${coming} קבצים בדרך…`}</b></div>}
      {files.map((file, i) => <FileRow key={`${i}-${file.name}`} name={file.name} size={file.size} note={said.has(file) ? SAID[said.get(file)!] : ''} disabled={busy} onRemove={() => setBatch({ files: files.filter(f => f !== file) })} />)}
      {files.length > 1 && !busy && <GhostButton onClick={() => { setBatch({ files: [] }); setSaid(new Map()) }}>ניקוי הרשימה</GhostButton>}
      <ToolSide>
        <Options label="מה לעשות עם כולם?" value={action} options={ACTIONS} onChange={a => { if (!busy) choose(a) }} />
        {action === 'compress' && <Seg<string> label="כמה להקטין?" value={quality} options={[{ value: '0.8', label: 'קצת' }, { value: '0.6', label: 'מאוזן' }, { value: '0.4', label: 'הכי הרבה' }]} onChange={setQuality} />}
        {action === 'watermark' && <label className="stack" style={{ gap: 6 }}><b>הטקסט</b><input className="t" value={text} onChange={e => setText(e.target.value)} dir="auto" /></label>}
        {action === 'protect' && <>
          <label className="stack" style={{ gap: 6 }}><b>הסיסמה</b>
            <input className="t" value={password} onChange={e => setPassword(e.target.value)} dir="auto" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} style={{ textAlign: 'center' }} /></label>
          <InfoBar text="כדאי לשמור את הסיסמה במקום בטוח. אין דרך לפתוח את הקבצים בלעדיה." />
        </>}
        <PrimaryButton onClick={run} busy={busy} disabled={busy || !ready}>
          {busy ? `קובץ ${at} מתוך ${files.length}…` : action === 'merge' ? 'המשך לסידור הדפים' : files.length > 1 ? `ביצוע על ${files.length} קבצים` : 'ביצוע'}
        </PrimaryButton>
        {busy ? <GhostButton onClick={() => { stop.current = true }}>עצירה</GhostButton>
          : action !== 'merge' && <InfoBar text="לכל קובץ נוצר עותק. הקבצים עצמם לא משתנים." />}
      </ToolSide>
    </div>
  )
}
