import {
  PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFObjectStreamParser, PDFParser, PDFRawStream, PDFRef,
  PDFStream, PDFStreamWriter, PDFString, type PDFContext, type PDFObject,
} from 'pdf-lib'

/*
 * Files closed with a password (ISO 32000-2, 7.6). pdf-lib neither writes them
 * nor reads them: told to ignore the encryption, it copies pages that stay
 * encrypted into a file that no longer says so, and they come out empty.
 */
type Bytes = Uint8Array<ArrayBuffer>
const N = (name: string) => PDFName.of(name)
const NONE = new Uint8Array(0), ZERO = new Uint8Array(16)
const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n))
const ascii = (s: string): Bytes => Uint8Array.from(s, c => c.charCodeAt(0) & 255)
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

function join(...parts: Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { all.set(p, at); at += p.length }
  return all
}
const hexOf = (bytes: Uint8Array) => PDFHexString.of(Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''))

// ---- AES, which the browser has -------------------------------------------
const aesKey = (raw: Bytes) => crypto.subtle.importKey('raw', raw, 'AES-CBC', false, ['encrypt', 'decrypt'])
const encrypt = async (key: CryptoKey, iv: Bytes, data: Uint8Array): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key, data as Bytes))
/** For whole blocks only: the padding that always comes is cut off. */
const encryptBare = async (raw: Bytes, iv: Bytes, data: Bytes) => (await encrypt(await aesKey(raw), iv, data)).slice(0, data.length)
/** The browser insists on padding, so a block of it is added first. */
async function decryptBare(key: CryptoKey, iv: Bytes, data: Uint8Array): Promise<Bytes> {
  const whole = data.slice(0, data.length & ~15) as Bytes
  if (!whole.length) return NONE
  const end = await encrypt(key, whole.slice(-16), NONE)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, join(whole, end)))
}
/** The way strings and streams are kept: the first block is where to start from. */
async function decrypt(key: CryptoKey, data: Uint8Array): Promise<Bytes> {
  const out = await decryptBare(key, data.slice(0, 16) as Bytes, data.subarray(16)), pad = out[out.length - 1]
  return pad >= 1 && pad <= 16 ? out.slice(0, -pad) : out
}

// ---- What files of before 2008 use, which the browser does not have ----------
function rc4(key: Uint8Array, data: Uint8Array): Bytes {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i), out = new Uint8Array(data.length)
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]] }
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255; j = (j + s[i]) & 255
    const t = s[i]; s[i] = s[j]; s[j] = t
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255]
  }
  return out
}
const SINES = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0)
const TURNS = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]]
function md5(...parts: Uint8Array[]): Bytes {
  const data = join(...parts), blocks = new Uint8Array(((data.length + 8 >> 6) + 1) * 64), view = new DataView(blocks.buffer)
  blocks.set(data); blocks[data.length] = 128
  view.setUint32(blocks.length - 8, data.length * 8, true)
  const h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]
  for (let at = 0; at < blocks.length; at += 64) {
    let [a, b, c, d] = h
    for (let i = 0; i < 64; i++) {
      const round = i >> 4
      const [f, g] = round === 0 ? [(b & c) | (~b & d), i] : round === 1 ? [(d & b) | (~d & c), 5 * i + 1] : round === 2 ? [b ^ c ^ d, 3 * i + 5] : [c ^ (b | ~d), 7 * i]
      const sum = (a + f + SINES[i] + view.getInt32(at + g % 16 * 4, true)) | 0, turn = TURNS[round][i % 4]
      a = d; d = c; c = b; b = (b + (sum << turn | sum >>> 32 - turn)) | 0
    }
    h[0] = h[0] + a | 0; h[1] = h[1] + b | 0; h[2] = h[2] + c | 0; h[3] = h[3] + d | 0
  }
  return new Uint8Array(new Int32Array(h).buffer)
}

// ---- Passwords --------------------------------------------------------------
const utf8 = (password: string): Bytes => new TextEncoder().encode(password.normalize('NFKC')).slice(0, 127)

/** Algorithm 2.B: slow on purpose, so that passwords cannot be tried by the billion. */
async function hash(password: Bytes, salt: Bytes, user: Bytes, slow = true): Promise<Bytes> {
  let k: Bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', join(password, salt, user)))
  for (let i = 0, last = 0; slow && (i < 64 || last > i - 32); i++) {
    const once = join(password, k, user), many = new Uint8Array(once.length * 64)
    for (let n = 0; n < 64; n++) many.set(once, n * once.length)
    const e = await encryptBare(k.slice(0, 16), k.slice(16, 32), many)
    const kind = e.subarray(0, 16).reduce((sum, b) => sum + b, 0) % 3
    k = new Uint8Array(await crypto.subtle.digest(['SHA-256', 'SHA-384', 'SHA-512'][kind], e))
    last = e[e.length - 1]
  }
  return k.slice(0, 32)
}

const FILL = ascii('\x28\xBF\x4E\x5E\x4E\x75\x8A\x41\x64\x00\x4E\x56\xFF\xFA\x01\x08\x2E\x2E\x00\xB6\xD0\x68\x3E\x80\x2F\x0C\xA9\xFE\x64\x53\x69\x7A')
const filled = (password: Uint8Array) => join(password, FILL).slice(0, 32)

