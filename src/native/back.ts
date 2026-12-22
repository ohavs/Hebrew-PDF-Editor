import { catchBack, isAndroid } from './host'

/** Who answers Android's back button; the last one asked is the one on top. */
const answers: Array<() => void> = []
if (isAndroid) window.addEventListener('systemback', () => answers.at(-1)?.())

let told = false, telling = false
/**
 * One message at a time, and only of what is true by then. A sheet that is drawn
 * again lets go and takes hold at once, and two messages on their way together
 * may change places: the button then left the app with a sheet open.
 */
async function tell() {
  if (telling) return
  telling = true
  try {
    await null
    while (told !== answers.length > 0) {
      const on = answers.length > 0
      await catchBack(on)
      told = on
    }
  } catch (e) { console.error(e) } finally { telling = false }
}

/** Take the back button until the returned function is called. Does nothing elsewhere. */
export function onSystemBack(answer: () => void): (() => void) | undefined {
  if (!isAndroid) return
  answers.push(answer)
  tell()
  return () => {
    answers.splice(answers.lastIndexOf(answer), 1)
    tell()
  }
}
