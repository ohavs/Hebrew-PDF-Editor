import React, { useEffect, useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { usePDF } from '../../../hooks/usePDF'
import { downloadBlob } from '../../../utils/pdfExport'
import { askFileName } from '../../ui/PromptDialog'
import { closedAgain } from '../../../hooks/usePageOps'
import { unlock } from '../../../utils/lock'
import { readMarks, removeMarks, markLabel, type DocumentMark } from '../../../utils/documentMarks'
import { newest } from '../../../edit/pageText'
import { describePage, explainPage } from '../../../utils/pageInspect'
import { InfoBar, PrimaryButton, ToolSide, GhostButton, Spinner } from '../toolsShared'

/**
 * Marks the file arrived with — stamps, watermarks and notes.
 *
 * These are annotations rather than page content, which is why they behave so
 * oddly elsewhere in the editor: the text tools cannot see a word of them, and
 * one with no appearance stream is painted by nothing at all, so it is present
 * in the file and absent from the page. This is where they can be looked at
 * and taken out.
 */
export const MarksPanel: React.FC = () => {
  const { pdfDoc, pdfBytes, fileName } = usePick(usePDFStore, 'pdfDoc', 'pdfBytes', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const { loadPDF } = usePDF()
  const [marks, setMarks] = useState<DocumentMark[] | null>(null)
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    if (!pdfDoc || !pdfBytes) { setMarks([]); return }
    ;(async () => {
      try {
        const found = await readMarks(pdfDoc)
        if (!live) return
        setMarks(found)
        setChosen(new Set(found.map(key)))
      } catch (e) {
        console.error(e)
        if (live) setMarks([])
      }
    })()
    return () => { live = false }
  }, [pdfDoc, pdfBytes])

  const toggle = (m: DocumentMark) => setChosen(prev => {
    const next = new Set(prev)
    next.has(key(m)) ? next.delete(key(m)) : next.add(key(m))
    return next
  })

  const selected = (marks || []).filter(m => chosen.has(key(m)))

  const apply = async (then: 'download' | 'open') => {
    if (!pdfBytes || !selected.length) return
    setBusy(true)
    try {
      const out = await removeMarks(await unlock(pdfBytes), selected)
      if (then === 'open') {
        await loadPDF(out.slice().buffer as ArrayBuffer, { name: fileName || 'document.pdf' })
        addToast(`הוסרו ${selected.length} סימנים`, 'success')
        return
      }
      const outName = await askFileName(fileName || 'document.pdf', '.pdf')
      if (!outName) return
      await downloadBlob(await closedAgain(out), outName)
      addToast(`הוסרו ${selected.length} סימנים`, 'success')
    } catch (e) {
      console.error(e)
      addToast('שגיאה בהסרת הסימנים', 'error')
    } finally { setBusy(false) }
  }

  if (!pdfDoc) return <InfoBar text="פתח קובץ כדי לראות אילו סימנים הוא נושא." />
  if (marks === null) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 4 }}>
        <Spinner /> <span style={{ fontSize: 13 }}>סורק את הקובץ…</span>
      </div>
    )
  }

  if (!marks.length) {
    return (
      <div className="panel">
        <InfoBar text="לא נמצאו חותמות, סימני מים או הערות שהגיעו עם הקובץ — כלומר הכיתוב שאתה רואה הוא חלק מתוכן העמוד עצמו." />
        <PageDiagnosis />
      </div>
    )
  }

  const invisible = marks.filter(m => !m.hasAppearance).length

  return (
    <div className="panel">
      <InfoBar text="אלה סימנים שהגיעו בתוך הקובץ — הם אינם חלק מהטקסט של העמוד, ולכן כלי עריכת הטקסט לא מוצא אותם." />

      {invisible > 0 && (
        <div style={{
          fontSize: 12, lineHeight: 1.5, padding: '10px 12px', borderRadius: 10,
          background: 'var(--color-mint)', color: 'var(--color-ink-black)',
        }}>
          {invisible === marks.length ? 'כל הסימנים כאן' : `${invisible} מהסימנים`} לא
          מצוירים על הדף: הקובץ לא כולל עבורם מראה מוגדר, ולכן הם קיימים בקובץ אך אינם
          נראים. עורכים אחרים ממציאים להם מראה מהטקסט שלהם — ולכן שם הם נראים ואצלנו לא.
        </div>
      )}

      <div style={{ display: 'flex', gap: 10 }}>
        <GhostButton onClick={() => setChosen(new Set(marks.map(key)))}>בחר הכל</GhostButton>
        <GhostButton onClick={() => setChosen(new Set())}>נקה בחירה</GhostButton>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
        {marks.map(m => (
          <label
            key={key(m)}
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 10,
              padding: '9px 11px', borderRadius: 10, cursor: 'pointer',
              border: '1px solid var(--color-border)',
              background: chosen.has(key(m)) ? 'var(--color-mint)' : 'transparent',
            }}
          >
            <input
              type="checkbox"
              checked={chosen.has(key(m))}
              onChange={() => toggle(m)}
              style={{ marginTop: 2 }}
            />
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                {markLabel(m)} · עמוד {m.pageIndex + 1}
                {!m.hasAppearance && (
                  <span style={{ fontWeight: 500, color: 'var(--color-text-muted)' }}> · לא נראה בדף</span>
                )}
              </span>
              {m.contents && (
                <span style={{
                  fontSize: 11.5, color: 'var(--color-text-muted)',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {m.contents}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>

      <ToolSide>
        <PrimaryButton onClick={() => apply('open')} busy={busy} disabled={busy || !selected.length}>
          {busy ? 'מסיר…' : `הסר ${selected.length} ופתח בעורך`}
        </PrimaryButton>
        <GhostButton onClick={() => apply('download')} disabled={busy || !selected.length}>
          הסר והורד PDF
        </GhostButton>
      </ToolSide>
    </div>
  )
}

const key = (m: DocumentMark) => `${m.pageIndex}:${m.ref}`

/**
 * What the current page is made of, when no marks explain the trouble.
 *
 * "I can see it but cannot edit it" has several unrelated causes that look
 * identical on screen. Rather than leave a dead end, the page is examined and
 * the finding stated — text painted white, a font with no letters behind it, a
 * page that is really a picture.
 */
const PageDiagnosis: React.FC = () => {
  const { pdfDoc, currentPage } = usePick(usePDFStore, 'pdfDoc', 'currentPage')
  const [lines, setLines] = useState<string[] | null>(null)

  useEffect(() => {
    let live = true
    if (!pdfDoc) return
    describePage(newest(pdfDoc), currentPage)
      .then(r => { if (live) setLines(explainPage(r)) })
      .catch(() => { if (live) setLines([]) })
    return () => { live = false }
  }, [pdfDoc, currentPage])

  if (lines === null) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
        <Spinner /> בודק את הדף…
      </div>
    )
  }
  if (!lines.length) return null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 700 }}>מה יש בעמוד {currentPage + 1}</div>
      <ul style={{ margin: 0, paddingInlineStart: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {lines.map((l, i) => (
          <li key={i} style={{ fontSize: 12, lineHeight: 1.55, color: 'var(--color-text-muted)' }}>{l}</li>
        ))}
      </ul>
    </div>
  )
}
