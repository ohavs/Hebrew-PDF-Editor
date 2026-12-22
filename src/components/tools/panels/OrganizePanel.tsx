import React, { useState } from 'react'
import { usePDFStore, usePick } from '../../../store'
import { usePageOps } from '../../../hooks/usePageOps'
import { PageListPanel } from '../../panels/PageListPanel'
import { Icon } from '../../../ui/Icon'
import { Spinner, EmptyHint, InfoBar } from '../toolsShared'

export const OrganizePanel: React.FC = () => {
  const { pdfDoc, currentPage, pageCount, pageOrder, pageInfos } = usePick(usePDFStore, 'pdfDoc', 'currentPage', 'pageCount', 'pageOrder', 'pageInfos')
  const { addBlankAfter, rotateAllPages } = usePageOps()
  const [busy, setBusy] = useState(false)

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
      <div className="row">
        <button className="pill grow" disabled={busy}
          onClick={run(rotateAllPages)}><Icon name="rotate" />סובב הכל</button>
        <button className="pill grow" disabled={busy}
          onClick={run(() => addBlankAfter(displayPos, info ? [info.width, info.height] : undefined))}><Icon name="plus" />דף ריק</button>
      </div>
      <PageListPanel />
      {busy && <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--color-text-muted)' }}><Spinner /> מעבד…</div>}
    </div>
  )
}
