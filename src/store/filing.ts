import { create } from 'zustand'

/**
 * Folders and tags. A document is in one folder at most and has any number of
 * tags. Both are kept here by the document's id, as the stars are, and take
 * nothing off any other list. A tag is only its use: when the last document
 * loses it, it is gone.
 */
export interface Folder { id: string; name: string }
interface Filed { folder?: string; tags?: string[] }
interface Filing {
  folders: Folder[]
  of: Record<string, Filed>
  /** Gives its id, or that of the one that has this name already */
  addFolder: (name: string) => string
  renameFolder: (id: string, name: string) => void
  /** The documents in it stay in the list. Gives the way to take it back. */
  removeFolder: (id: string) => () => void
  putIn: (docs: string[], folder: string | null) => void
  setTag: (docs: string[], tag: string, on: boolean) => void
  /** A document came back under another id */
  copied: (from: string, to: string) => void
  /** Documents that are gone for good */
  forget: (docs: string[]) => void
}

const KEY = 'filing'
const kept = (): Pick<Filing, 'folders' | 'of'> => {
  try { const { folders, of } = JSON.parse(localStorage.getItem(KEY)!); return { folders: folders ?? [], of: of ?? {} } } catch { return { folders: [], of: {} } }
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const useFiling = create<Filing>()((set, get) => {
  const keep = (next: Partial<Pick<Filing, 'folders' | 'of'>>) => {
    set(next)
    const { folders, of } = get()
    try { localStorage.setItem(KEY, JSON.stringify({ folders, of })) } catch (e) { console.warn(e) }
  }
  const change = (docs: string[], how: (f: Filed) => Filed) => {
    const of = { ...get().of }
    for (const id of docs) {
      const { folder, tags } = how(of[id] ?? {})
      if (folder || tags?.length) of[id] = { ...(folder && { folder }), ...(tags?.length && { tags }) }
      else delete of[id]
    }
    keep({ of })
  }
  return {
    ...kept(),
    addFolder: name => {
      const there = get().folders.find(f => same(f.name, name))
      if (there) return there.id
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      keep({ folders: [...get().folders, { id, name: name.trim() }] })
      return id
    },
    renameFolder: (id, name) => keep({ folders: get().folders.map(f => f.id === id ? { ...f, name: name.trim() } : f) }),
    removeFolder: id => {
      const { folders, of } = get(), at = folders.findIndex(f => f.id === id), folder = folders[at]
      const inside = Object.keys(of).filter(d => of[d].folder === id)
      change(inside, f => ({ ...f, folder: undefined }))
      keep({ folders: folders.filter(f => f.id !== id) })
      return () => {
        const now = [...get().folders]
        now.splice(at, 0, folder)
        keep({ folders: now })
        // Unless it was put in another one since
        change(inside.filter(d => !get().of[d]?.folder), f => ({ ...f, folder: id }))
      }
    },
    putIn: (docs, folder) => change(docs, f => ({ ...f, folder: folder ?? undefined })),
    setTag: (docs, tag, on) => change(docs, f => {
      const rest = (f.tags ?? []).filter(t => !same(t, tag))
      return { ...f, tags: on ? [...rest, tag.trim()] : rest }
    }),
    copied: (from, to) => { const { of } = get(); if (of[from]) keep({ of: { ...of, [to]: of[from] } }) },
    forget: docs => change(docs, () => ({})),
  }
})

/** The tags these documents have, the most used first. */
export function tagsOf(docs: Array<{ id: string }>, of: Filing['of']): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>()
  for (const d of docs) for (const t of of[d.id]?.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'he'))
}

/** What a search looks at, besides the name. */
export function filedAs(id: string, { folders, of }: Pick<Filing, 'folders' | 'of'>): string {
  const f = of[id]
  return f ? [folders.find(x => x.id === f.folder)?.name ?? '', ...f.tags ?? []].join(' ') : ''
}
