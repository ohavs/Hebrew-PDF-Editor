import type { ToolType } from '../../store/types'
import type { IconName } from '../../ui/Icon'

/** Every tool that works on the page itself. */
export const EDIT_TOOLS: Record<string, { label: string; icon: IconName; hint: string }> = {
  select: { label: 'בחר', icon: 'cursor', hint: 'בוחרים כלי, או פשוט קוראים' },
  text: { label: 'טקסט', icon: 'text', hint: 'לוחצים על הדף וכותבים, או גוררים תיבה ברוחב הרצוי' },
  'edit-text': { label: 'ערוך טקסט', icon: 'edit', hint: 'לוחצים על שורה כדי לתקן אותה' },
  signature: { label: 'חתימה', icon: 'sign', hint: 'לוחצים היכן שהחתימה תהיה' },
  highlight: { label: 'הדגשה', icon: 'mark', hint: 'גוררים על הטקסט, או לוחצים על מילה' },
  draw: { label: 'ציור', icon: 'pen', hint: 'מציירים על הדף' },
  redact: { label: 'כיסוי', icon: 'redact', hint: 'גוררים מלבן על מה שרוצים להסתיר. הטקסט שמתחת נשאר בקובץ' },
  eraser: { label: 'מחק', icon: 'eraser', hint: 'עוברים על ציורים וסימונים כדי למחוק אותם' },
  image: { label: 'תמונה', icon: 'image', hint: '' },
  comment: { label: 'הערה', icon: 'note', hint: 'לוחצים על הדף היכן שההערה תופיע' },
  underline: { label: 'קו מתחת', icon: 'under', hint: 'גוררים על הטקסט, או לוחצים על מילה' },
  strikethrough: { label: 'קו חוצה', icon: 'strike', hint: 'גוררים על הטקסט, או לוחצים על מילה' },
  shapes: { label: 'צורות', icon: 'shapes', hint: 'גוררים על הדף כדי לצייר' },
  stamp: { label: 'חותמת', icon: 'stamp', hint: 'לוחצים על הדף היכן שהחותמת תופיע' },
}
