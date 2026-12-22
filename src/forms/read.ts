import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { FormField, Rect } from '../store/types'

/** How many fields a document has that someone could fill in. Asked without going over its pages. */
export async function countFields(pdf: PDFDocumentProxy): Promise<number> {
  const all = await pdf.getFieldObjects()
  if (!all) return 0
  const fits = /^(text|checkbox|radiobutton|combobox|listbox)$/
  return Object.values(all).flat().filter((f: any) => fits.test(f.type) && f.editable !== false && !f.hidden && f.rect).length
}

const HEBREW = /[֐-׿؀-ۿ]/

/**
 * Reads the fields out of a PDF: where each one is on the page as it is shown
 * (at zoom 1, from the top left), and how the form wants it written.
 */
export async function readFields(pdf: PDFDocumentProxy, onPage?: (n: number) => void, stop?: AbortSignal): Promise<FormField[]> {
  const fields: FormField[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    if (stop?.aborted) return []
    onPage?.(i)
    try {
      const page = await pdf.getPage(i)
      const widgets = (await page.getAnnotations({ intent: 'any' })).filter((a: any) =>
        // Nothing to write in a signature's place or on a button
        a.subtype === 'Widget' && kindOf(a) && !a.hidden && !a.readOnly && !a.password)
      if (!widgets.length) continue
      const viewport = page.getViewport({ scale: 1 }), rtl = await isHebrewPage(page)
      for (const a of widgets as any[]) {
        const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(a.rect)
        const rect: Rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }
        // There are such, and no one could press them
        if (rect.width < 4 || rect.height < 4) continue
        const type = kindOf(a)!, value = valueOf(a, type), da = a.defaultAppearanceData, list = a.options as any[] | undefined
        fields.push({
          id: `pdf-${i}-${a.id}`, pdfFieldRef: a.id, pageIndex: i - 1, type, rect, value, was: value,
          name: a.fieldName || `שדה ${fields.length + 1}`, label: a.alternativeText || undefined,
          required: !!a.required, placeholder: '', rtl,
          turn: (((page.rotate - (a.rotation || 0)) % 360) + 360) % 360,
          on: type === 'radio' ? a.buttonValue || 'On' : type === 'checkbox' ? a.exportValue || 'On' : undefined,
          options: type === 'dropdown' ? list?.map(o => o.displayValue ?? o.exportValue ?? '') : undefined,
          exports: type === 'dropdown' ? list?.map(o => o.exportValue ?? o.displayValue ?? '') : undefined,
          font: { size: da?.fontSize || 0, color: hex(da?.fontColor) ?? '#000000', family: /tim|serif|roman/i.test(da?.fontName || '') && !/sans/i.test(da?.fontName || '') ? 'Times New Roman' : 'Arial' },
          align: a.textAlignment === 1 ? 'center' : a.textAlignment === 2 ? 'right' : undefined,
          lines: !!a.multiLine, cells: a.comb && a.maxLen > 0 ? a.maxLen : 0, max: a.maxLen > 0 ? a.maxLen : 0,
          edge: { color: hex(a.borderColor), fill: hex(a.backgroundColor), width: a.borderColor ? a.borderStyle?.width || 1 : 0 },
        })
      }
    } catch (e) {
      console.warn('fields not read on page', i, e)
    }
  }
  return fields
}

const hex = (c?: ArrayLike<number> | null) => c?.length === 3 ? '#' + Array.from(c, v => Math.round(v).toString(16).padStart(2, '0')).join('') : undefined

/** On a Hebrew page an empty field begins at its right, and so does a number. */
async function isHebrewPage(page: any): Promise<boolean> {
  const { items } = await page.getTextContent()
  let hebrew = 0, other = 0
  for (const { str } of items as Array<{ str?: string }>) if (str) HEBREW.test(str) ? hebrew++ : /[a-z]/i.test(str) && other++
  return hebrew ? hebrew >= other * 0.4 : !other
}

function kindOf(a: any): FormField['type'] | null {
  if (a.fieldType === 'Tx') return 'text'
  if (a.fieldType === 'Ch') return 'dropdown'
  if (a.fieldType === 'Btn' && !a.pushButton) return a.radioButton ? 'radio' : a.checkBox ? 'checkbox' : null
  return null
}

function valueOf(a: any, type: FormField['type']): string | boolean {
  if (type === 'checkbox') return !!a.fieldValue && a.fieldValue !== 'Off' && (!a.exportValue || a.fieldValue === a.exportValue)
  if (type === 'radio') return a.fieldValue != null && a.fieldValue === a.buttonValue
  const v = Array.isArray(a.fieldValue) ? a.fieldValue[0] ?? '' : a.fieldValue ?? ''
  if (type !== 'dropdown') return String(v).replace(/\r\n?/g, '\n')
  const o = a.options?.find((o: any) => o.exportValue === v)
  return o?.displayValue ?? String(v)
}

/** Whether anything was done to a field since the file. */
export const changed = (f: FormField) => f.was === undefined ? !!f.value : f.value !== f.was
