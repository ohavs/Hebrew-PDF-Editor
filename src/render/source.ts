import parserUrl from 'pdfjs-dist/build/pdf.worker.mjs?url'

/**
 * How pdf.js is set up, wherever it runs.
 *
 * Its own worker (the parser) is loaded through a tiny module that installs
 * the polyfills of polyfill.ts first: it is a realm of its own.
 */
const boot = `
for (const p of [Map.prototype, WeakMap.prototype]) {
  p.getOrInsertComputed ??= function (k, cb) { if (!this.has(k)) this.set(k, cb(k)); return this.get(k) }
  p.getOrInsert ??= function (k, v) { if (!this.has(k)) this.set(k, v); return this.get(k) }
}
await import(${JSON.stringify(new URL(parserUrl, self.location.href).href)});
`
export const parserBoot = () => URL.createObjectURL(new Blob([boot], { type: 'text/javascript' }))

/** `base` is needed in a worker, which cannot tell where the page is. */
export const sourceOptions = (base = new URL(import.meta.env.BASE_URL || '/', location.href).href) => ({
  cMapUrl: `${base}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${base}standard_fonts/`,
  // The decoders for JPEG 2000 and JBIG2, which scanned pages often use, and print colours
  wasmUrl: `${base}wasm/`,
  iccUrl: `${base}iccs/`,
  useWorkerFetch: true,
  // Glyphs are drawn as outlines straight from the embedded font, as Acrobat
  // does, rather than through the browser's @font-face. It is what makes Hebrew
  // files with custom encodings come out right.
  disableFontFace: true,
  useSystemFonts: false,
})
