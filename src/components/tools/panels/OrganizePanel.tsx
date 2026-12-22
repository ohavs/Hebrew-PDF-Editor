import React, { useRef, useState } from 'react'
import { usePDFStore, usePick } from '../../../store'
import { usePageOps } from '../../../hooks/usePageOps'
import { PageListPanel } from '../../panels/PageListPanel'
import { Icon } from '../../../ui/Icon'
import { Spinner, EmptyHint, InfoBar } from '../toolsShared'

export const OrganizePanel: React.FC = () => {
  const { pdfDoc, currentPage, pageCount, pageOrder, pageInfos } = usePick(usePDFStore, 'pdfDoc', 'currentPage', 'pageCount', 'pageOrder', 'pageInfos')
  const { addBlankAfter, addFromFile, rotateAllPages } = usePageOps()
  const [busy, setBusy] = useState(false)
  const other = useRef<HTMLInputElement>(null)

  if (!pdfDoc) return <EmptyHint />

  const run = (fn: () => Promise<unknown>) => async () => {
    if (busy) return
    setBusy(true)
    try { await fn() } finally { setBusy(false) }
  }

  const displayPos = Math.max(0, pageOrder.indexOf(currentPage))
  const info = pageInfos[currentPage]

  return (
    <div className="panel">
      <InfoBar text={`${pageCount} דפים. גרור מהידית לשינוי סדר, או השתמש בכפתורי השורה.`} />
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="pill" style={{ flex: '1 0 auto' }} disabled={busy}
          onClick={run(rotateAllPages)}><Icon name="rotate" />סובב הכל</button>
        <button className="pill" style={{ flex: '1 0 auto' }} disabled={busy}
          onClick={run(() => addBlankAfter(displayPos, info ? [info.width, info.height] : undefined))}><Icon name="plus" />דף ריק</button>
        <button className="pill" style={{ flex: '1 0 auto' }} disabled={busy} title="אחרי הדף הנוכחי"
          onClick={() => other.current?.click()}><Icon name="open" />דפים מקובץ אחר</button>
        <input ref={other} type="file" accept=".pdf,application/pdf" hidden aria-label="קובץ להוספה"
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) run(() => addFromFile(file, displayPos))() }} />
      </div>
      <PageListPanel />
      {busy && <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--color-text-muted)' }}><Spinner /> מעבד…</div>}
    </div>
  )
}
