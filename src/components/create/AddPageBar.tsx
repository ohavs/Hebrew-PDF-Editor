import React, { useState } from 'react'
import { usePDFStore, usePick } from '../../store'
import { Icon } from '../../ui/Icon'
import { useAuthoringPages } from '../../hooks/useAuthoringPages'

/** Sits under the last page: one press adds another page of the same size. */
export const AddPageBar: React.FC = () => {
  const { pdfDoc, currentPage } = usePick(usePDFStore, 'pdfDoc', 'currentPage')
  const { addBlankPage } = useAuthoringPages()
  const [busy, setBusy] = useState(false)

  if (!pdfDoc) return null

  const run = (after: number | 'end') => async () => {
    if (busy) return
    setBusy(true)
    try { await addBlankPage(after) } finally { setBusy(false) }
  }

  return (
    <div data-add-page-bar className="row" style={{ justifyContent: 'center', flexWrap: 'wrap', padding: '4px 0 28px' }}>
      <button type="button" className="pill dark-pill" disabled={busy} onClick={run('end')}><Icon name="plus" />הוסף עמוד</button>
      <button type="button" className="pill" disabled={busy} onClick={run(currentPage)}>עמוד אחרי הנוכחי</button>
    </div>
  )
}
