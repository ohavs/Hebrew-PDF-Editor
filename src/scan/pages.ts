import { create } from 'zustand'
import type { Look } from './clean'
import { inOrder, type Quad } from './fit'
import type { Made } from './scan.worker'
import { keep, kept } from './keep'
import { findPage, makePage } from './scanner'
import { trusted } from './watch'
import { moveItem } from '../hooks/useGridReorder'

/** One page of the scan: the photograph, where the page is on it, and what was made of it. */
export interface Shot {
  id: number
  photo: Blob
  /** The photograph as an address, for the screen that moves the corners */
  url: string
  size: [number, number]
  quad: Quad
  /** False when no page was found, and the whole photograph was taken */
  found: boolean
  turn: number
  look: Look
  made: Made | null
  /** False while it is being made again, after something about it was changed */
  ready: boolean
  /** What was made, as an address */
  view: string
  failed: boolean
}
const WHOLE: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
const LOOK = 'scan-look'
const looks: Look[] = ['color', 'gray', 'ink', 'photo']
const usual = (): Look => { const l = localStorage.getItem(LOOK) as Look; return looks.includes(l) ? l : 'color' }

interface Pages { shots: Shot[]; look: Look }
export const usePages = create<Pages>()(() => ({ shots: [], look: usual() }))
/** Whether these pages were written to a file. Then the next scan begins with none. */
export const useWritten = create<{ done: boolean }>()(() => ({ done: false }))
// One after another, so an older state never lands on a newer one
let keeping: Promise<unknown> = Promise.resolve()
usePages.subscribe((s, before) => { if (s.shots !== before.shots) keeping = keeping.then(() => keep(s.shots, before.shots)) })

const put = (id: number, change: Partial<Shot>) => usePages.setState(s => ({ shots: s.shots.map(x => x.id === id ? { ...x, ...change } : x) }))
const get = (id: number) => usePages.getState().shots.find(s => s.id === id)

let next = 1
/** Makes the page anew. What was asked for last is what counts. */
async function remake(id: number) {
  const s = get(id)
  if (!s) return
  const { quad, turn, look } = s, still = () => { const n = get(id); return n?.quad === quad && n.turn === turn && n.look === look }
  put(id, { failed: false, ready: false })
  try {
    const made = await makePage(id, s.photo, quad, turn, look)
    if (!still()) return
    const old = get(id)!.view
    put(id, { made, ready: true, view: URL.createObjectURL(made.picture) })
    // Not before the new one is on the screen
    if (old) setTimeout(() => URL.revokeObjectURL(old), 1500)
  } catch (e) { console.error(e); if (still()) put(id, { failed: true }) }
}

/** A photograph comes in. `seen` is where the camera saw the page a moment before, if it did. */
export async function addPhoto(photo: Blob, seen: Quad | null = null): Promise<number | null> {
  const id = next++, { look } = usePages.getState()
  let found: Awaited<ReturnType<typeof findPage>>
  try { found = await findPage(photo) } catch (e) { console.error(e); return null }
  // When it is not to be trusted, all of the photograph
  const quad = trusted(found.found) ? found.found.quad : seen
  usePages.setState(s => ({ shots: [...s.shots, { id, photo, url: URL.createObjectURL(photo), size: found.size, quad: quad ?? WHOLE, found: !!quad, turn: 0, look, made: null, ready: false, view: '', failed: false }] }))
  remake(id)
  return id
}
/** Pages that were photographed before the app was closed */
let back: Promise<void> | null = null
export const bringBack = () => back ??= (async () => {
  const old = await kept()
  if (!old.length) return
  next = Math.max(next, ...old.map(s => s.id + 1))
  usePages.setState(s => ({ shots: [...old.map(({ at: _, ...k }) => ({ ...k, url: URL.createObjectURL(k.photo), made: null, ready: false, view: '', failed: false })), ...s.shots] }))
  for (const s of old) remake(s.id)
})()
export const moveShot = (from: number, to: number) => usePages.setState(s => ({ shots: moveItem(s.shots, from, to) }))
export function removeShot(id: number): (() => void) | null {
  const { shots } = usePages.getState(), at = shots.findIndex(s => s.id === id), gone = shots[at]
  if (!gone) return null
  usePages.setState({ shots: shots.filter(s => s.id !== id) })
  return () => usePages.setState(s => ({ shots: [...s.shots.slice(0, at), gone, ...s.shots.slice(at)] }))
}
export function turnShot(id: number) { const s = get(id); if (s) { put(id, { turn: (s.turn + 1) % 4 }); remake(id) } }
export function setCorners(id: number, quad: Quad) { put(id, { quad: inOrder(quad), found: true }); remake(id) }
/** For this page, or for all of them, and for those still to come. */
export function setLook(look: Look, id: number | null) {
  localStorage.setItem(LOOK, look)
  usePages.setState({ look })
  for (const s of usePages.getState().shots) if ((id === null || s.id === id) && s.look !== look) { put(s.id, { look }); remake(s.id) }
}
/** No pages. What is given back brings them again, unless they are gone `forGood`. */
export function startOver(forGood = false) {
  const { shots } = usePages.getState()
  if (forGood) for (const s of shots) { URL.revokeObjectURL(s.url); if (s.view) URL.revokeObjectURL(s.view) }
  useWritten.setState({ done: false })
  usePages.setState({ shots: [] })
  return () => usePages.setState(s => ({ shots: [...shots, ...s.shots] }))
}
/** All made, or as soon as they are. */
export const allMade = () => new Promise<Shot[]>((done, fail) => {
  const check = ({ shots }: Pages) => { if (shots.some(s => s.failed)) { stop(); fail(new Error('scan: a page could not be made')) } else if (shots.every(s => s.ready)) { stop(); done(shots) } }
  let stop = () => {}
  stop = usePages.subscribe(check)
  check(usePages.getState())
})
