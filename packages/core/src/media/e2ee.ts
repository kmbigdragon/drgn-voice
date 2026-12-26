// End-to-end encryption of audio and video frames. Every frame is encrypted
// with AES-GCM on the sender's device and decrypted on the viewers'; the
// server forwards packets it cannot read.
//
// The room key is made by whoever creates the room and travels in the part of
// the invite link after "#", which browsers never send to a server. Each
// sending track uses its own key, derived from the room key and a random id
// that is sent along, so no two tracks ever share a key and a nonce can be a
// plain counter.
//
// A few bytes stay readable: the first byte of an Opus packet, and the headers
// up to the first bytes of the first slice of an H.264 frame. The server needs
// those to tell keyframes apart. Everything that describes sound or picture is
// encrypted.

const KEY_BYTES = 16
const ID_BYTES = 8
const TAG_BYTES = 16
/** Slice bytes after the NAL header left readable; receivers parse them. */
const SLICE_CLEAR = 4
// After the ciphertext: key id, frame counter, and how many slice bytes are clear.
const TRAILER_BYTES = ID_BYTES + 4 + 1

const text = new TextEncoder()

export const createRoomKey = () => crypto.getRandomValues(new Uint8Array(KEY_BYTES))

/** A key as text for links: 22 characters of base64url. */
export function formatRoomKey(key: Uint8Array): string {
  return btoa(String.fromCharCode(...key)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export function parseRoomKey(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(value)) return null
  const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

const importRoomKey = (key: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveKey', 'deriveBits'])

const hkdf = (purpose: string, id: Uint8Array<ArrayBuffer>) => ({ name: 'HKDF', hash: 'SHA-256', salt: id, info: text.encode(purpose) })

/** Tells the right key from a wrong one, without giving it away: the server stores this. */
export async function keyCheck(key: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const bits = await crypto.subtle.deriveBits(hkdf('drgn-voice check', new Uint8Array()), await importRoomKey(key), 128)
  return new Uint8Array(bits)
}

export async function isRoomKey(key: Uint8Array<ArrayBuffer>, check: Uint8Array): Promise<boolean> {
  const expected = await keyCheck(key)
  return expected.length === check.length && expected.every((byte, i) => byte === check[i])
}

const trackKey = async (room: Promise<CryptoKey>, id: Uint8Array<ArrayBuffer>, usage: 'encrypt' | 'decrypt') =>
  crypto.subtle.deriveKey(hkdf('drgn-voice frame', id), await room, { name: 'AES-GCM', length: 128 }, false, [usage])

function nonce(counter: number) {
  const iv = new Uint8Array(12)
  new DataView(iv.buffer).setUint32(8, counter)
  return iv
}

export type FrameKind = 'audio' | 'video'

/** Position of the first slice's NAL header in an H.264 frame, or -1. */
export function firstSlice(frame: Uint8Array): number {
  for (let i = 0; i + 3 < frame.length; i++) {
    if (frame[i] !== 0 || frame[i + 1] !== 0 || frame[i + 2] !== 1) continue
    const type = frame[i + 3] & 0x1f
    if (type >= 1 && type <= 5) return i + 3
    i += 2
  }
  return -1
}

/**
 * H.264 marks the start of a unit with 00 00 01, which encrypted data contains
 * by chance. As the codec itself does, a 03 is put into every such sequence.
 * `before` is the clear data in front, whose last bytes count too.
 */
export function escapeNal(before: Uint8Array, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + (data.length >> 1) + 1)
  let zeros = trailingZeros(before)
  let n = 0
  for (const byte of data) {
    if (zeros >= 2 && byte <= 3) {
      out[n++] = 3
      zeros = 0
    }
    out[n++] = byte
    zeros = byte === 0 ? zeros + 1 : 0
  }
  return out.slice(0, n)
}

export function unescapeNal(before: Uint8Array, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length)
  let zeros = trailingZeros(before)
  let n = 0
  for (const byte of data) {
    if (zeros >= 2 && byte === 3) {
      zeros = 0
      continue
    }
    out[n++] = byte
    zeros = byte === 0 ? zeros + 1 : 0
  }
  return out.slice(0, n)
}

function trailingZeros(data: Uint8Array): number {
  let zeros = 0
  while (zeros < 2 && zeros < data.length && data[data.length - 1 - zeros] === 0) zeros++
  return zeros
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** Encrypts the frames of one track. */
export class FrameEncryptor {
  private readonly id = crypto.getRandomValues(new Uint8Array(ID_BYTES))
  private readonly key: Promise<CryptoKey>
  private readonly kind: FrameKind
  private counter = 0

  constructor(roomKey: Uint8Array<ArrayBuffer>, kind: FrameKind) {
    this.kind = kind
    this.key = trackKey(importRoomKey(roomKey), this.id, 'encrypt')
  }

  /** Null when the frame cannot be protected; it must not be sent then. */
  async encrypt(frame: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
    if (frame.length === 0) return frame
    let split = 1
    let clearSlice = 0
    if (this.kind === 'video') {
      const slice = firstSlice(frame)
      if (slice < 0) return null
      split = Math.min(slice + 1 + SLICE_CLEAR, frame.length)
      clearSlice = split - slice - 1
    }
    const head = frame.subarray(0, split)
    const counter = this.counter++
    const body = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce(counter), additionalData: this.authenticated(head, clearSlice) },
      await this.key,
      frame.subarray(split),
    )
    const trailer = new Uint8Array(TRAILER_BYTES)
    trailer.set(this.id)
    new DataView(trailer.buffer).setUint32(ID_BYTES, counter)
    // Never zero: trailing zeros are not part of an H.264 unit.
    trailer[TRAILER_BYTES - 1] = 0x80 | clearSlice
    const sealed = concat(new Uint8Array(body), trailer)
    return concat(head, this.kind === 'video' ? escapeNal(head, sealed) : sealed)
  }

  private authenticated(head: Uint8Array, clearSlice: number) {
    return authenticatedPart(this.kind, head, clearSlice)
  }
}

