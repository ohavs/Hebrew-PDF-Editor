// node --no-warnings --import ./scripts/read/ts.mjs scripts/convert/structure.ts <folder> [how many mistakes to show] [only this document]
// How much of the structure of the files that documents.cjs made is found. LOOSE=1: they were scanned, and some letters are misread; PART=0/4: every fourth
import fs from 'node:fs'
import { writtenIn } from '../../src/layout/document.ts'
import { createCanvas } from '@napi-rs/canvas'
import type { Block } from '../../src/layout/page.ts'
import { plainText } from '../../src/layout/text.ts'
const { getDocument, OPS } = await import('../../node_modules/pdfjs-dist/legacy/build/pdf.mjs')
const D = process.argv[2], show = +(process.argv[3] ?? 0), only = process.argv[4], T = JSON.parse(fs.readFileSync(`${D}/truth.json`, 'utf8')), sum: Record<string, [number, number]> = {}, bad: string[] = []
const clean = (s: string) => s.normalize('NFKC').replace(/[\s ]+/g, ' ').trim(), add = (k: string, ok: boolean, say?: () => string) => { const s = sum[k] ??= [0, 0]; s[1]++; if (ok) s[0]++; else if (say) bad.push(`${k.padEnd(9)} ${say()}`) }
const hex = (c: string) => c.startsWith('#') ? c : '#' + c.match(/\d+/g)!.slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('')
const LOOSE = !!process.env.LOOSE, [part, parts] = (process.env.PART ?? '0/1').split('/').map(Number)
/** How much two texts have in common, by pairs of letters */
const alike = (a: string, b: string) => {
  if (a === b) return 1
  if (!LOOSE) return 0
  const pairs = (s: string) => { const m = new Map<string, number>(), t = ` ${s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `; for (let i = 0; i < t.length - 1; i++) m.set(t.slice(i, i + 2), (m.get(t.slice(i, i + 2)) ?? 0) + 1); return m }, p = pairs(a), q = pairs(b)
  let both = 0, all = 0
  for (const [k, n] of p) { both += Math.min(n, q.get(k) ?? 0); all += n }
  for (const n of q.values()) all += n
  return all ? 2 * both / all : 1
}
const same = (a: string, b: string, least = 0.8) => alike(a, b) >= (LOOSE ? least : 1)
const near = (a: string, b: string) => a === b || LOOSE && [1, 3, 5].every(i => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) < 48)
for (const [n, t] of T.entries()) {
  if (only ? +only !== n : n % parts !== part) continue
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(`${D}/d${n}.pdf`)), verbosity: 0, fontExtraProperties: true }).promise, got: Block[] = (await writtenIn(doc, OPS, undefined, createCanvas)).flows.flatMap(f => f.items.map(i => i.block))
  const paras = got.flatMap(b => b.kind === 'para' ? [b] : []), tables = got.flatMap(b => b.kind === 'table' ? [b] : []), used = new Set<unknown>(), id = `d${n} ${t.kind}/${t.font}${t.en ? '/en' : ''}`
  let ti = 0
  for (const b of t.blocks) {
    if (b.kind === 'picture') { add('picture', got.some(g => g.kind === 'picture' && Math.abs(g.rect.width - b.width) < (LOOSE ? 8 : 3) && Math.abs(g.rect.height - b.height) < (LOOSE ? 8 : 3)), () => id); continue }
    if (b.kind === 'table') {
      const g = tables[ti++], R = b.rows.length, C = Math.max(...b.rows.map((r: unknown[]) => r.length)), gc = g ? g.xs.length - 1 : 0
      add('tablesize', !!g && gc === C && g.ys.length - 1 === R, () => `${id}: ${R}x${C} came as ${g ? `${g.ys.length - 1}x${gc}` : 'none'}`)
      b.rows.forEach((row: Array<string | null>, r: number) => row.forEach((want, c) => { if (want === null) return
        const cell = g?.cells.find(x => x.row === r && (g.way === 'rtl' ? gc - x.col - x.cols : x.col) === c), text = cell ? clean(cell.blocks.map(p => plainText(p.bits)).join(' ')) : '', [, , rs, cs] = b.cells.find((x: number[]) => x[0] === r && x[1] === c)
        add('cells', same(text, clean(want), 0.6), () => `${id} [${r},${c}] "${want}" came as "${text}"`); if (cell) add('spans', cell.rows === rs && cell.cols === cs, () => `${id} [${r},${c}] ${rs}x${cs} came as ${cell.rows}x${cell.cols}`) }))
      continue
    }
    const want = clean(b.text), g = LOOSE ? paras.filter(p => !used.has(p)).map(p => ({ p, s: alike(clean(plainText(p.bits)), want) })).filter(x => x.s >= 0.8).sort((a, b) => b.s - a.s)[0]?.p : paras.find(p => !used.has(p) && clean(plainText(p.bits)) === want)
    add(b.kind, !!g, () => { const near = paras.filter(p => !used.has(p)).map(p => { const s = clean(plainText(p.bits)); let i = 0; while (i < s.length && s[i] === want[i]) i++; return { s, i } }).sort((a, b) => b.i - a.i)[0]; return `${id} at ${near?.i} of ${want.length}: "${want.slice(Math.max(0, near?.i - 12), near?.i + 30)}" came as "${near?.s.slice(Math.max(0, near.i - 12), near.i + 30)}"` })
    if (!g) continue
    used.add(g)
    add('levels', !!g.heading === (b.kind === 'heading'), () => `${id} ${b.kind} came as level ${g.heading} "${want.slice(0, 40)}"`)
    const main = g.bits.reduce((a, c) => c.text.length > a.text.length ? c : a).look, align = { left: t.en ? 'start' : 'end', right: t.en ? 'end' : 'start', justify: 'both' }[b.align as string] ?? b.align
    add('align', g.align === align || g.rows === 1 && ['start', 'both'].includes(align) && ['start', 'both'].includes(g.align), () => `${id} ${align} came as ${g.align} (${g.rows} rows) "${want.slice(0, 40)}"`)
    add('size', Math.abs(main.size - b.size) < (LOOSE ? Math.max(.6, b.size * .06) : .6), () => `${id} ${b.size} came as ${main.size} "${want.slice(0, 40)}"`); add('colour', near(main.color, hex(b.color)), () => `${id} ${b.color} ${main.color}`)
    const dark = clean(g.bits.filter(x => x.look.bold).map(x => x.text).join(' ')), hope = clean(b.bold.join(' ')); add('bold', same(dark, hope), () => `${id} "${hope}" came as "${dark}"`)
    add('list', !!g.mark === (b.kind === 'item') && (!g.mark || (g.mark.kind === 'bullet') === (b.list === 'UL')) || /^\d+\./.test(want), () => `${id} ${b.list} ${JSON.stringify(g.mark?.text)} "${want.slice(0, 40)}"`)
  }
  add('nothing else', paras.every(p => used.has(p)) && ti === tables.length, () => `${id}: ${paras.filter(p => !used.has(p)).length} paragraphs, ${tables.length - ti} tables ${paras.filter(p => !used.has(p)).slice(0, 2).map(p => `"${plainText(p.bits).slice(0, 50)}"`)}`)
  { const n = got.filter(g => g.kind === 'picture').length, m = t.blocks.filter(b => b.kind === 'picture').length; add('no other picture', n <= m, () => `${id}: ${n} for ${m}`) }
  doc.loadingTask.destroy()
}
console.log(Object.entries(sum).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(' | ')); if (show) console.log(bad.slice(0, show).join('\n'))
