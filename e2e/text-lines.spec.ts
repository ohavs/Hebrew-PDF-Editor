import { test, expect } from '@playwright/test'
import { groupIntoLines, toEditable, type Run } from '../src/utils/textEdit'
import { readLine } from '../src/read/order'
import { once } from '../src/read/once'
import { standing } from '../src/edit/bidi'

/**
 * How runs of glyphs become editable lines.
 *
 * This is the half of "edit existing text" that has nothing to do with the
 * browser, and it is the half that Hebrew depends on: pdf.js hands back runs
 * in visual order, so a right-to-left line has to be read the other way round
 * or the words come out reversed. Embedding a Hebrew font in a fixture PDF is
 * not possible here, so the runs are built directly.
 */

function run(x: number, str: string, opts: Partial<Run> = {}): Run {
  const height = opts.height ?? 16
  const baseline = opts.baseline ?? 100
  return {
    x,
    y: baseline - height,
    width: opts.width ?? str.length * 7,
    height,
    baseline,
    str,
  }
}

test.describe('grouping text runs into lines', () => {
  test('a Hebrew line reads right to left, not as painted', async () => {
    // Painted left to right: the last word of the sentence sits leftmost
    const runs = [run(10, 'העולם'), run(60, 'שלום')]
    const [line] = groupIntoLines(runs)
    expect(toEditable(line)).toMatchObject({ rtl: true, text: 'שלום העולם' })
  })

  test('a Latin line keeps the order it was painted in', async () => {
    const runs = [run(10, 'Hello '), run(60, 'world')]
    const [line] = groupIntoLines(runs)
    expect(toEditable(line)).toMatchObject({ rtl: false, text: 'Hello world' })
  })

  test('a run touching the next one is not given a space it never had', async () => {
    // "co" then "operate" painted flush against each other
    const runs = [run(10, 'co', { width: 14 }), run(24, 'operate', { width: 49 })]
    const [line] = groupIntoLines(runs)
    expect(toEditable(line).text).toBe('cooperate')
  })

  test('runs a hair apart in baseline are still one line', async () => {
    const runs = [run(10, 'one', { baseline: 100 }), run(50, 'two', { baseline: 102 })]
    expect(groupIntoLines(runs)).toHaveLength(1)
  })

  test('separate rows stay separate lines', async () => {
    const runs = [run(10, 'top', { baseline: 100 }), run(10, 'below', { baseline: 128 })]
    expect(groupIntoLines(runs)).toHaveLength(2)
  })

  test('columns sharing a baseline do not merge into one line', async () => {
    // Three cells across a page — grouped by baseline alone this is one line
    // stretching from x=10 to x=470, and editing any cell would swallow the row
    const runs = [run(10, 'Left'), run(240, 'Middle'), run(420, 'Right')]
    const lines = groupIntoLines(runs)
    expect(lines).toHaveLength(3)
    expect(lines.map(l => toEditable(l).text)).toEqual(['Left', 'Middle', 'Right'])
    expect(lines[0].rect.width).toBeLessThan(60)
  })

  test('ordinary word spacing does not split a line', async () => {
    // A space is nothing like a column gap
    const runs = [run(10, 'some'), run(48, 'words'), run(96, 'here')]
    expect(groupIntoLines(runs)).toHaveLength(1)
  })

  test('the font size follows the tallest run on the line', async () => {
    const runs = [run(10, 'small', { height: 12 }), run(60, 'BIG', { height: 24 })]
    const [line] = groupIntoLines(runs)
    expect(toEditable(line).fontSize).toBe(Math.round(24 * 0.78))
  })

  test('the rectangle covers every run on the line', async () => {
    const runs = [run(10, 'abc', { width: 30 }), run(50, 'def', { width: 30 })]
    const [line] = groupIntoLines(runs)
    expect(line.rect.x).toBe(10)
    expect(line.rect.width).toBe(70)
  })
})

