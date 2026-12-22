import { catchBack, isAndroid } from './host'

/** Who answers Android's back button; the last one asked is the one on top. */
const answers: Array<() => void> = []
if (isAndroid) window.addEventListener('systemback', () => answers.at(-1)?.())

/** Take the back button until the returned function is called. Does nothing elsewhere. */
export function onSystemBack(answer: () => void): (() => void) | undefined {
  if (!isAndroid) return
  answers.push(answer)
  if (answers.length === 1) catchBack(true).catch(console.error)
  return () => {
    answers.splice(answers.lastIndexOf(answer), 1)
    if (!answers.length) catchBack(false).catch(console.error)
  }
}
