import React, { useRef } from 'react'
import { useUIStore } from '../store'
import { addPhoto } from './pages'

/** Photographs that are already there. */
export async function addPhotos(files: File[]) {
  const failed: string[] = []
  for (const f of files) if (await addPhoto(f) === null) failed.push(f.name)
  if (failed.length) useUIStore.getState().addToast(failed.length === 1 ? `לא ניתן לקרוא את התמונה ${failed[0]}` : `${failed.length} תמונות לא ניתנות לקריאה`, 'error')
}

export const PickPhotos: React.FC<{ className: string; label?: string; onDone?: () => void; children: React.ReactNode }> = ({ className, label, onDone, children }) => {
  const input = useRef<HTMLInputElement>(null)
  return <>
    <button type="button" className={className} aria-label={label} title={label} onClick={() => input.current?.click()}>{children}</button>
    <input ref={input} type="file" accept="image/*" multiple hidden onChange={e => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) { addPhotos(files); onDone?.() } }} />
  </>
}
