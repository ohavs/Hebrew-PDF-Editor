import React from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { useUIStore, usePick } from '../../store'
import { useLibrary } from '../../store/library'
import { useIsMobile } from '../../hooks/useIsMobile'
import { touch } from '../../ui/motion'
import { Icon } from '../../ui/Icon'

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = usePick(useUIStore, 'toasts', 'removeToast')
  // The result sheet already says that it worked
  const quiet = useLibrary(s => !!s.result)
  const from = useIsMobile() ? -30 : 30
  return (
    <div className="toast-container no-print" role="status">
      <AnimatePresence>
        {toasts.filter(t => !(quiet && t.type === 'success')).map(t => (
          <m.div
            key={t.id} layout className="toast" onClick={() => removeToast(t.id)}
            initial={{ opacity: 0, y: from, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: from / 2, transition: { duration: 0.17 } }} transition={touch}
          >
            {t.type !== 'info' && <Icon name={t.type === 'success' ? 'check' : 'warn'} size={20} />}
            <span>{t.message}</span>
            {t.undo && <>
              <button onClick={t.undo}>{t.undoLabel ?? 'ביטול'}</button>
              <i className="left-to-undo" aria-hidden="true" onAnimationEnd={() => removeToast(t.id)} />
            </>}
          </m.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
