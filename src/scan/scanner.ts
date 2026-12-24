import kernel from './kernel.wasm?url'
import pageNet from './page.net?url'
import lightNet from './light.net?url'
import type { Look } from './clean'
import type { Quad } from './fit'
import type { Found } from './find'
import type { Ask, Made, Tell } from './scan.worker'

type Question = Ask extends infer A ? A extends { id: number } ? Omit<A, 'id'> : never : never
type Place = { size: [number, number]; found: Found }

/** The interface's side of one scan.worker.ts. */
function hire() {
  let worker: Worker | null = null, next = 1, leaving = false, timer = 0
  const waiting = new Map<number, { done: (m: any) => void; fail: (e: Error) => void }>()
  const end = () => { worker?.terminate(); worker = null }
  /** A moment after the last answer, as one question often follows another */
  const rest = () => { clearTimeout(timer); timer = window.setTimeout(() => { if (leaving && !waiting.size) end() }, 1500) }
  const start = (): Worker => {
    if (worker) return worker
    worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Tell>) => {
      const w = waiting.get(data.id)
      waiting.delete(data.id)
      if ('error' in data) w?.fail(new Error(data.error)); else w?.done(data)
      if (leaving) rest()
    }
    // Out of memory, or it could not be loaded. The next question starts it anew.
    worker.onerror = e => {
      end()
      const all = [...waiting.values()]
      waiting.clear()
      for (const w of all) w.fail(new Error(e.message))
    }
    const at = (url: string) => new URL(url, location.href).href
    worker.postMessage({ type: 'begin', kernel: at(kernel), page: at(pageNet), light: at(lightNet) } satisfies Ask)
    return worker
  }
  return {
    begin: () => { leaving = false; start() },
    /** Finishes what it was asked, so that no photograph is lost, and gives back the memory it took. */
    leave: () => { leaving = true; rest() },
    ask: <T>(m: Question, transfer: Transferable[] = []) => new Promise<T>((done, fail) => { const id = next++; waiting.set(id, { done, fail }); start().postMessage({ ...m, id }, transfer) }),
  }
}
/** One looks through the camera, so that it never waits for the pages that the other makes. */
const eyes = hire(), hands = hire()

/** Has it ready before the first photograph. */
export const warmUp = () => hands.begin()
export const coolDown = () => hands.leave()
export const openEyes = () => eyes.begin()
export const closeEyes = () => eyes.leave()
export const lookFor = (picture: ImageBitmap, shape: number) => eyes.ask<Place>({ type: 'look', picture, shape }, [picture])
export const findPage = (photo: Blob) => hands.ask<Place>({ type: 'find', photo })
/** `of` tells one photograph from another: the same page in another look is made from what is still at hand. */
export const makePage = async (of: number, photo: Blob, quad: Quad, turn: number, look: Look) => (await hands.ask<{ made: Made }>({ type: 'make', of, photo, quad, turn, look })).made
