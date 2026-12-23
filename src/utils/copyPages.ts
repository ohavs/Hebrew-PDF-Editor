import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRef, PDFStream, PDFString, type PDFContext, type PDFObject, type PDFPage } from 'pdf-lib'
import { carryForm } from '../forms/write'
import { carryDetails } from './details'
import { carryLabels } from './pageLabels'

/*
 * Pages from one document into another. pdf-lib's own copyPages takes along
 * whatever a page refers to, and a link refers to the page it leads to: that
 * page came along whole, in no list of pages but there for whoever looks. A
 * page that was taken out must be out, so nothing here may copy pages without
 * going through this. (In a long document it did not even get that far: from
 * link to page to link, it ran out of stack.)
 */
const N = (name: string) => PDFName.of(name)
const MARK = N('HebrewPdfPage')

/** Goes over everything that can be reached from these. */
function reach(context: PDFContext, from: Array<PDFObject | undefined>, skip?: Set<PDFRef>): Set<PDFObject> {
  const seen = new Set<PDFObject>(), left = [...from]
  while (left.length) {
    const o = left.pop()
    if (!o || seen.has(o)) continue
    if (o instanceof PDFRef) { if (skip?.has(o)) continue; seen.add(o); left.push(context.lookup(o)) }
    else if (o instanceof PDFArray) { seen.add(o); left.push(...o.asArray()) }
    else if (o instanceof PDFDict) { seen.add(o); left.push(...o.values()) }
    else if (o instanceof PDFStream) { seen.add(o); left.push(...o.dict.values()) }
  }
  return seen
}

/** Leaves out what nothing in the document leads to. */
export function sweep(context: PDFContext) {
  const seen = reach(context, [context.trailerInfo.Root, context.trailerInfo.Info])
  for (const [ref] of context.enumerateIndirectObjects()) if (!seen.has(ref)) context.delete(ref)
}

const textOf = (o: unknown) => o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : null
/** Places that the file calls by name. */
function names(doc: PDFDocument): Map<string, PDFArray> {
  const out = new Map<string, PDFArray>(), { context, catalog } = doc
  const add = (name: string | null, value: unknown) => {
    const v = value instanceof PDFDict ? value.lookup(N('D')) : value
    if (name !== null && v instanceof PDFArray) out.set(name, v)
  }
  const old = catalog.lookup(N('Dests'))
  if (old instanceof PDFDict) for (const [k, v] of old.entries()) add(k.decodeText(), context.lookup(v))
  const tree = catalog.lookup(N('Names')), left = [tree instanceof PDFDict ? tree.lookup(N('Dests')) : undefined], seen = new Set<unknown>()
  while (left.length) {
    const node = left.pop()
    if (!(node instanceof PDFDict) || seen.has(node)) continue
    seen.add(node)
    const kids = node.lookup(N('Kids')), pairs = node.lookup(N('Names'))
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) left.push(kids.lookup(i) as PDFDict)
    if (pairs instanceof PDFArray) for (let i = 0; i + 1 < pairs.size(); i += 2) add(textOf(pairs.lookup(i)), pairs.lookup(i + 1))
  }
  return out
}
/** Where a link or a line of the contents leads: its `Dest`, or the `D` of its action. */
function holder(o: PDFDict): [PDFDict, PDFName] | null {
  if (o.has(N('Dest'))) return [o, N('Dest')]
  const a = o.lookup(N('A'))
  return a instanceof PDFDict && a.lookup(N('S')) === N('GoTo') ? [a, N('D')] : null
}

// Once is enough: afterwards the names are gone from the links
const spelled = new WeakSet<PDFDocument>()
/** Names are kept outside the pages and do not come along with them, so links say the place itself. */
function spellOut(doc: PDFDocument) {
  if (spelled.has(doc)) return
  spelled.add(doc)
  let known: Map<string, PDFArray> | null = null
  for (const page of doc.getPages()) {
    const notes = page.node.Annots()
    for (let i = 0; i < (notes?.size() ?? 0); i++) {
      const note = doc.context.lookup(notes!.get(i)), at = note instanceof PDFDict ? holder(note) : null
      const name = at && textOf(at[0].lookup(at[1]))
      if (!at || name === null) continue
      const place = (known ??= names(doc)).get(name)
      if (place) at[0].set(at[1], place)
    }
  }
}

