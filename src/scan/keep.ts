import { open, run } from '../utils/sessions'
import type { Shot } from './pages'

/**
 * The photographs of a scan that is not finished, so that a phone which closes the
 * app in the middle does not throw them away. Only what cannot be made again: the
 * photograph and what was asked of it.
 */
type Kept = Pick<Shot, 'id' | 'photo' | 'size' | 'quad' | 'found' | 'turn' | 'look'> & { at: number }
const STORE = 'shots', db = open('hebrew-pdf-editor-scan', 1, STORE)

const recordOf = ({ id, photo, size, quad, found, turn, look }: Shot, at: number): Kept => ({ id, photo, size, quad, found, turn, look, at })
const differs = (a: Shot, b: Shot) => a.quad !== b.quad || a.turn !== b.turn || a.look !== b.look

/** Writes what is different between the two lists. */
export async function keep(now: Shot[], before: Shot[]) {
  const was = new Map(before.map((s, i) => [s.id, { s, i }])), here = new Set(now.map(s => s.id))
  try {
    for (const [i, s] of now.entries()) { const o = was.get(s.id); if (!o || o.i !== i || differs(o.s, s)) await run(db, STORE, 'readwrite', t => t.put(recordOf(s, i))) }
    for (const s of before) if (!here.has(s.id)) await run(db, STORE, 'readwrite', t => t.delete(s.id))
  } catch (e) { console.warn('scan: not kept', e) }
}
export async function kept(): Promise<Kept[]> {
  try { return (await run<Kept[]>(db, STORE, 'readonly', t => t.getAll())).sort((a, b) => a.at - b.at) } catch (e) { console.warn(e); return [] }
}
