import React, { useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { usePageOps } from '../../../hooks/usePageOps'
import { EmptyHint, InfoBar, PrimaryButton, ToolSide } from '../toolsShared'

export const ReversePanel: React.FC = () => {
  const { pdfDoc, pageCount } = usePick(usePDFStore, 'pdfDoc', 'pageCount')
  const { addToast } = usePick(useUIStore, 'addToast')
  const { rebuild } = usePageOps()
  const [busy, setBusy] = useState(false)

  if (!pdfDoc) return <EmptyHint />

  const reverse = async () => {
    setBusy(true)
    try {
      if (!await rebuild(now => [...now].reverse())) return
      addToast('סדר הדפים הופך', 'success')
    } catch { addToast('שגיאה בהיפוך סדר', 'error') } finally { setBusy(false) }
  }

  return (
    <ToolSide>
      <InfoBar text={`המסמך (${pageCount} דפים) יהפוך סדר: הדף האחרון יהיה ראשון וכן הלאה.`} />
      <PrimaryButton onClick={reverse} busy={busy} disabled={busy}>
        {busy ? 'הופך…' : `הפוך סדר ${pageCount} דפים`}
      </PrimaryButton>
    </ToolSide>
  )
}
