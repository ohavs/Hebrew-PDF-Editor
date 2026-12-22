import { carryForm } from '../../../forms/write'
import { carryDetails } from '../../../utils/details'
import React, { useState } from 'react'
import { PDFDocument } from 'pdf-lib'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { usePDF } from '../../../hooks/usePDF'
import { useEditedBytes } from '../../../hooks/usePageOps'
import { EmptyHint, InfoBar, PrimaryButton, ToolSide } from '../toolsShared'

export const ReversePanel: React.FC = () => {
  const { pdfDoc, pageCount, fileName } = usePick(usePDFStore, 'pdfDoc', 'pageCount', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const { loadPDF } = usePDF()
  const [busy, setBusy] = useState(false)
  const getEdited = useEditedBytes()

  if (!pdfDoc) return <EmptyHint />

  const reverse = async () => {
    setBusy(true)
    try {
      const src = await PDFDocument.load(await getEdited())
      const dest = await PDFDocument.create()
      const order = Array.from({ length: pageCount }, (_, i) => pageCount - 1 - i)
      const pages = await dest.copyPages(src, order)
      pages.forEach(p => dest.addPage(p))
      carryForm(src, dest)
      carryDetails(src, dest)
      await loadPDF((await dest.save()).buffer as ArrayBuffer, { name: fileName })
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
