// End-to-end encryption in the browser: frames are encrypted and decrypted in
// a worker, between the codec and the network (RTCRtpScriptTransform).

import type { FrameCrypto } from '@drgn/core/media/link'
import { FrameDecryptor, FrameEncryptor, type FrameKind } from '@drgn/core/media/e2ee'

export type TransformOptions = { role: 'encrypt' | 'decrypt'; kind: FrameKind; key: Uint8Array<ArrayBuffer> }

export const canEncrypt = () => 'RTCRtpScriptTransform' in globalThis

/** An encrypted room cannot be joined: its key is missing or wrong, or this browser lacks the feature. */
export class EncryptionError extends Error {
  readonly reason: 'key' | 'unsupported'

  constructor(reason: 'key' | 'unsupported') {
    super(reason)
    this.reason = reason
  }
}

/** Encrypts everything one room sends and receives, until closed. */
export class RoomCrypto implements FrameCrypto {
  private readonly key: Uint8Array<ArrayBuffer>
  private readonly worker = new Worker(new URL('./encryption-worker.ts', import.meta.url), { type: 'module' })

  constructor(key: Uint8Array<ArrayBuffer>) {
    this.key = key
  }

  encrypt(sender: RTCRtpSender, kind: FrameKind) {
    sender.transform = this.transform('encrypt', kind)
  }

  decrypt(receiver: RTCRtpReceiver, kind: FrameKind) {
    receiver.transform = this.transform('decrypt', kind)
  }

  /** For voices that take the tunnel, which look the same as those over WebRTC. */
  voiceEncryptor = () => new FrameEncryptor(this.key, 'audio')
  voiceDecryptor = () => new FrameDecryptor(this.key, 'audio')

  close() {
    this.worker.terminate()
  }

  private transform(role: TransformOptions['role'], kind: FrameKind) {
    return new RTCRtpScriptTransform(this.worker, { role, kind, key: this.key } satisfies TransformOptions)
  }
}
