import { usePDFStore } from '../store'
import { takeOpenedFile } from './host'
import { watchDrops } from './original'

let waiting: Awaited<ReturnType<typeof takeOpenedFile>> = null

/**
 * Asked before anything is drawn: an app that was started by opening a file
 * starts in that file, and not on the home screen on the way to it.
 */
export async function start() {
  watchDrops()
  waiting = await takeOpenedFile()
  if (!waiting) return
  // Several together are for a tool, not for reading
  if (waiting.shared > 1) { history.replaceState(null, '', '#/tools/batch'); return }
  history.replaceState(null, '', '#/editor')
  usePDFStore.getState().setIsLoading(true, 0)
}

/** The file the app was started with. Once only. */
export function startedWith() { const file = waiting; waiting = null; return file }
