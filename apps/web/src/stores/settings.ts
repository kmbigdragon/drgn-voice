import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CameraOptions, ScreenOptions } from '@drgn/core/media/layers'
import type { CodecChoice } from '@drgn/core/media/codecs'
import type { NoiseSuppression } from '../media/microphone'

export type InputMode = 'voice' | 'ptt'

export type Settings = {
  inputDevice: string
  outputDevice: string
  noiseSuppression: NoiseSuppression
  echoCancellation: boolean
  autoGainControl: boolean
  inputMode: InputMode
  /** KeyboardEvent.code of the push-to-talk key, or Mouse3/Mouse4/Mouse5. */
  pttKey: string
  /** dBFS level above which voice activity opens the microphone. */
  voiceThreshold: number
  camera: CameraOptions
  screen: ScreenOptions
  /** Show your own screen share on your stage. Off by default to save GPU. */
  screenPreview: boolean
  codec: CodecChoice
  /** Per-user playback volume, 0 to 1. */
  volumes: Record<string, number>
}

export const defaultSettings: Settings = {
  inputDevice: '',
  outputDevice: '',
  noiseSuppression: 'rnnoise',
  echoCancellation: true,
  autoGainControl: true,
  inputMode: 'voice',
  pttKey: 'KeyV',
  voiceThreshold: -60,
  camera: { deviceId: '', resolution: 1080, fps: 30 },
  screen: { resolution: 1440, fps: 60, content: 'motion', audio: true },
  screenPreview: false,
  codec: 'auto',
  volumes: {},
}

type SettingsStore = Settings & {
  update: (patch: Partial<Settings>) => void
  setVolume: (userId: string, volume: number) => void
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...defaultSettings,
      update: (patch) => set(patch),
      setVolume: (userId, volume) => set((s) => ({ volumes: { ...s.volumes, [userId]: volume } })),
    }),
    { name: 'drgn-voice-settings', version: 1 },
  ),
)

/**
 * Name of a mouse button usable for push-to-talk (middle, back, forward),
 * numbered as the desktop app's input hook numbers them; null for others.
 */
export function mouseCode(button: number): string | null {
  return ({ 1: 'Mouse3', 3: 'Mouse4', 4: 'Mouse5' } as Record<number, string>)[button] ?? null
}

/** Readable name of a KeyboardEvent.code, e.g. "KeyV" -> "V". */
export function keyLabel(code: string): string {
  if (code.startsWith('Mouse')) return `Chuột ${code.slice(5)}`
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  const names: Record<string, string> = {
    Space: 'Space', Backquote: '`', CapsLock: 'Caps Lock', ShiftLeft: 'Shift trái', ShiftRight: 'Shift phải',
    ControlLeft: 'Ctrl trái', ControlRight: 'Ctrl phải', AltLeft: 'Alt trái', AltRight: 'Alt phải',
  }
  return names[code] ?? code
}