test.describe('letters that were printed twice', () => {
  const at = (str: string, x: number, width: number, baseline = 100): Run => ({ str, x, y: baseline - 12, width, height: 15, baseline, size: 12 })
  const read = (runs: Run[]) => groupIntoLines(once(runs).runs).map(l => readLine(l, 'rtl').text)

  test('are read once, also when the copy is cut into other pieces', () => {
    const line = [at('הצעת מחיר', 100, 54)]
    expect(read(line)).toEqual(['הצעת מחיר'])
    expect(read([...line, at('הצעת מחיר', 100.4, 54)])).toEqual(['הצעת מחיר'])
    // Word by word over a whole line, and a whole line over its words
    const words = [at('הצעת', 130.4, 23.6), at('מחיר', 100.4, 26)]
    expect(read([...line, ...words])).toEqual(['הצעת מחיר'])
    expect(read([...words, ...line])).toEqual(['הצעת מחיר'])
    // A shadow, down and to the side
    expect(read([...line, at('הצעת מחיר', 100.75, 54, 100.75)])).toEqual(['הצעת מחיר'])
  })

  test('are thick only if the copy is a hair aside', () => {
    expect(once([at('שלום', 100, 26), at('שלום', 100.4, 26)]).thick.size).toBe(1)
    expect(once([at('שלום', 100, 26), at('שלום', 100, 26)]).thick.size).toBe(0)
  })

  test('are not the same word said again, or the same letter twice in a word', () => {
    expect(read([at('לאט', 130, 18), at('לאט', 109, 18)])).toEqual(['לאט לאט'])
    expect(once([at('l', 100, 2.7), at('l', 102.7, 2.7), at('1', 110, 6.6), at('1', 116.6, 6.6)]).runs).toHaveLength(4)
    // Something else that lies on the line, as an answer does on the line of a form
    expect(once([at('____________', 100, 80), at('שרה', 120, 20)]).runs).toHaveLength(2)
  })
})

test('a hyphen between a Hebrew letter and a number stays between them', () => {
  const line = (...runs: Array<[string, number, number]>) => readLine(groupIntoLines(runs.map(([str, x, width]): Run => ({ str, x, y: 88, width, height: 15, baseline: 100, size: 12 })))[0], 'rtl').text
  expect(line(['העבודה תתחיל ב', 160, 80], ['1.3.2026-', 110, 50])).toBe('העבודה תתחיל ב-1.3.2026')
  expect(line(['עובד ב', 160, 34], ['Windows-', 110, 50])).toBe('עובד ב-Windows')
  // A number that ends a word before it and one that stands alone
  expect(line(['קומות', 160, 34], ['3-5', 135, 20])).toBe('קומות 3-5')
})

test('a bracket that stands apart finds its other half inside a word', () => {
  const line = (...runs: Array<[string, number, number]>) => readLine(groupIntoLines(runs.map(([str, x, width]): Run => ({ str, x, y: 88, width, height: 15, baseline: 100, size: 12 })))[0], 'rtl').text
  expect(line(['נייר', 484, 16], ['A4', 467, 14], [')', 460, 4], ['5', 453, 6], ['חבילות(', 414, 36])).toBe('נייר A4 (5 חבילות)')
})

test('Hebrew, English and numbers in one line stand where the browser puts them', async ({ page }) => {
  await page.setContent('<div id="line" style="white-space:pre;font:20px Arial;width:max-content"></div>')
  const bits = ['שלום', 'עם', 'ב-', 'מע"מ', 'the', 'HP', 'A4', '85', '1.3.2026', '2.0', '5%', '(5%)', '(', ')', '[', ']', '.', ',', ':', '-', '+', '/', ' ', ' ', ' ', ' ', '₪', '$', '"', '!', '&', '12:30', '1,200', 'a@b.org', '#', '°', '–', '•', '=']
  let seed = 7
  const any = (n: number) => (seed = seed * 16807 % 2147483647) % n
  const lines = Array.from({ length: 1500 }, () => ({ rtl: any(2) === 0, text: Array.from({ length: 2 + any(8) }, () => bits[any(bits.length)]).join('') })).filter(l => l.text.trim())
  const there = await page.evaluate(lines => lines.map(({ text, rtl }) => {
    const line = document.getElementById('line')!, range = document.createRange()
    line.dir = rtl ? 'rtl' : 'ltr'
    line.textContent = text
    return Array.from(text, (_, i) => { range.setStart(line.firstChild!, i); range.setEnd(line.firstChild!, i + 1); const { left, right } = range.getBoundingClientRect(); return { i, x: left + right } }).sort((a, b) => a.x - b.x).map(l => l.i).join()
  }), lines)
  const wrong = lines.filter(({ text, rtl }, n) => standing(text, rtl).flatMap(p => { const own = Array.from(p.text, (_, i) => p.from + i); return p.rtl ? own.reverse() : own }).join() !== there[n])
  expect(wrong).toEqual([])
})
