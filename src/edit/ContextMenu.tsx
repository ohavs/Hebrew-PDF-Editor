import React from 'react'
import { useAnnotationsStore, useUIStore } from '../store'
import { useInsertImage } from '../hooks/useInsertImage'
import { Icon, type IconName } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { isLoose } from './geometry'
import { linkSelected } from './link'
import { ACTIONS, holdsObjects, put, type Action } from './actions'
import { copySelected, markSelected, useSelected } from '../read/selection'
import { useEdit } from './state'

/** The right button on a page, or a finger resting on it. */
export const ContextMenu: React.FC = () => {
  const menu = useEdit(s => s.menu)
  const { insertImageFiles, insertText } = useInsertImage()
  const marked = useSelected(s => s.from !== null)
  if (!menu) return null
  const { ids, page, at } = menu
  const close = () => useEdit.setState({ menu: null })
  const row = (label: string, icon: IconName, run: () => void, keys?: string) =>
    <button key={label} type="button" role="menuitem" onClick={() => { close(); run() }}><Icon name={icon} size={19} /><span>{label}</span>{keys && <kbd>{keys}</kbd>}</button>
  const act = (id: Action) => row(ACTIONS[id].label, ACTIONS[id].icon, () => ACTIONS[id].run(ids), ACTIONS[id].keys)

  const paste = async () => {
    if (holdsObjects()) return put(page, at)
    try {
      for (const item of await navigator.clipboard.read()) {
        const image = item.types.find(t => t.startsWith('image/'))
        if (image) { await insertImageFiles([new File([await item.getType(image)], 'image', { type: image })], { pageIndex: page, at }); return }
        if (item.types.includes('text/plain')) { insertText(await (await item.getType('text/plain')).text(), { pageIndex: page, at }); return }
      }
    } catch { /* not allowed to look */ }
    useUIStore.getState().addToast('אין כאן מה להדביק. אפשר גם עם Ctrl+V', 'info')
  }
  const all = () => useAnnotationsStore.getState().select(useAnnotationsStore.getState().annotations.filter(a => a.pageIndex === page && isLoose(a)).map(a => a.id))

  return (
    <Popover anchor={menu} onClose={close} label="תפריט" className="ctxmenu">
      <div role="menu">
        {ids.length ? <>
          {act('cut')}{act('copy')}{act('duplicate')}<hr />
          {act('front')}{act('forward')}{act('backward')}{act('back')}<hr />{act('remove')}
        </> : <>
          {marked && <>
            {row('העתקת הטקסט', 'copy', copySelected, 'Ctrl+C')}{row('הדגשת הטקסט', 'mark', () => markSelected('highlight'))}{row('קישור על הטקסט', 'link', linkSelected)}
            {row('קו מתחת לטקסט', 'under', () => markSelected('underline'))}{row('קו חוצה על הטקסט', 'strike', () => markSelected('strikethrough'))}<hr />
          </>}
          {row('הדבקה כאן', 'paste', paste, 'Ctrl+V')}
          {row('בחירת כל מה שהוספתי לדף', 'cursor', all, 'Ctrl+A')}
        </>}
      </div>
    </Popover>
  )
}

/** The angle, by the pointer while it turns something. */
export const Badge: React.FC = () => {
  const badge = useEdit(s => s.badge)
  return badge && <div className="badge" style={{ left: badge.x, top: badge.y }}>{badge.text}</div>
}
