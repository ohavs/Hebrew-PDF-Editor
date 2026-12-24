import { test, expect } from '@playwright/test'
import { inOrder, readLine } from '../src/read/order'
import type { Run } from '../src/utils/textEdit'

/** The order of words in a line, and of lines on a page. Hebrew and English in one line go opposite ways. */
test.beforeEach(({ isMobile }) => test.skip(!!isMobile, 'nothing here is drawn'))

const run = (str: string, x: number, width: number, y = 100): Run => ({ str, x, width, y, height: 15, baseline: y + 12, size: 12 })
const line = (...runs: Run[]) => {
  const x = Math.min(...runs.map(r => r.x)), right = Math.max(...runs.map(r => r.x + r.width))
  return readLine({ runs, rect: { x, y: runs[0].y, width: right - x, height: 15 } })
}

test('Hebrew words cut into runs come from right to left', () => {
  expect(line(run('עולם', 100, 30), run('שלום', 134, 30)).text).toBe('שלום עולם')
})
test('English inside a Hebrew line keeps its own order', () => {
  const l = line(run('בקשה', 60, 30), run('Adobe', 100, 30), run('Acrobat', 134, 40), run('התקנת', 184, 30))
  expect(l.text).toBe('התקנת Adobe Acrobat בקשה')
  expect(l.way).toBe('rtl')
})
test('a number with its signs stays whole', () => {
  expect(line(run('עד', 40, 10), run('12', 60, 12), run('/', 72, 3), run('2026', 75, 24), run('מיום', 110, 25)).text).toBe('מיום 12/2026 עד')
})
test('Hebrew inside an English line', () => {
  expect(line(run('The word', 50, 40), run('עולם', 95, 25), run('שלום', 124, 25), run('is Hebrew', 155, 50)).text).toBe('The word שלום עולם is Hebrew')
})
test('a long address in a line of a Hebrew page does not turn it around', () => {
  const runs = [run('057-', 100, 24), run('או בטלפון', 130, 60), run('billing@demo-firm.com', 194, 130)], rect = { x: 100, y: 100, width: 224, height: 15 }
  expect(readLine({ runs, rect }, 'rtl').text).toBe('billing@demo-firm.com או בטלפון 057-')
})
test('letters printed one by one are words', () => {
  const letters = [...'שלום'].map((c, i) => run(c, 200 - i * 6, 6))
  const l = line(...letters)
  expect(l.text).toBe('שלום')
  expect(l.pieces).toHaveLength(1)
})

const texts = (rows: Array<[string, number, number, number]>) => inOrder(rows.map(([s, x, width, y]) => line(run(s, x, width, y)))).map(l => l.text)
test('columns are read one after the other, the right one first, and the title before them', () => {
  const page = [['כותרת', 100, 400, 50]] as Array<[string, number, number, number]>
  for (let i = 0; i < 4; i++) page.push([`שמאל${i}`, 50, 220, 100 + i * 16], [`ימין${i}`, 320, 220, 100 + i * 16])
  page.push(['סיום', 60, 460, 200])
  expect(texts(page)).toEqual(['כותרת', 'ימין0', 'ימין1', 'ימין2', 'ימין3', 'שמאל0', 'שמאל1', 'שמאל2', 'שמאל3', 'סיום'])
})
test('a table is read row by row', () => {
  const page: Array<[string, number, number, number]> = []
  for (let i = 0; i < 3; i++) page.push([`סכום${i}`, 100, 40, 100 + i * 24], [`תאריך${i}`, 250, 50, 100 + i * 24], [`שם${i}`, 420, 60, 100 + i * 24])
  expect(texts(page)).toEqual([0, 1, 2].flatMap(i => [`שם${i}`, `תאריך${i}`, `סכום${i}`]))
})
