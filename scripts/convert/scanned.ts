// node --no-warnings --import ./scripts/read/ts.mjs scripts/convert/scanned.ts <folder>: pictures of pages and their words (d0.json…) as the files the app makes of a scan
import fs from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { writeWords } from '../../src/ocr/layer.ts'
const dir = process.argv[2]
for (const f of fs.readdirSync(dir).filter(f => /^d\d+\.json$/.test(f))) {
  const doc = await PDFDocument.create()
  for (const p of JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'))) { const page = doc.addPage([p.w, p.h]), jpg = await doc.embedJpg(fs.readFileSync(p.jpg)); page.drawImage(jpg, { x: 0, y: 0, width: p.w, height: p.h }); writeWords(doc, page, p.lines) }
  fs.writeFileSync(`${dir}/${f.replace('.json', '.pdf')}`, await doc.save())
}
