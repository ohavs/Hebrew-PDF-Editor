// node --no-warnings --import ./scripts/read/ts.mjs scripts/convert/toExcel.ts <folder of pdf files> [folder for the Excel files]
import fs from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { writtenIn } from '../../src/layout/document.ts'
import { isHome } from '../../src/layout/fonts.ts'
import { xlsxOf } from '../../src/layout/xlsx.ts'
const { getDocument, OPS } = await import('../../node_modules/pdfjs-dist/legacy/build/pdf.mjs'), [from, to = from] = process.argv.slice(2)
fs.mkdirSync(to, { recursive: true })
for (const f of fs.readdirSync(from).filter(f => f.endsWith('.pdf'))) try {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(`${from}/${f}`)), verbosity: 0, fontExtraProperties: true }).promise
  fs.writeFileSync(`${to}/${f.replace(/pdf$/, 'xlsx')}`, xlsxOf(await writtenIn(doc, OPS, undefined, createCanvas), isHome).bytes)
  doc.loadingTask.destroy()
} catch (e) { console.log(f, e) }
