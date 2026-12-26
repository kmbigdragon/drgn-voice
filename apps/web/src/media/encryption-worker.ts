import { FrameDecryptor, FrameEncryptor } from '@drgn/core/media/e2ee'
import type { TransformOptions } from './encryption'

type EncodedFrame = { data: ArrayBuffer }
type TransformEvent = Event & {
  transformer: { options: TransformOptions; readable: ReadableStream<EncodedFrame>; writable: WritableStream<EncodedFrame> }
}

addEventListener('rtctransform', (event) => {
  const { options, readable, writable } = (event as TransformEvent).transformer
  const { role, kind, key } = options
  let convert: (frame: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer> | null>
  if (role === 'encrypt') {
    const encryptor = new FrameEncryptor(key, kind)
    convert = (frame) => encryptor.encrypt(frame)
  } else {
    const decryptor = new FrameDecryptor(key, kind)
    convert = (frame) => decryptor.decrypt(frame)
  }
  const transform = new TransformStream<EncodedFrame, EncodedFrame>({
    async transform(frame, controller) {
      const data = await convert(new Uint8Array(frame.data))
      // What cannot be protected is not sent; what cannot be read is not played.
      if (!data) return
      frame.data = data.buffer
      controller.enqueue(frame)
    },
  })
  readable
    .pipeThrough(transform)
    .pipeTo(writable)
    // The connection closed.
    .catch(() => {})
})
