import { create } from 'zustand'
import { listSessions, deleteSession, emptyOldBin, trashSession, restoreSession, sessionIdForName, type SessionMeta } from '../utils/sessions'
import type { ToolId } from '../tools/catalog'
import { useFiling } from './filing'

/** What the app remembers about documents and habits, beyond the open document. */

const read = <T,>(key: string, fallback: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? '') as T } catch { return fallback }
}
const write = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* storage full: a habit is not worth an error */ }
}

// A finished job counts half as much two weeks later
const HALF_LIFE = 14 * 24 * 3600 * 1000
type Uses = Partial<Record<ToolId, { score: number; at: number }>>
// The order before there is anything to follow
const START: Partial<Record<ToolId, number>> = { merge: 0.3, unlock: 0.2, organize: 0.1 }
const weight = (u: Uses[ToolId]) => u ? u.score * 2 ** ((u.at - Date.now()) / HALF_LIFE) : 0

export interface Result { tool: ToolId; names: string[]; blob: Blob | null; at: number }

interface Library {
  documents: SessionMeta[]
  /** The recycle bin, last deleted first */
  bin: SessionMeta[]
  loaded: boolean
  starred: string[]
  uses: Uses
  /** The tool now on screen, and whether its results come up in a sheet */
  tool: { id: ToolId; sheet: boolean } | null
  result: Result | null
  /** The signature window should open as soon as the document is on screen */
  sign: boolean
  query: string
  /** The picture that was tapped: it grows into the page */
  hero: { src: string; from: DOMRect } | null
  refresh: () => Promise<void>
  /** To the recycle bin; gives the id it has there */
  trash: (id: string) => Promise<string | null>
  restore: (id: string) => Promise<string | null>
  /** For good */
  destroy: (ids: string[]) => Promise<void>
  toggleStar: (id: string) => void
  setTool: (tool: Library['tool']) => void
  setQuery: (query: string) => void
  setSign: (sign: boolean) => void
  /** Called wherever a file is handed to the user. True if a result sheet tells about it. */
  finished: (blob: Blob, name: string) => boolean
  closeResult: () => void
  setHero: (hero: Library['hero']) => void
}

export const useLibrary = create<Library>()((set, get) => ({
  documents: [],
  bin: [],
  loaded: false,
  starred: read<string[]>('starred', []),
  uses: read<Uses>('toolUses', {}),
  tool: null,
  sign: false,
  query: '',
  result: null,
  hero: null,
  refresh: async () => {
    const all = await emptyOldBin(await listSessions())
    set({
      documents: all.filter(d => !d.trashed),
      bin: all.filter(d => d.trashed).sort((a, b) => b.trashed!.at - a.trashed!.at),
      loaded: true,
    })
  },
  trash: async id => { const s = await trashSession(id); await get().refresh(); return s?.id ?? null },
  restore: async id => {
    const was = get().bin.find(d => d.id === id)?.trashed?.id
    const s = await restoreSession(id)
    // Back under another name: its folder and tags come along
    if (s && was && s.id !== was) useFiling.getState().copied(was, s.id)
    await get().refresh()
    return s?.name ?? null
  },
  destroy: async ids => {
    const gone = get().bin.filter(d => ids.includes(d.id)).map(d => d.trashed!.id)
    for (const id of ids) await deleteSession(id)
    await get().refresh()
    // Unless another document has the name now, or waits in the bin with it
    const { documents, bin } = get()
    useFiling.getState().forget(gone.filter(id => !documents.some(d => d.id === id) && !bin.some(d => d.trashed!.id === id)))
  },
  toggleStar: id => set(s => {
    const starred = s.starred.includes(id) ? s.starred.filter(x => x !== id) : [...s.starred, id]
    write('starred', starred)
    return { starred }
  }),
  setTool: tool => set({ tool }),
  setQuery: query => set({ query }),
  setSign: sign => set({ sign }),
  finished: (blob, name) => {
    const { tool, result, uses } = get()
    if (!tool) return false
    // Pages as pictures, or a split: many files, one job
    const same = result && result.tool === tool.id && Date.now() - result.at < 4000
    if (!same) {
      const next: Uses = { ...uses, [tool.id]: { score: weight(uses[tool.id]) + 1, at: Date.now() } }
      write('toolUses', next)
      set({ uses: next })
    }
    if (!tool.sheet) return false
    set({ result: same
      ? { ...result, names: [...result.names, name], blob: null, at: Date.now() }
      : { tool: tool.id, names: [name], blob, at: Date.now() } })
    return true
  },
  closeResult: () => set({ result: null }),
  setHero: hero => set({ hero }),
}))

/** The three tools for the blocks on the phone's home page. */
export function favouriteTools(uses: Uses): ToolId[] {
  const score = (id: ToolId) => weight(uses[id]) + (START[id] ?? 0)
  const ids = new Set([...Object.keys(START), ...Object.keys(uses)] as ToolId[])
  return [...ids].sort((a, b) => score(b) - score(a)).slice(0, 3)
}

/** Everything the device remembers of a document, when its id becomes another. */
export function follow(from: string, to: string) {
  const { starred } = useLibrary.getState(), pages = read<Record<string, number>>('lastPages', {})
  if (starred.includes(from)) {
    const now = starred.map(x => x === from ? to : x)
    write('starred', now)
    useLibrary.setState({ starred: now })
  }
  if (from in pages) { const { [from]: page, ...rest } = pages; write('lastPages', { ...rest, [to]: page }) }
  useFiling.getState().copied(from, to)
  useFiling.getState().forget([from])
}

/** Where reading stopped, by document. Survives the document leaving the list. */
export function lastPage(name: string): number {
  return read<Record<string, number>>('lastPages', {})[sessionIdForName(name)] ?? 0
}
export function rememberPage(name: string, page: number) {
  const id = sessionIdForName(name)
  const { [id]: _old, ...rest } = read<Record<string, number>>('lastPages', {})
  // Newest last; the oldest of three hundred is forgotten
  write('lastPages', Object.fromEntries([...Object.entries(rest), [id, page]].slice(-300)))
}
