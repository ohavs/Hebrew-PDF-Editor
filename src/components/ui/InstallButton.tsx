import React, { useState } from 'react'
import { usePWAInstall } from '../../hooks/usePWAInstall'
import { isNative } from '../../native/host'
import { UpdateButton } from '../../native/UpdateButton'
import { Icon } from '../../ui/Icon'
import { Sheet } from '../../ui/Sheet'

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isInStandalone = () =>
  (window.navigator as any).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches

interface Props { quiet?: boolean; className?: string; wide?: boolean }

/**
 * Installs the website as an app, or explains how where the browser cannot.
 * The native app shows its update button in the same place.
 */
export const InstallButton: React.FC<Props> = props => isNative ? <UpdateButton {...props} /> : <InstallPrompt {...props} />

const InstallPrompt: React.FC<Props> = ({ className = 'pill', wide }) => {
  const { canInstall, install } = usePWAInstall()
  const [help, setHelp] = useState(false)
  if (isInStandalone()) return null
  return (
    <>
      <button type="button" className={className} style={wide ? { width: '100%', minHeight: 50 } : undefined} onClick={() => canInstall ? install() : setHelp(true)}>
        <Icon name="down" />התקן אפליקציה
      </button>
      <Sheet open={help} onClose={() => setHelp(false)} label="הוסף למסך הבית">
        <h2>הוסף למסך הבית</h2>
        <p style={{ color: 'var(--mute)' }}>
          {isIOS
            ? <>ב-Safari לוחצים על כפתור השיתוף <Icon name="share" size={17} /> ואז על <b>״הוסף למסך הבית״</b>.</>
            : <>בתפריט הדפדפן (⋮) בוחרים <b>״התקן אפליקציה״</b> או ״הוסף למסך הבית״.</>}
        </p>
        <button type="button" className="pill dark-pill" style={{ minHeight: 50 }} onClick={() => setHelp(false)}>הבנתי</button>
      </Sheet>
    </>
  )
}
