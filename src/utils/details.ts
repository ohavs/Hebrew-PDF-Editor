import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString } from 'pdf-lib'
import { lock, passwordOf, unlock, keepPassword } from './lock'

/** What a file says about itself, besides its pages. */
export const DETAILS = { title: 'Title', author: 'Author', subject: 'Subject', keywords: 'Keywords' } as const
export type Details = Record<keyof typeof DETAILS, string>
const FIELDS = Object.keys(DETAILS) as Array<keyof Details>
export interface About { details: Details; made: string; with: string }

// The document on the screen goes on being the one that was opened, with what it said then
const written = new WeakMap<Uint8Array, About>()

/** "D:20240312…" as a date. */
function dateOf(text: unknown): string {
  const m = /^D?:?(\d{4})(\d\d)?(\d\d)?/.exec(String(text ?? ''))
  return m ? new Date(+m[1], +(m[2] ?? 1) - 1, +(m[3] ?? 1)).toLocaleDateString('he-IL') : ''
}

export async function readDetails(pdfDoc: { getMetadata: () => Promise<any> }, bytes: Uint8Array): Promise<About> {
  const known = written.get(bytes)
  if (known) return known
  const { info, metadata } = await pdfDoc.getMetadata()
  const said = (v: unknown) => (Array.isArray(v) ? v.join(', ') : typeof v === 'string' ? v : '').trim()
  return {
    details: {
      title: said(info?.Title) || said(metadata?.get('dc:title')), author: said(info?.Author) || said(metadata?.get('dc:creator')),
      subject: said(info?.Subject), keywords: said(info?.Keywords),
    },
    made: dateOf(info?.CreationDate), with: said(info?.Creator) || said(info?.Producer),
  }
}

/** The same file saying this about itself. `clean` takes away the rest too: which program made it, when, and for whom. */
export async function writeDetails(bytes: Uint8Array, about: About, clean = false): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await unlock(bytes), { updateMetadata: false }), { context, catalog } = doc
  const there = context.lookup(context.trailerInfo.Info), info = there instanceof PDFDict && !clean ? there : context.obj({})
  if (clean && context.trailerInfo.Info instanceof PDFRef) context.delete(context.trailerInfo.Info)
  for (const field of FIELDS) {
    const name = PDFName.of(DETAILS[field]), value = about.details[field].trim()
    if (value) info.set(name, PDFHexString.fromText(value))
    else info.delete(name)
  }
  if (info !== there) context.trailerInfo.Info = context.register(info)
  // The same things said a second time, in another way; readers go by this one when the two differ
  const again = catalog.get(PDFName.of('Metadata'))
  if (again) { catalog.delete(PDFName.of('Metadata')); if (again instanceof PDFRef) context.delete(again) }
  const password = passwordOf(bytes), plain = await doc.save({ addDefaultPage: false, updateFieldAppearances: false })
  const out = password ? await lock(plain, password) : plain
  if (password) keepPassword(out, password)
  written.set(out, clean ? { ...about, made: '', with: '' } : about)
  return out
}

/** Pages copied to a new document leave behind what the old one said about itself. */
export function carryDetails(from: PDFDocument, to: PDFDocument) {
  const old = from.context.lookup(from.context.trailerInfo.Info), now = to.context.lookup(to.context.trailerInfo.Info)
  if (!(old instanceof PDFDict) || !(now instanceof PDFDict)) return
  for (const field of [...Object.values(DETAILS), 'Creator', 'CreationDate']) {
    const name = PDFName.of(field), value = old.lookup(name)
    if (value instanceof PDFString || value instanceof PDFHexString) now.set(name, PDFHexString.fromText(value.decodeText()))
    else now.delete(name)
  }
}
