import type { IconName } from '../ui/Icon'

/** The one list of tools. Every place that shows tools reads it from here. */
export type ToolGroup = 'pages' | 'convert' | 'document'

export const GROUP_LABELS: Record<ToolGroup, string> = {
  pages: 'עמודים',
  convert: 'המרות',
  document: 'המסמך',
}

const TOOLS_BY_ID = {
  scan: ['סריקת מסמך', 'צילום של דפים לקובץ PDF', 'camera', 'convert', 'הסריקה מוכנה'],
  'read-text': ['זיהוי טקסט', 'חיפוש והעתקה בדף סרוק', 'text', 'convert', 'הקובץ מוכן'],
  organize: ['ארגון דפים', 'סידור, סיבוב ומחיקה', 'pages', 'pages', 'הסדר החדש נשמר'],
  merge: ['מיזוג PDF', 'כמה קבצים לקובץ אחד', 'merge', 'pages', 'הקבצים מוזגו'],
  split: ['פיצול', 'חלוקה לכמה קבצים', 'split', 'pages', 'הקובץ פוצל'],
  extract: ['חילוץ דפים', 'דפים נבחרים לקובץ חדש', 'file', 'pages', 'הדפים חולצו'],
  crop: ['חיתוך וגודל', 'שוליים וגודל הדף', 'scan', 'pages', 'הדפים עודכנו'],
  reverse: ['היפוך סדר', 'מהסוף להתחלה', 'rev', 'pages', 'הסדר התהפך'],
  'page-numbers': ['מספור עמודים', 'הוספת מספרים לדפים', 'num', 'pages', 'המספרים נוספו'],
  'to-image': ['PDF לתמונה', 'כל דף כתמונה', 'image', 'convert', 'התמונות מוכנות'],
  'from-image': ['תמונה ל-PDF', 'תמונות לקובץ אחד', 'image', 'convert', 'הקובץ מוכן'],
  'to-word': ['PDF ל-Word', 'קובץ שאפשר לערוך', 'word', 'convert', 'מסמך ה-Word מוכן'],
  'from-word': ['Word ל-PDF', 'המרת מסמך', 'word', 'convert', 'הקובץ מוכן'],
  'to-excel': ['PDF ל-Excel', 'טבלאות לגיליון', 'excel', 'convert', 'הגיליון מוכן'],
  flipbook: ['פליפבוק ל-PDF', 'מקישור או מתמונות', 'book', 'convert', 'הקובץ מוכן'],
  unlock: ['הסרת הגנה', 'הסרת סיסמה והגבלות', 'unlock', 'document', 'ההגנה הוסרה'],
  batch: ['כמה קבצים יחד', 'אותה פעולה על כולם', 'pages', 'document', 'הקבצים מוכנים'],
  protect: ['הוספת סיסמה', 'הקובץ ייפתח רק איתה', 'lock', 'document', 'הקובץ ננעל'],
  sign: ['חתימה', 'חתימה על מסמך ושליחה', 'sign', 'document', ''],
  compress: ['דחיסה', 'הקטנת הקובץ', 'squeeze', 'document', 'הקובץ נדחס'],
  hide: ['כיסוי פרטים אישיים', 'ת"ז, טלפונים וחשבונות', 'redact', 'document', 'הקובץ מוכן'],
  watermark: ['סימן מים', 'טקסט על כל הדפים', 'drop', 'document', 'סימן המים נוסף'],
  compare: ['השוואת גרסאות', 'מה השתנה בין קבצים', 'cmp', 'document', 'ההשוואה מוכנה'],
  details: ['שם ופרטים', 'שם, כותרת ומחבר', 'info', 'document', 'הפרטים עודכנו'],
  marks: ['ניקוי סימנים', 'חותמות והערות שבקובץ', 'stamp', 'document', 'הסימנים הוסרו'],
} as const satisfies Record<string, readonly [string, string, IconName, ToolGroup, string]>

export type ToolId = keyof typeof TOOLS_BY_ID

export interface Tool { id: ToolId; label: string; desc: string; icon: IconName; group: ToolGroup; done: string }

export const TOOLS: Tool[] = (Object.keys(TOOLS_BY_ID) as ToolId[]).map(id => {
  const [label, desc, icon, group, done] = TOOLS_BY_ID[id]
  return { id, label, desc, icon, group, done }
})
export const toolById = (id: string) => TOOLS.find(t => t.id === id)

export const TOOL_GROUPS = (Object.keys(GROUP_LABELS) as ToolGroup[])
  .map(group => ({ group, label: GROUP_LABELS[group], tools: TOOLS.filter(t => t.group === group) }))

/** These bring their own files; all the others work on the open document. */
export const OWN_FILES: ToolId[] = ['scan', 'merge', 'batch', 'unlock', 'from-image', 'from-word', 'flipbook']