/** A field knows all its boxes, on every page, with what was written in them. Those of pages that did not come go. */
function pruneFields(context: PDFContext, pages: PDFPage[]) {
  const here = new Set<PDFObject>(), tops = new Set<PDFDict>()
  for (const page of pages) for (const ref of page.node.Annots()?.asArray() ?? []) { const o = context.lookup(ref); if (o) here.add(o) }
  for (const o of here) {
    let top = o
    for (let k = 0; k < 40 && top instanceof PDFDict; k++) { const up = top.lookup(N('Parent')); if (!(up instanceof PDFDict)) break; top = up }
    if (top !== o && top instanceof PDFDict) tops.add(top)
  }
  const stays = (o: PDFObject | undefined, depth: number): boolean => {
    if (!(o instanceof PDFDict)) return false
    const kids = o.lookup(N('Kids'))
    if (here.has(o) || !(kids instanceof PDFArray) || depth > 40) return here.has(o)
    const left = kids.asArray().filter(k => stays(context.lookup(k), depth + 1))
    if (left.length < kids.size()) o.set(N('Kids'), context.obj(left))
    return left.length > 0
  }
  for (const top of tops) stays(top, 0)
}

/** Copies these pages, ready to be added in any order. What they lead to among them still leads there; the rest stays out. */
export async function copyPages(from: PDFDocument, to: PDFDocument, which: number[]): Promise<PDFPage[]> {
  spellOut(from)
  const { context } = to, before = new Set(context.enumerateIndirectObjects().map(([ref]) => ref)), own = from.getPages()
  // While it copies, whatever refers to a page finds only a note of which page it is
  own.forEach((p, i) => { p.node.delete(N('B')); from.context.assign(p.ref, from.context.obj({ [MARK.decodeText()]: i })) })
  let copied: PDFPage[]
  try { copied = await to.copyPages(from, which) } finally { own.forEach(p => from.context.assign(p.ref, p.node)) }

  const real = new Map<number, PDFRef>(), stray = new Map<PDFRef, PDFRef | null>()
  copied.forEach((p, k) => { if (!real.has(which[k])) real.set(which[k], p.ref) })
  const fresh = context.enumerateIndirectObjects().filter(([ref]) => !before.has(ref))
  for (const [ref, o] of fresh) {
    const at = o instanceof PDFDict ? o.get(MARK) : undefined
    if (at instanceof PDFNumber) stray.set(ref, real.get(at.asNumber()) ?? null)
  }
  const point = (o: PDFObject | undefined, seen: Set<PDFObject>) => {
    const left = [o]
    while (left.length) {
      const x = left.pop()
      if (!x || seen.has(x)) continue
      seen.add(x)
      if (x instanceof PDFArray) for (let i = 0; i < x.size(); i++) {
        const v = x.get(i)
        if (v instanceof PDFRef && stray.has(v)) x.set(i, stray.get(v) ?? PDFNull); else left.push(v)
      } else if (x instanceof PDFDict || x instanceof PDFStream) {
        const dict = x instanceof PDFStream ? x.dict : x
        for (const [k, v] of dict.entries()) if (v instanceof PDFRef && stray.has(v)) { const r = stray.get(v); if (r) dict.set(k, r); else dict.delete(k) } else left.push(v)
      }
    }
  }
  const seen = new Set<PDFObject>()
  if (stray.size) for (const [ref, o] of fresh) if (!stray.has(ref)) point(o, seen)
  for (const ref of stray.keys()) context.delete(ref)
  pruneFields(context, copied)
  const kept = reach(context, copied.map(p => p.ref), before)
  for (const [ref] of fresh) if (!kept.has(ref)) context.delete(ref)
  return copied
}

/**
 * The file's own table of contents, for a document made of the same pages:
 * `which[i]` is the page of `from` that is page i of `to`. Lines whose page is
 * gone go with it, unless something under them stayed. They are put under
 * `into`, and the answer is how many of them are in view.
 */
