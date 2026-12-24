import React from 'react'
import { readDocument, stopReading, useReading } from './document'

/** Offers to read the pages that are only pictures, and tells how far it has come. It goes on when this is closed. */
export const ReadPages: React.FC<{ label?: string }> = ({ label = 'זיהוי הטקסט בדפים' }) => {
  const { doc, at, of } = useReading()
  if (!doc) return <button type="button" className="pill" onClick={() => readDocument()}>{label}</button>
  return <div className="row"><span className="grow" role="status">{of ? of === 1 ? 'קורא את הדף…' : `קורא את דף ${at} מתוך ${of}…` : 'מתחיל לקרוא…'}</span><button type="button" className="tx" onClick={stopReading}>עצירה</button></div>
}
