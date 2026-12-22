/**
 * What the installed app can do that a web page cannot: put files in the
 * Downloads folder, open the system's share and print screens, update itself.
 *
 * The same source builds the website and the app. `isNative` is fixed at build
 * time, so none of this reaches the website's bundle.
 */
import { invoke, convertFileSrc, Channel } from '@tauri-apps/api/core'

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

/** Android only; on Windows the web view prints by itself. */
export async function printFile(blob: Blob, name: string): Promise<void> {
  await invoke('print_file', { id: await stage(blob, name) })
}

/** The document the app was asked to open from outside, if any. Once only. */
export async function takeOpenedFile(): Promise<{ name: string; data: ArrayBuffer } | null> {
  const opened = await invoke<{ id: string; name: string } | null>('take_opened_file')
  if (!opened) return null
  const res = await fetch(convertFileSrc(opened.id, 'opened'))
  if (!res.ok) throw new Error(`opened file: ${res.status}`)
  return { name: opened.name, data: await res.arrayBuffer() }
}

/** Colour the system bars to match the app. */
export async function setSystemBars(color: string, dark: boolean): Promise<void> {
  if (isAndroid) await invoke('set_system_bars', { color, dark })
}

export interface UpdateInfo { version: string; notes: string }

export const checkForUpdate = () => invoke<UpdateInfo | null>('check_update')

/** Resolves once the system's installer has taken over. On Windows the app closes. */
export async function installUpdate(onProgress: (fraction: number) => void): Promise<void> {
  const progress = new Channel<number>()
  progress.onmessage = onProgress
  await invoke('install_update', { progress })
}
