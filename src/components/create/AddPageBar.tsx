import React, { useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../store'
import { Icon } from '../../ui/Icon'
import { blankAfter } from '../../hooks/usePageOps'

/** Sits under the last page: one press adds another page of the same size. */
export const AddPageBar: React.FC = () => {
  const { pdfDoc, currentPage } = usePick(usePDFStore, 'pdfDoc', 'currentPage')
  const [busy, setBusy] = useState(false)

  if (!pdfDoc) return null

  const run = (where: 'end' | 'here') => async () => {
    if (busy) return
    setBusy(true)
    const { pageOrder, pageInfos } = usePDFStore.getState(), { addToast } = useUIStore.getState()
    const pos = where === 'end' ? pageOrder.length - 1 : Math.max(0, pageOrder.indexOf(currentPage)), { width, height } = pageInfos[pageOrder[pos]]
    try { if (await blankAfter(pos, [width, height])) addToast('עמוד נוסף', 'success') }
    catch (e) { console.error(e); addToast('שגיאה בהוספת עמוד', 'error') }
    finally { setBusy(false) }
  }

  return (
    <div data-add-page-bar className="row" style={{ justifyContent: 'center', flexWrap: 'wrap', padding: '4px 0 28px' }}>
      <button type="button" className="pill dark-pill" disabled={busy} onClick={run('end')}><Icon name="plus" />הוסף עמוד</button>
      <button type="button" className="pill" disabled={busy} onClick={run('here')}>עמוד אחרי הנוכחי</button>
    </div>
  )
}
