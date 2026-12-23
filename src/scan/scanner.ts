import kernel from './kernel.wasm?url'
import pageNet from './page.net?url'
import lightNet from './light.net?url'
import type { Look } from './clean'
import type { Quad } from './fit'
import type { Found } from './find'
import type { Ask, Made, Tell } from './scan.worker'

/** The interface's side of scan.worker.ts. */
let worker: Worker | null = null, next = 1
const waiting = new Map<number, { done: (m: any) => void; fail: (e: Error) => void }>()
function start(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Tell>) => {
    const w = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) w?.fail(new Error(data.error)); else w?.done(data)
  }
  worker.onerror = e => {
    // Out of memory, or it could not be loaded. The next question starts it anew.
    worker?.terminate()
    worker = null
    for (const w of waiting.values()) w.fail(new Error(e.message))
    waiting.clear()
  }
  const at = (url: string) => new URL(url, location.href).href
  worker.postMessage({ type: 'begin', kernel: at(kernel), page: at(pageNet), light: at(lightNet) } satisfies Ask)
  return worker
}
type Question = Ask extends infer A ? A extends { id: number } ? Omit<A, 'id'> : never : never
const ask = <T>(m: Question, transfer: Transferable[] = []) => new Promise<T>((done, fail) => { const id = next++; waiting.set(id, { done, fail }); start().postMessage({ ...m, id }, transfer) })

/** Has it ready before the first photograph. */
export const warmUp = () => { start() }
/** Gives back the memory it took. */
export function coolDown() { worker?.terminate(); worker = null; waiting.clear() }
export const lookFor = (picture: ImageBitmap) => ask<{ found: Found; size: [number, number] }>({ type: 'look', picture }, [picture])
export const findPage = (photo: Blob) => ask<{ found: Found; size: [number, number] }>({ type: 'find', photo })
export const makePage = async (photo: Blob, quad: Quad, turn: number, look: Look) => (await ask<{ made: Made }>({ type: 'make', photo, quad, turn, look })).made