function contentsInto(from: PDFDocument, to: PDFDocument, which: Array<number | null>, into: PDFDict, ref: PDFRef): number {
  const top = from.catalog.lookup(N('Outlines'))
  if (!(top instanceof PDFDict)) return 0
  const { context } = to, at = new Map(from.getPages().map((p, i) => [p.ref, i])), pages = to.getPages(), seen = new Set<PDFDict>()
  let known: Map<string, PDFArray> | null = null
  /** The place in the new document. Null if its page is gone, undefined if it leads to no page to begin with. */
  const place = (item: PDFDict): PDFArray | null | undefined => {
    const h = holder(item)
    if (!h) return undefined
    const said = h[0].lookup(h[1]), name = textOf(said), dest = name === null ? said : (known ??= names(from)).get(name)
    if (!(dest instanceof PDFArray)) return undefined
    const page = dest.get(0), i = page instanceof PDFRef ? at.get(page) : page instanceof PDFNumber ? page.asNumber() : undefined
    const now = i === undefined ? -1 : which.indexOf(i)
    if (now < 0 || !pages[now]) return null
    const rest = dest.asArray().slice(1).map(v => from.context.lookup(v)).map(v => v instanceof PDFName || v instanceof PDFNumber ? v : PDFNull)
    return context.obj([pages[now].ref, ...rest]) as PDFArray
  }
  const level = (parent: PDFDict, up: PDFRef, into: PDFDict, depth: number): number => {
    let count = 0, last: [PDFRef, PDFDict] | null = null
    for (let o = parent.lookup(N('First')); o instanceof PDFDict && !seen.has(o); o = o.lookup(N('Next'))) {
      const item = o
      seen.add(item)
      const title = textOf(item.lookup(N('Title'))), made = context.obj({ Title: PDFHexString.fromText(title ?? ''), Parent: up }) as PDFDict, ref = context.register(made)
      const under = depth < 32 ? level(item, ref, made, depth + 1) : 0, dest = place(item), act = item.lookup(N('A'))
      const url = act instanceof PDFDict && act.lookup(N('S')) === N('URI') ? act.lookup(N('URI')) : null
      if (dest) made.set(N('Dest'), dest)
      else if (url instanceof PDFString || url instanceof PDFHexString) made.set(N('A'), context.obj({ S: 'URI', URI: url }))
      else if (!under && dest === null) { context.delete(ref); continue }
      const open = item.lookup(N('Count')), shut = open instanceof PDFNumber && open.asNumber() < 0
      if (under) made.set(N('Count'), PDFNumber.of(shut ? -under : under))
      for (const k of ['F', 'C']) { const v = item.lookup(N(k)); if (v instanceof PDFNumber) made.set(N(k), v); else if (v instanceof PDFArray && v.asArray().every(x => x instanceof PDFNumber)) made.set(N(k), context.obj(v.asArray())) }
      if (last) { last[1].set(N('Next'), ref); made.set(N('Prev'), last[0]) } else into.set(N('First'), ref)
      into.set(N('Last'), ref)
      last = [ref, made]
      count += 1 + (shut ? 0 : under)
    }
    return count
  }
  return level(top, ref, into, 0)
}
export function carryContents(from: PDFDocument, to: PDFDocument, which: Array<number | null>) {
  if (to.catalog.has(N('Outlines'))) return
  const made = to.context.obj({ Type: 'Outlines' }) as PDFDict, ref = to.context.register(made), count = contentsInto(from, to, which, made, ref)
  if (!count) { to.context.delete(ref); return }
  made.set(N('Count'), PDFNumber.of(count))
  to.catalog.set(N('Outlines'), ref)
}

/** One of the files that a document was put together from: `which[i]` is its page that is page i there, null for those of others. */
export interface Part { from: PDFDocument; name: string; which: Array<number | null> }
const same = (a: string, b: string) => a.replace(/\.pdf$/i, '').trim().toLowerCase() === b.replace(/\.pdf$/i, '').trim().toLowerCase()
/**
 * The contents of a document put together from several: a line for each file, by
 * its name, that leads to the first of its pages, and its own contents under it.
 * A file whose contents are all under its own name says that already.
 */
export function joinContents(to: PDFDocument, parts: Part[]) {
  const { context } = to, pages = to.getPages(), top = context.obj({ Type: 'Outlines' }) as PDFDict, root = context.register(top)
  let last: [PDFRef, PDFDict] | null = null, count = 0
  const add = (ref: PDFRef, line: PDFDict) => {
    line.set(N('Parent'), root)
    line.delete(N('Next'))
    if (last) { last[1].set(N('Next'), ref); line.set(N('Prev'), last[0]) } else { top.set(N('First'), ref); line.delete(N('Prev')) }
    top.set(N('Last'), ref)
    last = [ref, line]
  }
  for (const { from, name, which } of [...parts].sort((a, b) => a.which.findIndex(p => p !== null) - b.which.findIndex(p => p !== null))) {
    const first = which.findIndex(p => p !== null)
    if (first < 0) continue
    const line = context.obj({ Title: PDFHexString.fromText(name.replace(/\.pdf$/i, '')), Dest: [pages[first].ref, 'XYZ', null, null, null] }) as PDFDict, ref = context.register(line)
    const inside = contentsInto(from, to, which, line, ref), only = line.get(N('First')), under = only === line.get(N('Last')) ? context.lookup(only) : undefined
    if (only instanceof PDFRef && under instanceof PDFDict && same(textOf(under.lookup(N('Title'))) ?? '', name)) { add(only, under); context.delete(ref); count += inside; continue }
    if (inside) line.set(N('Count'), PDFNumber.of(inside))
    add(ref, line)
    count += 1 + inside
  }
  if (!count) { context.delete(root); return }
  top.set(N('Count'), PDFNumber.of(count))
  to.catalog.set(N('Outlines'), root)
}

/** The same document with these of its pages, in this order. A page may come twice. */
export async function withPages(from: PDFDocument, order: number[]): Promise<PDFDocument> {
  const to = await PDFDocument.create()
  for (const page of await copyPages(from, to, order)) to.addPage(page)
  carryForm(from, to)
  carryDetails(from, to)
  carryContents(from, to, order)
  carryLabels(from, to, order)
  return to
}