/** Headers in front of the first slice are rewritten on the way, so only the slice's own bytes count. */
function authenticatedPart(kind: FrameKind, head: Uint8Array, clearSlice: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(kind === 'audio' ? head : head.subarray(head.length - clearSlice - 1))
}

/** Decrypts the frames of one receiving track, whoever is sending on it. */
export class FrameDecryptor {
  private readonly room: Promise<CryptoKey>
  private readonly kind: FrameKind
  private keys = new Map<string, Promise<CryptoKey>>()

  constructor(roomKey: Uint8Array<ArrayBuffer>, kind: FrameKind) {
    this.kind = kind
    this.room = importRoomKey(roomKey)
  }

  /** Null when the frame was not encrypted with this room's key; it must not be played then. */
  async decrypt(frame: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
    if (frame.length === 0) return frame
    let header = 0
    if (this.kind === 'video') {
      header = firstSlice(frame)
      if (header < 0) return null
    }
    // The last byte is never escaped, and says how much is clear.
    const clearSlice = this.kind === 'video' ? frame[frame.length - 1] & 0x7f : 0
    if (clearSlice > SLICE_CLEAR) return null
    const split = header + 1 + clearSlice
    const head = frame.subarray(0, split)
    const sealed = this.kind === 'video' ? unescapeNal(head, frame.subarray(split)) : frame.subarray(split)
    if (sealed.length < TAG_BYTES + TRAILER_BYTES) return null
    const trailer = sealed.slice(sealed.length - TRAILER_BYTES)
    try {
      const body = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: nonce(new DataView(trailer.buffer).getUint32(ID_BYTES)),
          additionalData: authenticatedPart(this.kind, head, clearSlice),
        },
        await this.keyOf(trailer.slice(0, ID_BYTES)),
        sealed.subarray(0, sealed.length - TRAILER_BYTES),
      )
      return concat(head, new Uint8Array(body))
    } catch {
      return null
    }
  }

  private keyOf(id: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
    const name = id.join()
    let key = this.keys.get(name)
    if (!key) {
      // One entry per track that was ever sent here; bounded against garbage.
      if (this.keys.size >= 64) this.keys.clear()
      this.keys.set(name, (key = trackKey(this.room, id, 'decrypt')))
    }
    return key
  }
}