/** The password is wrong, or there is none and one is needed. */
export class PasswordError extends Error {}

/** The key of the whole file. Either of its two passwords gives it. */
async function keyOfFile(how: PDFDict, id: Uint8Array, password: string): Promise<Bytes> {
  const number = (name: string, or: number) => { const v = how.lookup(N(name)); return v instanceof PDFNumber ? v.asNumber() : or }
  const bytes = (name: string): Bytes => { const v = how.lookup(N(name)); return v instanceof PDFString || v instanceof PDFHexString ? v.asBytes() as Bytes : NONE }
  const R = number('R', 2), V = number('V', 1), O = bytes('O'), U = bytes('U')

  if (V >= 5) {
    const pass = utf8(password), user = U.slice(0, 48)
    for (const [is, closed, salt] of [[U, bytes('UE'), NONE], [O, bytes('OE'), user]] as [Bytes, Bytes, Bytes][]) {
      if (!same(await hash(pass, is.slice(32, 40), salt, R > 5), is.slice(0, 32))) continue
      return decryptBare(await aesKey(await hash(pass, is.slice(40, 48), salt, R > 5)), ZERO, closed.slice(0, 32))
    }
    throw new PasswordError()
  }

  const size = V === 1 ? 5 : V === 4 ? 16 : number('Length', 40) / 8
  const again = (k: Bytes, n: number) => { for (let i = 0; R > 2 && i < 50; i++) k = md5(k.subarray(0, n)); return k }
  const steps = (key: Bytes, data: Bytes, order: number[]) => order.reduce((d, i) => rc4(key.map(b => b ^ i), d), data)
  const ORDER = R > 2 ? Array.from({ length: 20 }, (_, i) => i) : [0]
  const meta = how.lookup(N('EncryptMetadata'))
  const forUser = (pass: Bytes) => {
    const key = again(md5(pass, O.slice(0, 32), new Uint8Array(new Int32Array([number('P', 0)]).buffer), id,
      R > 3 && meta === PDFBool.False ? ascii('\xff\xff\xff\xff') : NONE), size).slice(0, size)
    const check = steps(key, R > 2 ? md5(FILL, id) : FILL, ORDER)
    return same(check, U.slice(0, check.length)) ? key : null
  }
  const pass = filled(ascii(password))
  const key = forUser(pass) ?? forUser(steps(again(md5(pass), 16).slice(0, size), O.slice(0, 32), [...ORDER].reverse()))
  if (!key) throw new PasswordError()
  return key
}

// ---- Everything in a file that is encrypted -----------------------------------
interface Way { text: (data: Uint8Array) => Promise<Bytes>; stream: (data: Uint8Array, of: PDFDict) => Promise<Uint8Array> }

/** Gives what is to stand in its place; arrays and dictionaries are changed as they are. */
async function through(o: PDFObject, way: Way): Promise<PDFObject> {
  if (o instanceof PDFString || o instanceof PDFHexString) return hexOf(await way.text(o.asBytes()))
  if (o instanceof PDFStream) {
    await through(o.dict, way)
    return PDFRawStream.of(o.dict, await way.stream(o instanceof PDFRawStream ? o.contents : o.getContents(), o.dict))
  }
  if (o instanceof PDFArray) {
    for (let i = 0; i < o.size(); i++) { const was = o.get(i), now = await through(was, way); if (now !== was) o.set(i, now) }
  } else if (o instanceof PDFDict) {
    // The bytes of a signature stay readable, says the standard
    const signature = o.has(N('ByteRange'))
    for (const [key, was] of o.entries()) {
      if (signature && key === N('Contents')) continue
      const now = await through(was, way)
      if (now !== was) o.set(key, now)
    }
  }
  return o
}

/** Closes a file with a password: AES-256, which every reader of the last ten years opens. */
export async function lock(bytes: Uint8Array, password: string): Promise<Bytes> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), { context } = doc
  const key = random(32), aes = await aesKey(key)
  const seal = async (data: Uint8Array) => { const iv = random(16); return join(iv, await encrypt(aes, iv, data)) }
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const now = await through(object, { text: seal, stream: seal })
    if (now !== object) context.assign(ref, now)
  }

  /** What a password is checked by, and the key of the file closed in it. */
  const closed = async (pass: Bytes, user: Bytes) => {
    const check = random(8), open = random(8)
    return [join(await hash(pass, check, user), check, open), await encryptBare(await hash(pass, open, user), ZERO, key)] as const
  }
  const [U, UE] = await closed(utf8(password), NONE)
  // Nothing is forbidden to whoever has the password, so nobody needs the owner's
  const [O, OE] = await closed(random(32), U)
  const ALL = -4
  const may = join(new Uint8Array(new Int32Array([ALL, -1]).buffer), ascii('Tadb'), random(4))

  const how = context.obj({
    Filter: 'Standard', V: 5, R: 6, Length: 256, P: ALL, StmF: 'StdCF', StrF: 'StdCF',
    CF: { StdCF: { Type: 'CryptFilter', CFM: 'AESV3', AuthEvent: 'DocOpen', Length: 32 } },
  }) as PDFDict
  for (const [name, value] of Object.entries({ U, UE, O, OE, Perms: await encryptBare(key, ZERO, may) })) how.set(N(name), hexOf(value))
  context.trailerInfo.Encrypt = context.register(how)
  const id = hexOf(random(16))
  context.trailerInfo.ID = context.obj([id, id])
  // Not in object streams, which would have to be encrypted after they are packed
  return await doc.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false }) as Bytes
}

