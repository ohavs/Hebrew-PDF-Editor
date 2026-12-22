import { usePDFStore, useAnnotationsStore, useUIStore } from '../store'
import { embedAnnotationsIntoPdf } from './pdfExport'
import { loadEditedForRender, renderPageCanvas } from '../components/tools/toolsShared'
import { isAndroid, isNative, printFile } from '../native/host'

/** The document as it would be saved, sent to a printer. */
export async function printDocument(): Promise<void> {
  if (!isNative) { window.print(); return }
  const { pdfBytes, fileName, pageInfos, pageOrder, watermark, pageNumbers } = usePDFStore.getState()
  if (!pdfBytes) return
  const { annotations, formFields } = useAnnotationsStore.getState()
  const { addToast } = useUIStore.getState()
  try {
    addToast('מכין להדפסה…')
    const bytes = await embedAnnotationsIntoPdf(pdfBytes, annotations, formFields, pageInfos, pageOrder, { watermark, pageNumbers })
    if (isAndroid) await printFile(new Blob([bytes as BlobPart]), fileName)
    else await printPages(bytes)
  } catch (e) {
    console.error(e)
    addToast('שגיאה בהדפסה', 'error')
  }
}

const PRINT_SCALE = 200 / 72

/** Windows: every page as a picture, one to a sheet, through the web view. */
async function printPages(bytes: Uint8Array): Promise<void> {
  const doc = await loadEditedForRender(async () => bytes)
  const sheets = document.createElement('div')
  sheets.id = 'print-sheets'
  const urls: string[] = []
  const cleanUp = () => { sheets.remove(); urls.forEach(u => URL.revokeObjectURL(u)) }
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const canvas = await renderPageCanvas(doc, n, PRINT_SCALE)
      const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.92))
      canvas.width = 0
      if (!blob) throw new Error(`page ${n} could not be drawn`)
      const img = new Image()
      img.src = URL.createObjectURL(blob)
      urls.push(img.src)
      sheets.append(img)
      await img.decode()
    }
  } catch (e) {
    cleanUp()
    throw e
  } finally { doc.destroy() }
  document.body.append(sheets)
  window.addEventListener('afterprint', cleanUp, { once: true })
  window.print()
}
