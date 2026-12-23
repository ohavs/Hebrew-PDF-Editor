import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString, type PDFDocument } from 'pdf-lib'

/*
 * What a file calls its pages: "V-101", "iv". It says so by place, "from page 3
 * on: this", and not on the pages themselves. So whatever adds pages, takes
 * them out or moves them has to say it again, or the names are of other pages.
 */
const N = (name: string) => PDFName.of(name), KEY = N('PageLabels')

/** One page's: the text before the number, how the number is written, and the number. */
interface Label { before: string; style: string | null; n: number }
type Labels = Array<Label | null>

/** Of every page, in the order of the file. Null when the file does not name its pages. */
export function readLabels(doc: PDFDocument): Labels | null {
  const starts: Array<[number, Label]> = [], left: unknown[] = [doc.catalog.lookup(KEY)], seen = new Set<unknown>()
  while (left.length) {
    const node = left.pop()
    if (!(node instanceof PDFDict) || seen.has(node)) continue
    seen.add(node)
    const kids = node.lookup(N('Kids')), nums = node.lookup(N('Nums'))
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) left.push(kids.lookup(i))
    if (nums instanceof PDFArray) for (let i = 0; i + 1 < nums.size(); i += 2) {
      const at = nums.lookup(i), said = nums.lookup(i + 1)
      if (!(at instanceof PDFNumber) || !(said instanceof PDFDict)) continue
      const before = said.lookup(N('P')), style = said.lookup(N('S')), n = said.lookup(N('St'))
      starts.push([at.asNumber(), { before: before instanceof PDFString || before instanceof PDFHexString ? before.decodeText() : '', style: style instanceof PDFName ? style.decodeText() : null, n: n instanceof PDFNumber ? n.asNumber() : 1 }])
    }
  }
  if (!starts.length) return null
  starts.sort((a, b) => a[0] - b[0])
  let k = -1
  return doc.getPageIndices().map(i => {
    while (starts[k + 1]?.[0] <= i) k++
    return k < 0 ? null : { ...starts[k][1], n: starts[k][1].n + i - starts[k][0] }
  })
}

/** Says it again, for the pages the document has now. */
export function writeLabels(doc: PDFDocument, labels: Labels) {
  if (!labels.some(l => l && (l.before || l.style))) { doc.catalog.delete(KEY); return }
  const nums = doc.context.obj([]) as PDFArray
  let last: Label | null | undefined
  labels.forEach((l, i) => {
    // Pages that go on counting from the one before need no word of their own
    const goesOn = last !== undefined && (l?.before ?? '') === (last?.before ?? '') && (l?.style ?? null) === (last?.style ?? null) && (!l?.style || l.n === last!.n + 1)
    last = l
    if (goesOn) return
    const said = doc.context.obj({}) as PDFDict
    if (l?.before) said.set(N('P'), PDFHexString.fromText(l.before))
    if (l?.style) { said.set(N('S'), N(l.style)); if (l.n !== 1) said.set(N('St'), PDFNumber.of(l.n)) }
    nums.push(PDFNumber.of(i))
    nums.push(said)
  })
  doc.catalog.set(KEY, doc.context.obj({ Nums: nums }))
}

/** For a document made of the pages of another: `which[i]` is the page of `from` that is page i of `to`. */
export function carryLabels(from: PDFDocument, to: PDFDocument, which: number[]) {
  const labels = readLabels(from)
  if (labels) writeLabels(to, which.map(i => labels[i] ?? null))
}

/** For a document put together from several. A file that only counts its pages, 1 2 3, calls them nothing: they would count from 1 again in the middle. */
export function joinLabels(to: PDFDocument, parts: Array<{ from: PDFDocument; which: Array<number | null> }>) {
  const all: Labels = to.getPageIndices().map(() => null)
  for (const { from, which } of parts) {
    const labels = readLabels(from)
    if (labels?.some(l => l && (l.before || (l.style && l.style !== 'D')))) which.forEach((p, i) => { if (p !== null) all[i] = labels[p] ?? null })
  }
  if (all.some(Boolean)) writeLabels(to, all.map((l, i) => l ?? { before: '', style: 'D', n: i + 1 }))
}

/**
 * Around putting pages into a document: `put` puts `count` of them at `at`, and
 * the pages after them keep the names they had. The new ones have those they
 * came with, if any.
 */
export function keepingLabels(doc: PDFDocument, at: number, count: number, put: () => void, theirs: Labels = []) {
  const labels = readLabels(doc)
  put()
  if (labels) writeLabels(doc, [...labels.slice(0, at), ...Array.from({ length: count }, (_, i) => theirs[i] ?? null), ...labels.slice(at)])
}
