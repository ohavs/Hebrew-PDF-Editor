import { AnnotationMode, type PDFDocumentProxy } from 'pdfjs-dist'

/** The fields of a page whose answers the interface shows by itself, and what each looks like with nothing in it. */
export type Blank = Array<[id: string, empty: string | boolean]>

/** Has the fields drawn without what is written in them. */
export function emptied(pdf: PDFDocumentProxy, blank?: Blank) {
  if (!blank?.length) return {}
  for (const [id, value] of blank) pdf.annotationStorage.setValue(id, { value })
  return { annotationMode: AnnotationMode.ENABLE_STORAGE }
}
