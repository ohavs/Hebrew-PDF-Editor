/** As it is compared in a search: without points, and in small letters. */
export const tidy = (s: string) => s.toLowerCase().replace(/[\u0591-\u05c7]/g, '')
export const wordsOf = (query: string) => tidy(query).split(/\s+/).filter(Boolean)
/** Every word of the query is somewhere in the text. */
export function matches(text: string, query: string): boolean {
  const all = tidy(text)
  return wordsOf(query).every(w => all.includes(w))
}
