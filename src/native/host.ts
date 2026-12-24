/**
 * What the installed app can do that a web page cannot: put files in the
 * Downloads folder, open the system's share and print screens, update itself.
 *
 * The same source builds the website and the app. `isNative` is fixed at build
 * time, so none of this reaches the website's bundle.
 */
import { invoke, convertFileSrc, Channel } from '@tauri-apps/api/core'
import type { Original } from './original'

export const isNative = import.meta.env.MODE === 'native'
export const isAndroid = isNative && /Android/.test(navigator.userAgent)

// A multiple of 3, so the chunks' base64 has no padding in the middle
const CHUNK = 3 * 256 * 1024

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(s)
}

/**
 * Hand a file over to the native side, which keeps it until it is told what to
 * do with it. In pieces and as text: Android's WebView cannot pass a request
 * body, and one huge string would double the memory a large file takes.
 */
async function stage(blob: Blob, name: string): Promise<string> {
  const id = await invoke<string>('stage_file', { name })
  for (let at = 0; at < blob.size; at += CHUNK) {
    const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer())
    await invoke('stage_chunk', { id, data: toBase64(bytes) })
  }
  return id
}

/** Returns the name it was saved under, which differs if that one was taken. */
export async function saveToDownloads(blob: Blob, name: string): Promise<string> {
  return invoke<string>('save_to_downloads', { id: await stage(blob, name) })
}

export async function shareFile(blob: Blob, name: string): Promise<void> {
  await invoke('share_file', { id: await stage(blob, name) })
}

/** Android: opens the system's printing screen, set up as asked. */
export async function printFile(blob: Blob, name: string, setup: { color: boolean; duplex: boolean; landscape: boolean }): Promise<void> {
  await invoke('print_file', { id: await stage(blob, name), ...setup })
}

/** Out of the app: the browser, the mail, the telephone. */
export const openLink = (url: string) => invoke<void>('plugin:opener|open_url', { url })

export interface Printer { name: string; isDefault: boolean }
/** Windows only. */
export const listPrinters = () => invoke<Printer[]>('list_printers')

/** Windows: a picture for each side of paper, straight to the printer. */
export async function printImages(pictures: Blob[], job: { printer: string; title: string; copies: number; color: boolean; duplex: boolean }): Promise<void> {
  const ids: string[] = []
  for (const [i, p] of pictures.entries()) ids.push(await stage(p, `${i}.jpg`))
  await invoke('print_images', { ids, job })
}

/** `shared` is how many files another app shared together; 0 for a file that was opened and not shared. */
export interface OpenedFile { name: string; shared: number; data: Promise<ArrayBuffer>; original: Original | null }
/** The document the app was asked to open from outside, if any. Once only. */
export async function takeOpenedFile(): Promise<OpenedFile | null> {
  const opened = await invoke<{ id: string; name: string; shared: number; folder?: string | null } | null>('take_opened_file')
  if (!opened) return null
  const { id, name, shared, folder } = opened, get = () => fetch(convertFileSrc(id, 'opened'))
  const data = get().then(res => {
    if (!res.ok) throw new Error(`opened file: ${res.status}`)
    return res.arrayBuffer()
  })
  data.catch(() => {}) // whoever waits for it hears of it
  const original = typeof folder !== 'string' ? null : {
    name, folder, may: async () => true,
    read: async () => { const res = await get(); return res.ok ? res.arrayBuffer() : null },
    write: async (blob: Blob) => invoke<void>('save_over', { id: await stage(blob, name), opened: id }),
  }
  return { name, shared, data, original }
}

/** Colour the system bars to match the app. */
export async function setSystemBars(color: string, dark: boolean): Promise<void> {
  if (isAndroid) await invoke('set_system_bars', { color, dark })
}

/** The system's own light tick under the finger. Android only. */
export const haptic = () => invoke<void>('haptic')

/** While on, Android's back button is the page's own `systemback` event. */
export const catchBack = (on: boolean) => invoke<void>('catch_back', { on })

/** Windows: the window is hidden until this is said, and without it the app takes the web view for stuck and starts again. */
export const interfaceReady = async () => { if (!isAndroid) await invoke<void>('interface_ready') }

/** Windows: the window's X was heard. Without this the app itself asks whether to close. */
export const closingHeard = () => invoke<void>('closing_heard')

export const isDefaultApp = () => invoke<boolean>('is_default_app')
/** Opens the system's screen for it; no app may simply take the role. */
export const chooseDefaultApp = () => invoke<void>('choose_default_app')

export interface UpdateInfo { version: string; notes: string }

export const checkForUpdate = () => invoke<UpdateInfo | null>('check_update')

/** Resolves once the system's installer has taken over. On Windows the app closes. */
export async function installUpdate(onProgress: (fraction: number) => void): Promise<void> {
  const progress = new Channel<number>()
  progress.onmessage = onProgress
  await invoke('install_update', { progress })
}
