import React, { useEffect } from 'react'
import { useUIStore, usePick } from '../../store'
import { Sheet } from '../../ui/Sheet'

export const ConfirmDialog: React.FC = () => {
  const { confirmDialog, resolveConfirm } = usePick(useUIStore, 'confirmDialog', 'resolveConfirm')
  const { open, title, message, confirmLabel, cancelLabel, danger, other } = confirmDialog

  return (
    <Sheet open={open} onClose={() => resolveConfirm(false)} label={title} role="alertdialog">
      <ConfirmKeys onEnter={() => resolveConfirm(true)} />
      <h2>{title}</h2>
      {message && <p style={{ whiteSpace: 'pre-line', color: 'var(--mute)' }}>{message}</p>}
      {/* Two answers sit side by side; three are a list, the safest first */}
      <div className={other ? 'choices' : 'row'}>
        <button className="pill grow" style={{ minHeight: 52 }} onClick={() => resolveConfirm(false)}>{cancelLabel}</button>
        <button
          autoFocus className="pill grow dark-pill" onClick={() => resolveConfirm(true)}
          style={{ minHeight: 52, ...(danger ? { background: 'var(--red)', borderColor: 'transparent' } : {}) }}
        >
          {confirmLabel}
        </button>
        {other && <button className="pill" style={{ minHeight: 52, order: 1 }} onClick={() => resolveConfirm('other')}>{other}</button>}
      </div>
    </Sheet>
  )
}

const ConfirmKeys: React.FC<{ onEnter: () => void }> = ({ onEnter }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || (document.activeElement?.tagName === 'BUTTON')) return
      onEnter()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onEnter])
  return null
}
