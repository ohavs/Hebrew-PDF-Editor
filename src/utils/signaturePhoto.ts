const MOST = 1200

/**
 * A signature out of a photo of it. The light on a photographed page is never
 * even, so each spot is compared with the paper around it and not with white.
 */
export async function signatureFrom(source: string, inkOnly: boolean): Promise<string> {
  const img = new Image()
  img.src = source
  await img.decode()
  const k = Math.min(1, MOST / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.imageSmoothingQuality = 'high'
  c.drawImage(img, 0, 0, w, h)
  if (!inkOnly) return canvas.toDataURL('image/png')
  const image = c.getImageData(0, 0, w, h), d = image.data
  let clear = 0
  for (let i = 3; i < d.length; i += 4 * 97) if (d[i] < 250) clear++
  // It came without paper
  if (clear > d.length / 4 / 97 * 0.05) return canvas.toDataURL('image/png')

  // The lightest there is in each block and around it is the paper there
  const B = Math.max(8, Math.round(Math.max(w, h) / 28)), bw = Math.ceil(w / B), bh = Math.ceil(h / B)
  const light = (i: number) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11
  const paper = new Float32Array(bw * bh * 3)
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const seen: number[] = []
    for (let y = by * B; y < Math.min(h, (by + 1) * B); y += 2) for (let x = bx * B; x < Math.min(w, (bx + 1) * B); x += 2) seen.push((y * w + x) * 4)
    seen.sort((p, q) => light(q) - light(p))
    const top = seen.slice(0, Math.max(1, seen.length >> 2))
    for (let n = 0; n < 3; n++) paper[(by * bw + bx) * 3 + n] = top.reduce((s, i) => s + d[i + n], 0) / top.length
  }
  const wide = new Float32Array(paper.length)
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let best = -1, from = 0
    for (let y = Math.max(0, by - 1); y <= Math.min(bh - 1, by + 1); y++) for (let x = Math.max(0, bx - 1); x <= Math.min(bw - 1, bx + 1); x++) {
      const i = (y * bw + x) * 3, l = paper[i] + paper[i + 1] + paper[i + 2]
      if (l > best) { best = l; from = i }
    }
    for (let n = 0; n < 3; n++) wide[(by * bw + bx) * 3 + n] = paper[from + n]
  }
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(bh - 1, y / B - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(bw - 1, x / B - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0, i = (y * w + x) * 4
      const bg = [0, 1, 2].map(n => (wide[(y0 * bw + x0) * 3 + n] * (1 - tx) + wide[(y0 * bw + x1) * 3 + n] * tx) * (1 - ty) + (wide[(y1 * bw + x0) * 3 + n] * (1 - tx) + wide[(y1 * bw + x1) * 3 + n] * tx) * ty)
      const dark = 1 - Math.min(d[i] / bg[0], d[i + 1] / bg[1], d[i + 2] / bg[2])
      const a = Math.max(0, Math.min(1, (dark - 0.16) / 0.3))
      // What the ink is without the paper that shines through its edges
      if (a > 0) for (let n = 0; n < 3; n++) d[i + n] = Math.max(0, Math.min(255, (d[i + n] - bg[n] * (1 - a)) / a))
      d[i + 3] = a * 255
    }
  }
  c.putImageData(image, 0, 0)
  return canvas.toDataURL('image/png')
}
