import React, { useEffect, useState } from 'react'
import { usePDFStore, useUIStore, usePick } from '../../store'
import { useLibrary } from '../../store/library'
import { placeSignature } from '../../utils/placeSignature'
import { useEdit } from '../../edit/state'
import { Icon } from '../../ui/Icon'
import { Sheet } from '../../ui/Sheet'
import { SignatureModal } from '../tools/SignatureModal'

/** Choosing the signature tool offers the saved ones first, or draws a new one. */
export const SignSheet: React.FC = () => {
  const { activeTool, setTool, savedSignatures } = usePick(useUIStore, 'activeTool', 'setTool', 'savedSignatures')
  const { pdfDoc, isLoading } = usePick(usePDFStore, 'pdfDoc', 'isLoading')
  const { sign, setSign } = useLibrary()
  const [drawing, setDrawing] = useState(false)
  const placing = useEdit(s => !!s.placing)
  const on = activeTool === 'signature' && !!pdfDoc && !placing

  // Came here through the signing tool
  useEffect(() => { if (sign && pdfDoc && !isLoading) { setSign(false); setTool('signature') } }, [sign, pdfDoc, isLoading, setSign, setTool])
  useEffect(() => { if (!on) setDrawing(false) }, [on])
  // Another tool was taken instead
  useEffect(() => { if (activeTool !== 'signature') useEdit.setState({ placing: null }) }, [activeTool])

  const drawNew = drawing || !savedSignatures.length
  const close = () => { setDrawing(false); setTool('select') }
  return (
    <>
      <Sheet open={on && !drawNew} onClose={close} label="החתימות שלך">
        <h2>החתימות שלך</h2>
        <div className="stack">
          {savedSignatures.map(s => (
            <button key={s.id} type="button" className="sig" aria-label={`הוספת החתימה ${s.name}`} onClick={() => placeSignature(s.imageData)}><img src={s.imageData} alt="" /></button>
          ))}
        </div>
        <button type="button" className="pill" style={{ minHeight: 50 }} onClick={() => setDrawing(true)}><Icon name="plus" />חתימה חדשה</button>
      </Sheet>
      {on && drawNew && <SignatureModal onClose={close} />}
    </>
  )
}
