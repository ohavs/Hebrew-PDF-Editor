import { usePDFStore, useUIStore } from '../store'
import { originOf } from '../store/tabs'
import { binFile, deleteSession, getMeta, sessionIdForName } from '../utils/sessions'
import { isAndroid, isNative } from './host'

/*
 * The file on the disk that a document was opened from, and saving over it.
 * Windows only. A file opened from outside is known to the native side; one that was
 * dropped or picked, to the web view. Both are forgotten when the app closes.
 */
export interface Original {
  name: string
  /** The folder it lies in, where that is known */
  folder: string
  /** Null when it is not there any more */
  read: () => Promise<ArrayBuffer | null>
  /** Has to be asked right after the press that wants it */
  may: () => Promise<boolean>
  write: (blob: Blob) => Promise<void>
}
type Handle = FileSystemFileHandle & { requestPermission: (o: { mode: 'readwrite' }) => Promise<PermissionState> }
const windows = isNative && !isAndroid

const ofHandle = (handle: Handle): Original => ({
  name: handle.name, folder: '',
  read: () => handle.getFile().then(f => f.arrayBuffer()).catch(() => null),
  may: async () => await handle.requestPermission({ mode: 'readwrite' }) === 'granted',
  write: async blob => {
    // What is written takes the place of the file only when it is closed
    const out = await handle.createWritable()
    try { await out.write(blob); await out.close() } catch (e) { await out.abort().catch(() => {}); throw e }
  },
})

const files = new WeakMap<File, Promise<Original | null>>()
/** Where a file that was dropped or picked lies. */
export const originalOf = (file: File) => files.get(file)

/** Notes where dropped files come from, before anyone takes them. */
export function watchDrops() {
  if (windows) window.addEventListener('drop', e => {
    const dropped = [...e.dataTransfer?.files ?? []]
    ;[...e.dataTransfer?.items ?? []].filter(i => i.kind === 'file').forEach((item, i) => {
      const handle: Promise<Handle | null> | undefined = (item as any).getAsFileSystemHandle?.()
      if (dropped[i] && handle) files.set(dropped[i], handle.then(h => h?.kind === 'file' ? ofHandle(h) : null, () => null))
    })
  }, true)
}

/** Lets the user choose a file for this input, by a window that also tells where it lies if there is one. */
export async function pickFor(input: HTMLInputElement) {
  const show = windows && (window as any).showOpenFilePicker as ((o: object) => Promise<Handle[]>) | undefined
  if (!show) return input.click()
  try {
    const chosen = await show({ multiple: input.multiple, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] })
    const list = new DataTransfer()
    for (const handle of chosen) { const file = await handle.getFile(); files.set(file, Promise.resolve(ofHandle(handle))); list.items.add(file) }
    input.files = list.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  } catch (e: any) { if (e?.name !== 'AbortError') input.click() }
}

/** `holds` is what the file held when we last knew, and `ours` what we wrote there ourselves. */
const known = new Map<string, { file: Original; pages: number; holds: string; ours?: string }>()
const key = (name: string, origin: string | null) => `${origin}\n${name}`

/** The document on the screen was opened from this file. */
export function cameFrom(file: Original | null | undefined) {
  const { fileName, origin, pageCount } = usePDFStore.getState()
  if (file && origin) known.set(key(fileName, origin), { file, pages: pageCount, holds: origin })
}
/** The document has another name now, and is still of that file. */
export function originalFollows(from: string, to: string) {
  for (const [k, at] of [...known]) if (k.endsWith(`\n${from}`)) known.set(k.slice(0, -from.length) + to, at)
}

/** Saves over the file the document came from, if there is one and the user wants that. 'copy': as a file of its own. */
export async function saveOver(edited: () => Promise<Uint8Array>): Promise<boolean | 'copy'> {
  const { fileName, origin, pdfDoc } = usePDFStore.getState(), at = known.get(key(fileName, origin))
  if (!at) return 'copy'
  const { confirm, addToast } = useUIStore.getState(), { name, folder } = at.file
  const how = await confirm({
    title: 'לשמור על הקובץ המקורי?',
    message: `השינויים ייכתבו לתוך "${name}"${folder ? ` שבתיקייה "${folder}"` : ' שממנו פתחת'}. הגרסה הקודמת תישמר 30 יום בסל המחזור שבאפליקציה.`,
    confirmLabel: 'שמירה על המקור', other: 'שמירה כקובץ חדש', cancelLabel: 'ביטול',
  })
  if (how !== true) return how === 'other' ? 'copy' : false
  let kept: string | null = null
  try {
    if (!await at.file.may()) throw new Error('not allowed')
    const bytes = await edited(), old = await at.file.read(), now = old && await originOf(old)
    if (now && now !== at.holds && !await confirm({
      title: 'הקובץ השתנה מאז שפתחת אותו',
      message: `תוכנה אחרת שמרה שינויים ב"${name}". שמירה תחליף גם אותם. הגרסה הזאת שלו תישמר 30 יום בסל המחזור שבאפליקציה.`,
      confirmLabel: 'להחליף בכל זאת', danger: true,
    })) return false
    // What we wrote there ourselves is this very document
    if (old && now !== at.ours) kept = await binFile(name.replace(/\.pdf$/i, '') + ' (גרסה קודמת).pdf', new Uint8Array(old), at.pages, (await getMeta(sessionIdForName(fileName)))?.thumbnail)
    await at.file.write(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
    at.holds = at.ours = await originOf(bytes as BufferSource)
    // Opened again from there, it is this document
    if (usePDFStore.getState().pdfDoc === pdfDoc) { usePDFStore.setState({ origin: at.holds }); known.set(key(fileName, at.holds), at) }
    addToast(`השינויים נשמרו ב"${name}"`, 'success')
    return true
  } catch (e: any) {
    console.error('not saved over the file', e)
    if (kept) await deleteSession(kept)
    addToast(e?.name === 'StorageFullError' ? 'אין מקום לשמור את הגרסה הקודמת, ולכן הקובץ לא הוחלף. אפשר לשמור כקובץ חדש.'
      : `לא ניתן לכתוב אל "${name}". אולי הוא פתוח בתוכנה אחרת. אפשר לשמור כקובץ חדש.`, 'error')
    return false
  }
}
