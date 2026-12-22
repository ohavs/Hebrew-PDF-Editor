import React, { useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../../store'
import { downloadBlob } from '../../../utils/pdfExport'
import { closedAgain, useEditedBytes } from '../../../hooks/usePageOps'
import { Options, Seg } from '../../../ui/controls'
import { askFileName } from '../../ui/PromptDialog'
import { EmptyHint, InfoBar, PrimaryButton, ToolSide, pagesAsPictures, loadEditedForRender } from '../toolsShared'
import type { Level } from '../../../utils/shrink'

export const LEVEL_OPTIONS: Array<{ value: Level; label: string }> = [{ value: 'light', label: 'קצת' }, { value: 'middle', label: 'מאוזן' }, { value: 'strong', label: 'הכי הרבה' }]
const size = (n: number) => n < 1024 * 1024 ? `${Math.ceil(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

export const CompressPanel: React.FC = () => {
  const { pdfDoc, fileName } = usePick(usePDFStore, 'pdfDoc', 'fileName')
  const { addToast } = usePick(useUIStore, 'addToast')
  const [level, setLevel] = useState<Level>('middle')
  const [way, setWay] = useState<'keep' | 'pictures'>('keep')
  const [doing, setDoing] = useState('')
  const getEdited = useEditedBytes()

  if (!pdfDoc) return <EmptyHint />

  const compress = async () => {
    setDoing('דוחס…')
    try {
      const before = await getEdited({ withDecorations: true })
      const { shrink, LEVELS } = await import('../../../utils/shrink')
      const saved = way === 'keep'
        ? await shrink(before, level, (at, of) => setDoing(`תמונה ${at} מתוך ${of}…`))
        : await pagesAsPictures(await loadEditedForRender(async () => before.slice()), LEVELS[level].quality)
      // A copy that saves next to nothing is only another file to keep
      if (saved.length > before.length * 0.97) {
        addToast(way === 'keep' ? 'אין בתמונות של הקובץ מה להקטין, ולכן לא נשמר עותק' : 'כתמונות הקובץ היה יוצא גדול יותר, אז לא נשמר עותק', 'info')
        return
      }
      const outName = await askFileName(`${fileName.replace(/\.pdf$/i, '')}-דחוס.pdf`, '.pdf')
      if (!outName) return
      await downloadBlob(await closedAgain(saved), outName)
      addToast(`${size(before.length)} ← ${size(saved.length)}`, 'success')
    } catch (e) { console.error(e); addToast('שגיאה בדחיסה', 'error') } finally { setDoing('') }
  }

  return (
    <ToolSide>
      <Seg<Level> label="כמה להקטין?" value={level} options={LEVEL_OPTIONS} onChange={setLevel} />
      <Options<'keep' | 'pictures'> label="איך?" value={way} onChange={setWay} options={[
        { value: 'keep', label: 'הקטנת התמונות', desc: 'הטקסט נשאר חד, ואפשר לחפש בו' },
        { value: 'pictures', label: 'דפים כתמונות', desc: 'לקובץ שלא קטן אחרת. הטקסט הופך לתמונה' },
      ]} />
      <InfoBar text="נוצר עותק קטן יותר. הקובץ המקורי לא משתנה." />
      <PrimaryButton onClick={compress} busy={!!doing} disabled={!!doing}>{doing || 'דחוס והורד'}</PrimaryButton>
    </ToolSide>
  )
}
