import React, { useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { downloadBlob } from '../../../utils/pdfExport'
import { closedAgain, useEditedBytes } from '../../../hooks/usePageOps'
import { Options } from '../../../ui/controls'
import { askFileName } from '../../ui/PromptDialog'
import { EmptyHint, InfoBar, PrimaryButton, ToolSide, pagesAsPictures, loadEditedForRender } from '../toolsShared'

export const CompressPanel: React.FC = () => {
  const { pdfDoc, fileName } = usePick(usePDFStore, 'pdfDoc', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const [quality, setQuality] = useState(0.6)
  const [busy, setBusy] = useState(false)
  const getEdited = useEditedBytes()

  if (!pdfDoc) return <EmptyHint />

  const compress = async () => {
    const outName = await askFileName(`${fileName.replace(/\.pdf$/i, '')}-דחוס.pdf`, '.pdf')
    if (!outName) return
    setBusy(true)
    try {
      // Render the EDITED document so annotations/signatures are included
      const saved = await pagesAsPictures(await loadEditedForRender(getEdited), quality)
      await downloadBlob(await closedAgain(saved), outName)
      addToast(`הקובץ נדחס (${(saved.length / 1024 / 1024).toFixed(1)}MB)`, 'success')
    } catch (e) { console.error(e); addToast('שגיאה בדחיסה', 'error') } finally { setBusy(false) }
  }

  return (
    <ToolSide>
      <InfoBar text="מתאים במיוחד למסמכים סרוקים. הדפים הופכים לתמונות, כך שאי אפשר יהיה לסמן או לחפש בהם טקסט." />
      <Options label="כמה להקטין?" value={String(quality)} onChange={v => setQuality(Number(v))} options={[
        { value: '0.8', label: 'קצת', desc: 'האיכות נשמרת כמעט כולה' },
        { value: '0.6', label: 'מאוזן', desc: 'מתאים לרוב המסמכים' },
        { value: '0.4', label: 'כמה שיותר', desc: 'קובץ קטן, תמונות פחות חדות' },
      ]} />
      <PrimaryButton onClick={compress} busy={busy} disabled={busy}>
        {busy ? 'דוחס…' : 'דחוס והורד'}
      </PrimaryButton>
    </ToolSide>
  )
}
