// Android only: a foreground service that keeps the microphone while the app is
// in the background. iOS does that by itself with the "audio" background mode.

import { requireOptionalNativeModule } from 'expo'

type CallService = {
  start(title: string, text: string): Promise<void>
  stop(): Promise<void>
}

const native = requireOptionalNativeModule<CallService>('CallService')

export const startCallService = (title: string, text: string) => native?.start(title, text).catch(() => {})
export const stopCallService = () => native?.stop().catch(() => {})
