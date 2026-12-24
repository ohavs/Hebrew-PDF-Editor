/** The interface's side of a worker that answers questions, each under its number. It begins with the first question, or before it with `begin`. */
export function hire<Question extends object>(make: () => Worker, first: () => unknown) {
  let worker: Worker | null = null, next = 1, leaving = false, timer = 0
  const waiting = new Map<number, { done: (m: any) => void; fail: (e: Error) => void }>()
  const end = () => { worker?.terminate(); worker = null }
  /** A moment after the last answer, as one question often follows another */
  const rest = () => { clearTimeout(timer); timer = window.setTimeout(() => { if (leaving && !waiting.size) end() }, 1500) }
  const start = (): Worker => {
    if (worker) return worker
    worker = make()
    worker.onmessage = ({ data }: MessageEvent<{ id: number; error?: string }>) => {
      const w = waiting.get(data.id)
      waiting.delete(data.id)
      if (data.error !== undefined) w?.fail(new Error(data.error)); else w?.done(data)
      if (leaving) rest()
    }
    // Out of memory, or it could not be loaded. The next question starts it anew.
    worker.onerror = e => {
      end()
      const all = [...waiting.values()]
      waiting.clear()
      for (const w of all) w.fail(new Error(e.message))
    }
    worker.postMessage(first())
    return worker
  }
  return {
    begin: () => { leaving = false; start() },
    /** Finishes what it was asked, so that nothing is lost, and gives back the memory it took. */
    leave: () => { leaving = true; rest() },
    ask: <T>(m: Question, transfer: Transferable[] = []) => new Promise<T>((done, fail) => { const id = next++; waiting.set(id, { done, fail }); start().postMessage({ ...m, id }, transfer) }),
  }
}
/** An address that a worker can fetch: it does not know where the page is */
export const whole = (url: string) => new URL(url, location.href).href
