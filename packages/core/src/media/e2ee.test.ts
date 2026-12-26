import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createRoomKey,
  escapeNal,
  firstSlice,
  formatRoomKey,
  FrameDecryptor,
  FrameEncryptor,
  isRoomKey,
  keyCheck,
  parseRoomKey,
  unescapeNal,
} from './e2ee.ts'

const bytes = (...values: number[]) => new Uint8Array(values)
const must = <T>(value: T | null): T => {
  assert.ok(value)
  return value
}
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((p) => [...p]))

const SPS = bytes(0, 0, 0, 1, 0x67, 0x64, 0, 0x34)
const PPS = bytes(0, 0, 0, 1, 0x68, 0xee, 0x3c, 0x80)
const slice = (payload: Uint8Array, start = bytes(0, 0, 0, 1)) => join(start, bytes(0x65, 0x88, 0x84), payload)

test('keys survive being put into a link', () => {
  for (let i = 0; i < 50; i++) {
    const key = createRoomKey()
    const text = formatRoomKey(key)
    assert.match(text, /^[A-Za-z0-9_-]{22}$/)
    assert.deepEqual(parseRoomKey(text), key)
  }
  assert.equal(parseRoomKey('too short'), null)
})

test('the check value recognises only its own key', async () => {
  const key = createRoomKey()
  const check = await keyCheck(key)
  assert.equal(await isRoomKey(key, check), true)
  assert.equal(await isRoomKey(createRoomKey(), check), false)
  assert.notDeepEqual(check, key)
})

test('audio frames come back, and only with the right key', async () => {
  const key = createRoomKey()
  const encryptor = new FrameEncryptor(key, 'audio')
  const decryptor = new FrameDecryptor(key, 'audio')
  for (const size of [1, 2, 80, 400]) {
    const frame = random(size)
    const sealed = must(await encryptor.encrypt(frame))
    assert.equal(sealed[0], frame[0])
    assert.deepEqual(await decryptor.decrypt(sealed), frame)
    assert.equal(await new FrameDecryptor(createRoomKey(), 'audio').decrypt(sealed), null)
  }
})

test('frames that are not encrypted, or were changed, are refused', async () => {
  const key = createRoomKey()
  const decryptor = new FrameDecryptor(key, 'audio')
  assert.equal(await decryptor.decrypt(random(100)), null)
  const sealed = must(await new FrameEncryptor(key, 'audio').encrypt(random(100)))
  for (const at of [0, 50, sealed.length - 2]) {
    const changed = sealed.slice()
    changed[at] ^= 1
    assert.equal(await decryptor.decrypt(changed), null, `byte ${at}`)
  }
})

test('no two tracks or frames are encrypted alike', async () => {
  const key = createRoomKey()
  const frame = random(60)
  const track = new FrameEncryptor(key, 'audio')
  const other = new FrameEncryptor(key, 'audio')
  const [a, b, c] = [must(await track.encrypt(frame)), must(await track.encrypt(frame)), must(await other.encrypt(frame))]
  assert.notDeepEqual(a, b)
  assert.notDeepEqual(a.subarray(0, 60), c.subarray(0, 60))
})

test('video keeps its unit structure and survives start codes being rewritten', async () => {
  const key = createRoomKey()
  const encryptor = new FrameEncryptor(key, 'video')
  const decryptor = new FrameDecryptor(key, 'video')
  for (const payload of [new Uint8Array(0), bytes(1), random(9), new Uint8Array(3000), random(50_000)]) {
    const frame = join(SPS, PPS, slice(payload, bytes(0, 0, 1)))
    const sealed = must(await encryptor.encrypt(frame))

    // Everything up to the slice is untouched, so the server still sees a keyframe.
    assert.deepEqual(sealed.subarray(0, 16), join(SPS, PPS))
    assert.equal(firstSlice(sealed), firstSlice(frame))
    // Past the slice header there is no start code a packetizer could split at.
    let zeros = 0
    for (const byte of sealed.subarray(firstSlice(sealed) + 1)) {
      assert.ok(!(zeros >= 2 && byte < 3), 'start code inside the encrypted part')
      zeros = byte === 0 ? zeros + 1 : 0
    }
    assert.notEqual(sealed.at(-1), 0)

    // Receivers put four-byte start codes in front of every unit.
    const at = firstSlice(sealed) - 3
    const rewritten = join(sealed.subarray(0, at), bytes(0), sealed.subarray(at))
    assert.deepEqual(await decryptor.decrypt(rewritten), join(SPS, PPS, slice(payload)))
  }
})

test('several slices per frame', async () => {
  const key = createRoomKey()
  const frame = join(slice(random(500)), slice(random(700)), slice(random(3)))
  const sealed = must(await new FrameEncryptor(key, 'video').encrypt(frame))
  assert.deepEqual(await new FrameDecryptor(key, 'video').decrypt(sealed), frame)
})

test('a frame without a slice is not sent', async () => {
  assert.equal(await new FrameEncryptor(createRoomKey(), 'video').encrypt(join(SPS, PPS)), null)
})

test('escaping round trips, whatever comes before', () => {
  for (const before of [bytes(), bytes(5), bytes(0), bytes(0, 0), bytes(7, 0, 0)]) {
    for (const data of [bytes(0, 0, 0, 0, 0), bytes(1, 2, 3), bytes(0, 0, 3, 0, 0, 1), bytes(3, 3, 3), random(500)]) {
      assert.deepEqual(unescapeNal(before, escapeNal(before, data)), data)
    }
  }
})
