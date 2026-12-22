import { convertFileSrc, invoke, Channel } from '@tauri-apps/api/core'
import { create } from 'zustand'
import { isAndroid, isNative } from './host'

/** Every PDF on the phone or the computer, wherever it is. The list is the native side's: `device.rs`. */
export interface DeviceFile {
  id: string
  name: string
  /** From the person's own folder down, with "/" between */
  folder: string
  size: number
  modified: number
  /** Only in the cloud: reading it would download it */
  away: boolean
}

interface Device {
  files: DeviceFile[]
  state: 'new' | 'looking' | 'ready' | 'failed'
  /** Whether the person lets the app see the files. Null until that is known. */
  allowed: boolean | null
}
export const useDevice = create<Device>()(() => ({ files: [], state: 'new', allowed: null }))

let running: Promise<void> | null = null, last = 0

/**
 * Looks for the files. What was found before stays on the screen meanwhile, and
 * is exchanged for the new list at once. `now`: even if it was done not long ago.
 */
export function look(now = false): Promise<void> {
  if (!isNative || running || (!now && Date.now() - last < 600_000)) return running ?? Promise.resolve()
  return running = search().finally(() => { running = null; last = Date.now() })
}

async function search() {
  const first = useDevice.getState().state !== 'ready'
  if (first) useDevice.setState({ state: 'looking' })
  let files: DeviceFile[] = []
  const show = () => {
    files = [...files].sort((a, b) => b.modified - a.modified || a.name.localeCompare(b.name))
    const { files: old } = useDevice.getState()
    const same = old.length === files.length && old.every((f, i) => f.id === files[i].id && f.modified === files[i].modified && f.size === files[i].size)
    if (!same) useDevice.setState({ files })
  }
  try {
    const found = new Channel<DeviceFile[]>()
    // One place after another; the first time there is nothing better to show than what there is so far
    found.onmessage = more => { files = [...files, ...more]; if (first) show() }
    const allowed = await invoke<boolean>('list_device_files', { found })
    show()
    useDevice.setState({ state: 'ready', allowed })
  } catch (e) {
    console.error(e)
    useDevice.setState({ state: 'failed' })
  }
}

/** Android asks on a screen of its own; whoever shows the list looks again when the app is back. */
export const askToSeeFiles = () => invoke<void>('allow_device_files')

const address = (f: DeviceFile) => convertFileSrc(f.id, 'opened')
async function read(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`device file: ${res.status}`)
  return res.arrayBuffer()
}
export const wholeFile = (f: DeviceFile) => read(address(f))
export const partOf = (f: DeviceFile, from: number, to: number) => read(`${address(f)}/${from}/${to}`)

const NAMES: Record<string, string> = {
  download: 'הורדות', downloads: 'הורדות', documents: 'מסמכים', desktop: 'שולחן העבודה', sd: 'כרטיס זיכרון',
  pictures: 'תמונות', bluetooth: 'Bluetooth',
}
const named = (part: string) => NAMES[part.toLowerCase()] ?? part

/** Where a file is, in one or two words: what the list can be narrowed to. */
export function placeOf({ folder }: DeviceFile): string {
  // Both keep their files deep in folders of the system
  const app = /whatsapp( business)?|telegram/i.exec(folder)?.[0]
  if (app) return /telegram/i.test(app) ? 'Telegram' : /business/i.test(app) ? 'WhatsApp Business' : 'WhatsApp'
  const [top, next] = folder.split('/')
  // The computer's own folders, when OneDrive keeps them
  if (/^onedrive/i.test(top) && next) return named(next)
  return named(top) || (isAndroid ? 'התיקייה הראשית' : 'תיקיית המשתמש')
}

/** The same with the folder the file is in, when that says more. */
export function whereIs(f: DeviceFile): string {
  const place = placeOf(f), inner = named(f.folder.split('/').at(-1)!)
  return !inner || inner === place || /^(WhatsApp|Telegram)/.test(place) || /^onedrive$/i.test(inner) ? place : `${place} › ${inner}`
}
