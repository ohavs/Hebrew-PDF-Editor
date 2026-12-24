/*
 * The words that a reading model carries with it, for looking up. The model's file is
 * a row of parts, whose places stand at its beginning. The words are a graph: at each
 * node the letters that may follow, and what each of them leads to.
 */
const LETTERS = 21, WORDS = 19

/** Tells whether a word is one the model knows. */
export function dictionaryOf(model: ArrayBuffer): (word: string) => boolean {
  const v = new DataView(model), n = v.getInt32(0, true), at = (i: number) => Number(v.getBigInt64(4 + i * 8, true))
  if (n <= LETTERS || at(LETTERS) < 0 || at(WORDS) < 0) return () => false
  const end = (i: number) => { for (let k = i + 1; k < n; k++) if (at(k) > 0) return at(k); return model.byteLength }
  const ids = new Map<string, number>()
  new TextDecoder().decode(new Uint8Array(model, at(LETTERS), end(LETTERS) - at(LETTERS))).split('\n').slice(1).forEach((l, i) => ids.set(l.split(' ')[0], i))
  // A mark, how many letters there are, how many edges, and the edges
  const words = at(WORDS), letters = v.getInt32(words + 2, true), edges = v.getInt32(words + 6, true), from = words + 10
  const bits = Math.ceil(Math.log2(letters + 1)), low = (1 << bits) - 1
  return word => {
    let node = 0
    for (let i = 0; i < word.length; i++) {
      const want = ids.get(word[i])
      if (want === undefined) return false
      for (let e = node; ; e++) {
        if (e >= edges) return false
        const edge = v.getBigUint64(from + e * 8, true), flags = Number((edge >> BigInt(bits)) & 7n)
        if (Number(edge & BigInt(low)) === want && !(flags & 2)) {
          if (i === word.length - 1) return !!(flags & 4)
          node = Number(edge >> BigInt(bits + 3))
          if (!node) return false
          break
        }
        // The last of what may follow here
        if (flags & 1) return false
      }
    }
    return false
  }
}
