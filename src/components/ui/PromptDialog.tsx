import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PasswordError, keepPassword, passwordOf, unlock } from '../../utils/lock'
import { useUIStore, usePick } from '../../store'
import { Sheet } from '../../ui/Sheet'
import { Seg } from '../../ui/controls'

/**
 * Text-input dialog (file names etc.) — the input counterpart of
 * ConfirmDialog, driven by useUIStore().promptText().
 */
export const PromptDialog: React.FC = () => {
  const { promptDialog, resolvePrompt } = usePick(useUIStore, 'promptDialog', 'resolvePrompt')
  const { open, title, value, suffix, password, confirmLabel, hint, note, kinds } = promptDialog
  const [text, setText] = useState(value), [kind, setKind] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // Before it is seen: set any later, it would wipe out what was typed at once
  useLayoutEffect(() => { if (open) { setText(value); setKind(kinds[0]?.value ?? '') } }, [open, value, kinds])
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select() }, 60)
    return () => clearTimeout(t)
  }, [open, value])

  const submit = () => {
    const v = text.trim()
    if (v) resolvePrompt(v + kind)
  }

  return (
    <Sheet open={open} onClose={() => resolvePrompt(null)} label={title}>
      <h2>{title}</h2>
      <div className="row" style={{ direction: 'ltr' }}>
        <input
          ref={inputRef}
          className="t grow"
          type={password ? 'password' : 'text'}
          autoComplete={password ? 'current-password' : 'off'}
          aria-label={title}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit() }}
          dir={password ? 'ltr' : 'auto'}
          style={{ textAlign: 'center' }}
        />
        {(kind || suffix) && <b style={{ color: 'var(--mute)' }}>{kind || suffix}</b>}
      </div>
      {kinds.length > 0 && <Seg label="סוג הקובץ" value={kind} options={kinds} onChange={v => setKind(v)} />}
      {hint && <div role="alert" style={{ color: 'var(--red)', fontWeight: 600, textAlign: 'center' }}>{hint}</div>}
      {note && !hint && <p className="m" style={{ textAlign: 'center' }}>{note}</p>}
      <div className="row">
        <button className="pill grow" style={{ minHeight: 52 }} onClick={() => resolvePrompt(null)}>ביטול</button>
        <button className="pill grow dark-pill" style={{ minHeight: 52 }} onClick={submit} disabled={!text.trim()}>{confirmLabel}</button>
      </div>
    </Sheet>
  )
}

/**
 * Ask for a file name before a download. Returns the full name with the
 * given extension, or null if the user cancelled. Where it can be a file of
 * several `kinds`, the name comes back with the ending that was chosen.
 */
export async function askFileName(defaultFullName: string, ext: string, kinds?: Array<{ value: string; label: string }>): Promise<string | null> {
  const base = defaultFullName.replace(new RegExp(`\\${ext}$`, 'i'), '')
  const name = await useUIStore.getState().promptText({
    title: 'שם הקובץ להורדה',
    value: base,
    suffix: ext,
    confirmLabel: 'הורד',
    kinds,
  })
  if (name === null || kinds) return name
  return name.replace(new RegExp(`\\${ext}$`, 'i'), '') + ext
}

/**
 * Ask for a document's password, in the app's own dialog.
 *
 * A protected file can be opened from anywhere — dropped on the editor, picked
 * from the home page — so the asking cannot live inside one tool's panel. What
 * it must not be is the browser's own grey box, which is what it was.
 */
export async function askPassword(wrongSoFar = false, name = ''): Promise<string | null> {
  return useUIStore.getState().promptText({
    title: name ? `הסיסמה של ${name}` : 'הקובץ מוגן בסיסמה',
    value: '',
    password: true,
    confirmLabel: 'פתח',
    hint: wrongSoFar ? 'הסיסמה שגויה — נסה שוב' : '',
  })
}

/**
 * A file without its password, asked for if there is one. Null for whoever would
 * rather not say. Among several files, `name` says which, and `known` opened another.
 */
export async function askToUnlock(bytes: Uint8Array, { name = '', known = '' } = {}): Promise<Uint8Array | null> {
  if (known && !passwordOf(bytes) && await unlock(bytes).then(() => false, e => e instanceof PasswordError)) {
    const plain = await unlock(bytes, known).catch(e => { if (e instanceof PasswordError) return null; throw e })
    if (plain) { keepPassword(bytes, known); return plain }
  }
  for (let password = passwordOf(bytes), first = true; ; first = false) {
    try {
      const plain = await unlock(bytes, password)
      if (password) keepPassword(bytes, password)
      return plain
    } catch (e) { if (!(e instanceof PasswordError)) throw e }
    const said = await askPassword(!first, name)
    if (!said) return null
    password = said
  }
}
export const openFile = async (file: File) => askToUnlock(new Uint8Array(await file.arrayBuffer()))
