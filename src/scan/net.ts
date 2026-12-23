/**
 * Two small networks, trained on made-up photographs (`scripts/scan/`). One finds the
 * page: it says of every spot on a grid whether it is page, border or corner. The
 * other finds the light on it. They are built alike, and their arithmetic is in
 * `kernel.rs`; there is no library behind it.
 */
export const SIDE = 256
export const GRID = 64
/** What the first one says, of every spot on the grid */
export interface Maps { page: Float32Array; border: Float32Array; corner: Float32Array }

interface Kernel {
  memory: WebAssembly.Memory
  __heap_base: WebAssembly.Global
  point(x: number, k: number, bias: number, y: number, ci: number, co: number, n: number, relu: number): void
  depth(x: number, k: number, bias: number, y: number, c: number, h: number, w: number, s: number): void
  full(x: number, k: number, bias: number, y: number, ci: number, co: number, h: number, w: number, s: number): void
  add(x: number, y: number, n: number): void
  add_doubled(x: number, y: number, c: number, h: number, w: number): void
}
/** A picture inside the kernel: where, how many channels, and its side */
interface Layer { at: number; c: number; side: number }

/** What a network says of a picture of SIDE by SIDE: three numbers from 0 to 1 for every spot of the grid. */
export type Net = (rgba: Uint8ClampedArray) => [Float32Array, Float32Array, Float32Array]
export async function readNet(kernel: BufferSource, weights: ArrayBuffer): Promise<Net> {
  const { instance } = await WebAssembly.instantiate(kernel), k = instance.exports as unknown as Kernel
  let free = (k.__heap_base.value + 15) & ~15, read = 0
  const room = (floats: number) => {
    const at = free
    free = (free + floats * 4 + 15) & ~15
    const more = free - k.memory.buffer.byteLength
    if (more > 0) k.memory.grow(Math.ceil(more / 65536))
    return at
  }
  /** The next layer's numbers in the file: a size for every output, what is added to it, and the rest as bytes. */
  const next = (out: number, each: number) => {
    const head = new Float32Array(weights.slice(read, read + out * 8)), bytes = new Int8Array(weights, read + out * 8, out * each), w = room(out * each), b = room(out)
    read += out * 8 + out * each
    const f = new Float32Array(k.memory.buffer, w, out * each)
    for (let o = 0; o < out; o++) for (let i = 0; i < each; i++) f[o * each + i] = bytes[o * each + i] * head[o]
    new Float32Array(k.memory.buffer, b, out).set(head.subarray(out))
    return [w, b] as const
  }
  type Step = (x: Layer) => Layer
  const layer = (c: number, side: number): Layer => ({ at: room(c * side * side), c, side })
  // Room is given out once, while the steps are laid down, so running it needs none
  const point = (x: Layer, co: number, relu = true): [Layer, () => void] => {
    const [w, b] = next(co, x.c), y = layer(co, x.side)
    return [y, () => k.point(x.at, w, b, y.at, x.c, co, x.side * x.side, relu ? 1 : 0)]
  }
  const depth = (x: Layer, s = 1): [Layer, () => void] => {
    const [w, b] = next(x.c, 9), y = layer(x.c, x.side / s)
    return [y, () => k.depth(x.at, w, b, y.at, x.c, x.side, x.side, s)]
  }
  const steps: Array<() => void> = []
  const go = ([y, run]: [Layer, () => void]) => { steps.push(run); return y }
  const block = (o: number, wide: number, s = 1): Step => x => {
    const y = go(point(go(depth(go(point(x, x.c * wide)), s)), o, false))
    if (x.c === o && s === 1) steps.push(() => k.add(x.at, y.at, o * x.side * x.side))
    return y
  }
  const through = (x: Layer, ...all: Step[]) => all.reduce((l, step) => step(l), x)
  const up = (x: Layer, skip: Layer, o: number) => {
    const small = go(point(x, o)), y = go(point(skip, o))
    steps.push(() => k.add_doubled(small.at, y.at, o, y.side, y.side))
    return go(point(go(depth(y)), o))
  }

  const input = layer(3, SIDE), stem = layer(16, SIDE / 2), [w, b] = next(16, 27)
  steps.push(() => k.full(input.at, w, b, stem.at, 3, 16, SIDE, SIDE, 2))
  const a = through(stem, block(24, 2, 2), block(24, 2)), c = through(a, block(40, 3, 2), block(40, 2), block(40, 2))
  const d = through(c, block(80, 3, 2), block(80, 3), block(80, 3), block(80, 3)), e = through(d, block(128, 3, 2), block(128, 3), block(128, 3), block(128, 3))
  const out = go(point(block(32, 2)(up(up(up(e, d, 64), c, 48), a, 32)), 3, false))
  if (read !== weights.byteLength) throw new Error('scan: the weights are of another network')

  return rgba => {
    const N = SIDE * SIDE, x = new Float32Array(k.memory.buffer, input.at, 3 * N)
    // It learned blue, green, red
    for (let i = 0; i < N; i++) for (let n = 0; n < 3; n++) x[n * N + i] = (rgba[i * 4 + 2 - n] - 128) / 64
    for (const step of steps) step()
    const y = new Float32Array(k.memory.buffer, out.at, 3 * GRID * GRID)
    const map = (n: number) => y.slice(n * GRID * GRID, (n + 1) * GRID * GRID).map(v => 1 / (1 + Math.exp(-v)))
    return [map(0), map(1), map(2)]
  }
}
