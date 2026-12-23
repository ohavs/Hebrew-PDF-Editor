import { sharpen, type Picture } from './edges'
import { findQuad, type Quad } from './fit'
import { shrink, type Part } from './flat'
import { SIDE, type Net } from './net'

export type Found = { quad: Quad; sure: number } | null

/** Where the page is, in a picture that is as small as the network wants it. */
export function lookAt(small: Uint8ClampedArray, net: Net): Found {
  const [page, border, corner] = net(small)
  return findQuad({ page, border, corner })
}

const ALL: Part = { x: 0, y: 0, w: 1, h: 1 }
/** The part of the picture that holds the page and a margin around it */
function around(q: Quad, by: number): Part {
  const xs = q.map(p => p.x), ys = q.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), mx = (x1 - x0) * by, my = (y1 - y0) * by
  const x = Math.max(0, x0 - mx), y = Math.max(0, y0 - my)
  return { x, y, w: Math.min(1, x1 + mx) - x, h: Math.min(1, y1 + my) - y }
}

/**
 * The page in a photograph, as exactly as the photograph allows. First where it is
 * about, then again from nearer, where a sheet that lies on other sheets shows its
 * edge; and then along the edges themselves.
 */
export function exactly(pic: Picture, net: Net): Found {
  const look = (part: Part): Found => {
    const f = lookAt(shrink(pic, SIDE, SIDE, part).data, net)
    return f && { quad: f.quad.map(p => ({ x: part.x + p.x * part.w, y: part.y + p.y * part.h })) as Quad, sure: f.sure }
  }
  let best = look(ALL)
  for (let round = 0; round < 2; round++) {
    const part = best ? around(best.quad, .14) : { x: .15, y: .15, w: .7, h: .7 }
    if (part.w * part.h > .82) break
    const again = look(part)
    if (!again || best && again.sure < best.sure * .92) break
    best = again
  }
  return best && { quad: sharpen(pic, best.quad), sure: best.sure }
}
