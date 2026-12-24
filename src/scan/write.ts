import { PDFDocument, PDFName } from 'pdf-lib'
import { writeWords } from '../ocr/layer'
import type { Line } from '../ocr/words'
import type { Shot } from './pages'

/** Puts the scanned pages at the end of a document, each with its words, if they were read. */
export async function addShots(doc: PDFDocument, shots: Shot[], words: Line[][] = []) {
  for (const [i, { made }] of shots.entries()) {
    if (!made) continue
    const { sheet: [w, h], width, height, picture, ink } = made, page = doc.addPage([w, h])
    if (ink) {
      // One bit for each dot, which no picture format that pdf-lib knows would keep
      const packed = new Uint8Array(await new Response(new Blob([ink]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
      const ref = doc.context.register(doc.context.stream(packed, { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'FlateDecode' }))
      page.node.setXObject(PDFName.of('Scan'), ref)
      const { pushGraphicsState, concatTransformationMatrix, drawObject, popGraphicsState } = await import('pdf-lib')
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(w, 0, 0, h, 0, 0), drawObject('Scan'), popGraphicsState())
    } else page.drawImage(await doc.embedJpg(await picture.arrayBuffer()), { x: 0, y: 0, width: w, height: h })
    if (words[i]) writeWords(doc, page, words[i])
  }
  return doc
}
export async function scanToPdf(shots: Shot[], words?: Line[][]): Promise<Uint8Array> { return (await addShots(await PDFDocument.create(), shots, words)).save() }
