import React from 'react'
import { useNavigate } from 'react-router-dom'
import { usePDFStore } from '../store'
import { useLibrary } from '../store/library'
import { toolById, type ToolId } from '../tools/catalog'
import { Art } from '../ui/Art'
import { Sheet } from '../ui/Sheet'

const FIRST: ToolId[] = ['sign', 'organize', 'merge', 'compress', 'to-word', 'protect']

/** Whoever shares a file to the app, and does not just open it, mostly has something to do with it. */
export const Arrived: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const navigate = useNavigate()
  const name = usePDFStore(s => s.fileName)
  const go = (id: ToolId) => {
    onClose()
    if (id === 'sign') useLibrary.getState().setSign(true) // on the page, which is on the screen already
    else navigate(`/tools/${id}`)
  }
  return (
    <Sheet open={open} onClose={onClose} label="מה עושים עם הקובץ?">
      <h2>מה עושים עם הקובץ?</h2>
      <p className="m el" style={{ textAlign: 'center' }}>{name}</p>
      <div className="arrived">
        {FIRST.map(id => <button key={id} type="button" onClick={() => go(id)}><Art name={id} size={72} /><b>{toolById(id)!.label}</b></button>)}
      </div>
      <div className="row">
        <button type="button" className="pill grow" style={{ minHeight: 52 }} onClick={() => { onClose(); navigate('/tools') }}>כל הכלים</button>
        <button type="button" className="pill grow dark-pill" style={{ minHeight: 52 }} onClick={onClose}>קריאה</button>
      </div>
    </Sheet>
  )
}
