import { OPS } from 'pdfjs-dist'
import { writtenIn } from './document'
import { hasText, known, newCanvas } from './word'
import { xlsxOf } from './xlsx'

/** The tables of an open document as an Excel file, with what is written between them, or null when there is no text in it. `pictures`: pages that nothing could be read from. */
export async function excelOf(pdfDoc: any, each?: (page: number) => void): Promise<{ bytes: Uint8Array; sheets: number; pictures: number } | null> {
  const written = await writtenIn(pdfDoc, OPS as unknown as Record<string, number>, each, newCanvas)
  if (!hasText(written)) return null
  return { ...xlsxOf(written, await known(written)), pictures: written.pages.filter(p => p.sections.some(s => s.bare)).length }
}
