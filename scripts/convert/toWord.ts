// node --no-warnings --import ./scripts/read/ts.mjs scripts/convert/toWord.ts <folder of pdf files> [folder for the word files]
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import { createCanvas } from '@napi-rs/canvas'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { writtenIn } from '../../src/layout/document.ts'
import { docxOf } from '../../src/layout/docx.ts'
import { shotsOf } from '../../src/layout/shots.ts'
const { getDocument, OPS } = await import('../../node_modules/pdfjs-dist/legacy/build/pdf.mjs'), [from, to = from] = process.argv.slice(2)
// Word begins a table that goes from right to left at the right, and LibreOffice at the left unless it is told. The marks of its lists are the same
const forOffice = (word: Uint8Array) => {
  const parts = unzipSync(word), D = 'word/document.xml', N = 'word/numbering.xml'
  parts[D] = strToU8(strFromU8(parts[D]).replace(/(<w:bidiVisual\/><w:tblW [^>]*>)/g, '$1<w:jc w:val="end"/>'))
  if (parts[N]) parts[N] = strToU8(strFromU8(parts[N]).replace(/<w:lvl .*?<\/w:lvl>/g, l => l.includes('<w:rtl/>') ? l.replace('<w:lvlJc w:val="left"/>', '<w:lvlJc w:val="right"/>') : l))
  return zipSync(parts)
}
// What is on this machine, by its own name or by that of one as wide. PLAIN=1: only what every computer has
const PLAIN = ['Arial', 'Times New Roman', 'Courier New', 'Calibri', 'Cambria'], here = new Set([...PLAIN, ...process.env.PLAIN ? [] : execSync('fc-list : family').toString().split(/[,\n]/).map(s => s.trim())])
fs.mkdirSync(to, { recursive: true })
for (const f of fs.readdirSync(from).filter(f => f.endsWith('.pdf'))) try {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(`${from}/${f}`)), verbosity: 0, fontExtraProperties: true }).promise, w = await writtenIn(doc, OPS, undefined, createCanvas)
  fs.writeFileSync(`${to}/${f.replace(/pdf$/, 'docx')}`, forOffice(docxOf(w, await shotsOf(doc, w, OPS, createCanvas, async (c, t) => new Uint8Array(await c.encode(t, ...t === 'jpeg' ? [88] : []))), f => here.has(f))))
  doc.loadingTask.destroy()
} catch (e) { console.log(f, e) }
