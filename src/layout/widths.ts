/** Made by scripts/convert/widths.py: how wide letters are, in thousandths of the size. Regular, then bold. */
const CHARS = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~אבגדהוזחטיךכלםמןנסעףפץצקרשת–—‘’“”•…₪€£°±×'
const WIDTHS: Record<string, [string, string]> = {
  'Arial': ['7q7q9vfgfgopij5b9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg7q7qg8g8g8fgs7ijijk2k2ijgzlmk27qdwijfgn5k2lmijlmk2ijgzk2ijq8ijijgz7q7q7qd1fg99fgfgdwfgfg7qfgfg6666dw66n5fgfgfgfg99dw7qfgdwk2dwdwdw9a789ag8hggmbrfehm788ziai578eueleqiuj378ati8g6hbgye0f5geeukaj7fgrs666699999qrsnlfgfgb4f9g8', '7q99d6fgfgopk26m9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg9999g8g8g8gzr3k2k2k2k2ijgzlmk27qfgk2gzn5k2lmijlmk2ijgzk2ijq8ijijgz997q99g8fg99fggzfggzfg99gzgz7q7qfg7qopgzgzgzgzatfg99gzfglmfgfgdwat7satg8iyhsdbg6is8ea5jgj48eg0fdfwk0k68ebzjeh6iri4fbgxi6g0mdjyfgrs7q7qdwdw9qrsokfgfgb4f9g8'],
  'Times New Roman': ['6y99bcdwdwn5lm509999dwfo6y996y7qdwdwdwdwdwdwdwdwdwdw7q7qfofofoccplk2ijijk2gzfgk2k299atk2gzopk2k2fgk2ijfggzk2k2q8k2k2gz997q99d1dw99ccdwccdwcc99dwdw7q7qdw7qlmdwdwdwdw99at7qdwdwk2dwdwccdc5kdcf1gode96ddfz747rgggs7adndld0hcgh7391ftfqeeekehekevdnjogydwrs9999cccc9qrsgwdwdwb4f9fo', '6y99ffdwdwrsn57q9999dwfu6y996y7qdwdwdwdwdwdwdwdwdwdw9999fufufudwpuk2ijk2k2ijgzlmlmatdwlmijq8k2lmgzlmk2fgijk2k2rsk2k2ij997q99g5dw99dwfgccfgcc99dwfg7q99fg7qn5fgdwfgfgccat99fgdwk2dwdwccay64ayeghude96ddfz747rgggs7adndld0hcgh7391ftfqeef4ehekevdnjogydwrs9999dwdw9qrsgwdwdwb4f9fu'],
}
const read = (s: string) => new Map([...CHARS].map((c, i) => [c, parseInt(s.slice(i * 2, i * 2 + 2), 36)]))
const tables = new Map<string, Map<string, number>>()
/** How wide each letter of one of these typefaces is. */
export function widthsOf(font: string, bold: boolean): Map<string, number> | undefined {
  if (font === 'Courier New') return new Map([...CHARS].map(c => [c, 600]))
  const key = `${font}/${bold}`, own = WIDTHS[font]
  if (own && !tables.has(key)) tables.set(key, read(own[+bold]))
  return tables.get(key)
}