const find = (bytes: Uint8Array, word: string, from = 0) => {
  const w = ascii(word)
  for (let at = bytes.indexOf(w[0], from); at >= 0; at = bytes.indexOf(w[0], at + 1)) if (w.every((b, i) => bytes[at + i] === b)) return at
  return -1
}
export const isLocked = (bytes: Uint8Array) => find(bytes, '/Encrypt') >= 0

const passwords = new WeakMap<Uint8Array, string>()
/** The password an open document was opened with. */
export const keepPassword = (bytes: Uint8Array, password: string) => { passwords.set(bytes, password) }
export const passwordOf = (bytes: Uint8Array | null | undefined) => (bytes && passwords.get(bytes)) || ''

const opened = new WeakMap<Uint8Array, Promise<Uint8Array>>()
/** The file as it would be had it never been closed. One that is not closed comes back as it is. */
export function unlock(bytes: Uint8Array, password = passwordOf(bytes)): Promise<Uint8Array> {
  let open = opened.get(bytes)
  if (!open) {
    open = isLocked(bytes) ? opening(bytes, password) : Promise.resolve(bytes)
    opened.set(bytes, open)
    open.catch(() => opened.delete(bytes))
  }
  return open
}

async function opening(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  // pdf-lib unpacks object streams while it reads, and these are still encrypted: they get
  // a name it does not know, and are unpacked below
  const hidden = bytes.slice()
  for (let at = find(hidden, '/ObjStm'); at >= 0; at = find(hidden, '/ObjStm', at)) hidden[at + 6] = 88
  const parser = PDFParser.forBytesWithOptions(hidden, 50)
  const { context } = parser as unknown as { context: PDFContext }, assign = context.assign.bind(context)
  // In the order of the file: what comes later replaces what came before
  const found: [PDFRef, PDFObject][] = []
  context.assign = (ref, o) => { found.push([ref, o]); assign(ref, o) }
  await parser.parseDocument()
  context.assign = assign

  const { Encrypt, ID } = context.trailerInfo, how = context.lookup(Encrypt)
  if (!(how instanceof PDFDict)) return bytes
  const ids = context.lookup(ID), first = ids instanceof PDFArray ? ids.lookup(0) : null
  const key = await keyOfFile(how, first instanceof PDFString || first instanceof PDFHexString ? first.asBytes() : NONE, password)

  const V = how.lookup(N('V')), filters = how.lookup(N('CF'))
  const method = (name: string) => {
    if (!(V instanceof PDFNumber) || V.asNumber() < 4) return 'V2'
    const filter = filters instanceof PDFDict ? filters.lookup(how.lookup(N(name)) as PDFName) : null
    const cfm = filter instanceof PDFDict ? filter.lookup(N('CFM')) : null
    return cfm instanceof PDFName ? cfm.decodeText() : 'None'
  }
  const forText = method('StrF'), forStreams = method('StmF'), whole = await aesKey(key.length === 32 ? key : new Uint8Array(32))
  const openMetadata = how.lookup(N('EncryptMetadata')) === PDFBool.False

  for (const [ref, object] of found) {
    if (ref === Encrypt) { context.delete(ref); continue }
    const { objectNumber: n, generationNumber: g } = ref
    const undo = async (data: Uint8Array, cfm: string): Promise<Bytes> => {
      if (cfm === 'None' || !data.length) return data as Bytes
      if (cfm === 'AESV3') return decrypt(whole, data)
      const own = md5(key, new Uint8Array([n, n >> 8, n >> 16, g, g >> 8]), cfm === 'AESV2' ? ascii('sAlT') : NONE).slice(0, Math.min(key.length + 5, 16))
      return cfm === 'AESV2' ? decrypt(await aesKey(own), data) : rc4(own, data)
    }
    const now = await through(object, {
      text: data => undo(data, forText),
      stream: async (data, of) => {
        const filter = of.lookup(N('Filter')), ownWay = (filter instanceof PDFArray ? filter.lookup(0) : filter) === N('Crypt')
        return ownWay || (openMetadata && of.lookup(N('Type')) === N('Metadata')) ? data : undo(data, forStreams)
      },
    })
    if (now instanceof PDFRawStream && now.dict.lookup(N('Type')) === N('ObjStX')) {
      context.delete(ref)
      await PDFObjectStreamParser.forStream(now).parseIntoContext()
    } else assign(ref, now)
  }
  context.trailerInfo.Encrypt = undefined
  return PDFStreamWriter.forContext(context, 50).serializeToBuffer()
}
