/** Made by scripts/convert/widths.py: how wide letters are, in thousandths of the size. Regular, then bold. */
const CHARS = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~אבגדהוזחטיךכלםמןנסעףפץצקרשת–—‘’“”•…₪€£°±×'
const WIDTHS: Record<string, [string, string]> = {
  'Arial': ['7q7q9vfgfgopij5b9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg7q7qg8g8g8fgs7ijijk2k2ijgzlmk27qdwijfgn5k2lmijlmk2ijgzk2ijq8ijijgz7q7q7qd1fg99fgfgdwfgfg7qfgfg6666dw66n5fgfgfgfg99dw7qfgdwk2dwdwdw9a789ag8hggmbrfehm788ziai578eueleqiuj378ati8g6hbgye0f5geeukaj7fgrs666699999qrsnlfgfgb4f9g8', '7q99d6fgfgopk26m9999atg87q997q7qfgfgfgfgfgfgfgfgfgfg9999g8g8g8gzr3k2k2k2k2ijgzlmk27qfgk2gzn5k2lmijlmk2ijgzk2ijq8ijijgz997q99g8fg99fggzfggzfg99gzgz7q7qfg7qopgzgzgzgzatfg99gzfglmfgfgdwat7satg8iyhsdbg6is8ea5jgj48eg0fdfwk0k68ebzjeh6iri4fbgxi6g0mdjyfgrs7q7qdwdw9qrsokfgfgb4f9g8'],
  'Times New Roman': ['6y99bcdwdwn5lm509999dwfo6y996y7qdwdwdwdwdwdwdwdwdwdw7q7qfofofoccplk2ijijk2gzfgk2k299atk2gzopk2k2fgk2ijfggzk2k2q8k2k2gz997q99d1dw99ccdwccdwcc99dwdw7q7qdw7qlmdwdwdwdw99at7qdwdwk2dwdwccdc5kdcf1gode96ddfz747rgggs7adndld0hcgh7391ftfqeeekehekevdnjogydwrs9999cccc9qrsgwdwdwb4f9fo', '6y99ffdwdwrsn57q9999dwfu6y996y7qdwdwdwdwdwdwdwdwdwdw9999fufufudwpuk2ijk2k2ijgzlmlmatdwlmijq8k2lmgzlmk2fgijk2k2rsk2k2ij997q99g5dw99dwfgccfgcc99dwfg7q99fg7qn5fgdwfgfgccat99fgdwk2dwdwccay64ayeghude96ddfz747rgggs7adndld0hcgh7391ftfqeef4ehekevdnjogydwrs9999dwdw9qrsgwdwdwb4f9fu'],
}
/** Where each letter begins over the line and where it ends under it, 400 added */
const HEIGHTS: Record<string, [string, string]> = {
  'Arial': ['b4u8u8u4voueucu8v9v9u8r5e3jle3v9uiu8uiuiu8u8uiu8uiuipspsrboqrbuiv9u8u8uiu8u8u8uiu8u8u8u8u8u8u8uiu8uiu8uiu8u8u8u8u8u8u8v9v9v9u87dvkq2v9q2v9q2v8q1v9v9v9v9v9q2q2q2q2q2q2q1t2pspspspspspsv9v9v9m2rrrrrrrrrrrrs0rrs1rrrrrrxprrs1rrrrrrrrrrrrrrrrrrrrrrrrj3j3u8u8u8u8o3e3rruiuiuirnqk', 'b4b4o8b497ayauo85d5dkhdk7khfb4auaub4b4aub4auaub4auaub47kd7fsd7b47ab4b4aub4b4b4aub4b4aub4b4b4b4aub45vb4aub4aub4b4b4b4b45cau5ck95lreauauauauaub45cb4b45cb4b4b4b4au5c5cb4auawaub4b4b45cb45c585cimb4b4b4b4b4b4b4b4auj05wb4aib4b45wb4auao5wb45wb45wb4azb4h8h8o1o1o1o1gkb4b4aub4msb4e6'],
  'Times New Roman': ['b4tbtbtbv8tltltbueuetbqtdzipe0tftltgtititetbtitbtltio5o5r1ntr1titmtgtbtitbtbtbtitbtbtbtbtbtbtbtitbtitbtitbtbtbtbtbtbtbuetfuetb8xufo5ueo7ueo7uopduetitiueueo7o7o7o7oho7o7qrnvnvnvnvnvnvueueuemlrkrgrhrgrhrhrgrhrgrfrhrgxxrfrgrgrhrfrhrgrfrgrhrfrhrgrfiaiatmtltmtlnme0qxtititlqtq0', 'b4aqmsb490araums5757j4dv6ugmaqauaub4b4aub4auaub4auauaq6udngvdnaq5ub4b1aub2b4b4aub4b4aub4b4b4b4aub46mb4aub4auapapb4b4b47eau7ege7jqaauauauauaub454b4b457b4b4b4b4au5757b4auauauauaub454b47e547ehxarb4avasasayawasb4il5pb4aqb4b15jb4avb45sb45ub45uayb4augwgwmhmgmhmgh0aqaoaub4l6b4ep'],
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
const heights = new Map<string, Map<string, [number, number]>>()
/** How high over the line each letter of one of these typefaces reaches, and how far under it (less than nothing). */
export function heightsOf(font: string): Map<string, [number, number]> {
  const had = heights.get(font), own = HEIGHTS[font]
  if (had) return had
  const top = read(own[0]), low = read(own[1]), out = new Map([...CHARS].map(c => [c, [top.get(c)! - 400, low.get(c)! - 400] as [number, number]]))
  heights.set(font, out)
  return out
}
