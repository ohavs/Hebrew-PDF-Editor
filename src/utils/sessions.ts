// ─────────────────────────────────────────────────────────────
// Session persistence via IndexedDB
// Stores the full PDF bytes + annotations + metadata so a user can
// resume working exactly where they left off, even after closing the tab.
// ─────────────────────────────────────────────────────────────
import type { Annotation, FormField, PageInfo } from '../store/types'

const DB_NAME = 'hebrew-pdf-editor'
const STORE = 'sessions'
const DB_VERSION = 1

export interface PdfSession {
  id: string
  name: string
  pdfBytes: ArrayBuffer
  annotations: Annotation[]
  formFields: FormField[]
  pageOrder: number[]
  pageInfos: PageInfo[]
  watermark?: unknown
  pageNumbers?: unknown
  pageCount: number
  currentPage: number
  zoom: number
  thumbnail: string // dataURL
  /** Which first page the thumbnail shows, so it is redrawn only when that changes */
  thumbOf?: string
  fileSize: number
  createdAt: number
  updatedAt: number
  /** Holds work that is in no file yet */
  unsaved?: boolean
  /** In the recycle bin: since when, and the id to return to */
  trashed?: { at: number; id: string }
}

/** Everything a list of documents needs. Kept apart from the documents, so that
 *  drawing a list does not read every saved file into memory. */
export type SessionMeta = Omit<PdfSession, 'pdfBytes' | 'annotations' | 'formFields' | 'pageInfos' | 'pageOrder'>

const META_DB = 'hebrew-pdf-editor-list'
const META = 'meta'

function open(name: string, version: number, store: string): () => Promise<IDBDatabase> {
  let opened: Promise<IDBDatabase> | null = null
  return () => opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(store)) {
        const os = req.result.createObjectStore(store, { keyPath: 'id' })
        if (store === STORE) os.createIndex('updatedAt', 'updatedAt')
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => { opened = null; reject(req.error) }
  })
}
const documents = open(DB_NAME, DB_VERSION, STORE)
const metas = open(META_DB, 1, META)

async function run<T>(db: () => Promise<IDBDatabase>, store: string, mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await db()).transaction(store, mode)
  const req = fn(transaction.objectStore(store))
  return new Promise<T>((resolve, reject) => {
    // A write counts once it is committed: a full disk shows up only then
    if (mode === 'readwrite') transaction.oncomplete = () => resolve(req.result)
    else req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    transaction.onabort = () => reject(transaction.error ?? req.error)
  })
}
const tx = <T,>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) => run(documents, STORE, mode, fn)
const metaTx = <T,>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) => run(metas, META, mode, fn)

function metaOf({ pdfBytes: _b, annotations: _a, formFields: _f, pageInfos: _i, pageOrder: _o, ...meta }: PdfSession): SessionMeta {
  return meta
}

/** Generate a stable session id from a file name. */
export function sessionIdForName(name: string): string {
  return 'sess_' + name.replace(/[^a-zA-Z0-9֐-׿]/g, '_').slice(0, 60)
}

export class StorageFullError extends Error {
  constructor() { super('storage full'); this.name = 'StorageFullError' }
}

async function put(session: PdfSession): Promise<void> {
  await tx('readwrite', store => store.put(session))
  await metaTx('readwrite', store => store.put(metaOf(session)))
}

/**
 * Save a document. When the storage is full, the recycle bin makes room, oldest
 * first; a document the user has not deleted is never given up for another.
 */
export async function saveSession(session: PdfSession): Promise<void> {
  let bin: SessionMeta[] | null = null
  for (;;) {
    try { return await put(session) } catch (e: any) {
      const full = e?.name === 'QuotaExceededError' || /quota|storage/i.test(String(e?.message || e))
      if (!full) { console.error('saveSession failed', e); throw e }
      bin ??= (await listSessions()).filter(m => m.trashed && m.id !== session.id).sort((a, b) => a.trashed!.at - b.trashed!.at)
      const oldest = bin.shift()
      if (!oldest) throw new StorageFullError()
      await deleteSession(oldest.id)
    }
  }
}

/** How long the recycle bin keeps a document. */
export const BIN_DAYS = 30
const DAY = 24 * 3600 * 1000
export const daysLeft = (m: SessionMeta) => Math.max(1, Math.ceil(BIN_DAYS - (Date.now() - m.trashed!.at) / DAY))

async function move(id: string, change: (s: PdfSession) => PdfSession): Promise<PdfSession | null> {
  const session = await getSession(id)
  if (!session) return null
  const next = change(session)
  // The new place first: a failure half way leaves two, never none
  await saveSession(next)
  await deleteSession(id)
  return next
}

/** To the recycle bin, under an id of its own: a new file of that name may come. */
export const trashSession = (id: string) =>
  move(id, s => ({ ...s, id: `bin_${Date.now()}_${id}`, trashed: { at: Date.now(), id } }))

/** Back from the bin. If its name was taken meanwhile, it gets a number. */
export async function restoreSession(id: string): Promise<PdfSession | null> {
  const taken = new Set((await listSessions()).map(m => m.id))
  return move(id, ({ trashed, ...s }) => {
    if (!taken.has(trashed!.id)) return { ...s, id: trashed!.id }
    const base = s.name.replace(/\.pdf$/i, '')
    for (let n = 2; ; n++) {
      const name = `${base} (${n}).pdf`
      if (!taken.has(sessionIdForName(name))) return { ...s, name, id: sessionIdForName(name) }
    }
  })
}

/** Whatever has been in the bin for its full time goes. */
export async function emptyOldBin(all: SessionMeta[]): Promise<SessionMeta[]> {
  const old = all.filter(m => m.trashed && Date.now() - m.trashed.at > BIN_DAYS * DAY)
  for (const m of old) await deleteSession(m.id)
  return old.length ? all.filter(m => !old.includes(m)) : all
}

export async function getSession(id: string): Promise<PdfSession | undefined> {
  try {
    return await tx('readonly', store => store.get(id))
  } catch (e) {
    console.warn('getSession failed', e)
    return undefined
  }
}

export async function deleteSession(id: string): Promise<void> {
  try {
    await tx('readwrite', store => store.delete(id))
    await metaTx('readwrite', store => store.delete(id))
  } catch (e) {
    console.warn('deleteSession failed', e)
  }
}

export async function getMeta(id: string): Promise<SessionMeta | undefined> {
  try {
    return await metaTx<SessionMeta | undefined>('readonly', store => store.get(id))
  } catch (e) {
    console.warn('getMeta failed', e)
    return undefined
  }
}

/**
 * Every saved document, newest first. The two stores are brought back in step
 * here: documents saved by an earlier version have no entry in the list yet.
 */
export async function listSessions(): Promise<SessionMeta[]> {
  try {
    const [ids, known] = await Promise.all([
      tx<IDBValidKey[]>('readonly', store => store.getAllKeys()),
      metaTx<SessionMeta[]>('readonly', store => store.getAll()),
    ])
    const byId = new Map(known.map(m => [m.id, m]))
    const list: SessionMeta[] = []
    for (const id of ids as string[]) {
      let meta = byId.get(id)
      if (!meta) {
        const session = await getSession(id)
        if (!session) continue
        meta = metaOf(session)
        await metaTx('readwrite', store => store.put(meta))
      }
      list.push(meta)
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt)
  } catch (e) {
    console.warn('listSessions failed', e)
    return []
  }
}
