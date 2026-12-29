import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { CameraOptions, ScreenOptions } from '@drgn/core/media/layers'
import type { CodecChoice } from '@drgn/core/media/codecs'
import type { Messages } from '../i18n/en'
import type { Background } from '../media/background'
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
  /** Shortcuts like "Ctrl+Shift+KeyM", see shortcutOf(); empty for none. */
  muteKey: string
  deafenKey: string
  /** dBFS level above which voice activity opens the microphone. */
  voiceThreshold: number
  camera: CameraOptions
  screen: ScreenOptions
  /** Show your own screen share on your stage. Off by default to save GPU. */
  screenPreview: boolean
  codec: CodecChoice
  /** Desktop app on Windows: capture whole screens outside the browser engine. */
  nativeCapture: boolean
  /** Receive screen shares without pressing Watch first. */
  autoWatch: boolean
  background: Background
  /** Sounds for people joining and leaving, muting and so on. */
  sounds: boolean
  /** Per-user playback volume: 1 as it comes, up to MAX_VOLUME. */
  volumes: Record<string, number>
  /** Same, for the sound of what they share. */
  streamVolumes: Record<string, number>
}

export const defaultSettings: Settings = {
  inputDevice: '',
  outputDevice: '',
  noiseSuppression: 'rnnoise',
  echoCancellation: true,
  autoGainControl: true,
  inputMode: 'voice',
  pttKey: 'KeyV',
  muteKey: 'Ctrl+Shift+KeyM',
  deafenKey: 'Ctrl+Shift+KeyD',
  voiceThreshold: -60,
  camera: { deviceId: '', resolution: 1080, fps: 30 },
  screen: { resolution: 1440, fps: 60, content: 'motion', audio: true },
  screenPreview: false,
  codec: 'auto',
  nativeCapture: true,
  autoWatch: false,
  background: 'none',
  sounds: true,
  volumes: {},
  streamVolumes: {},
}

type SettingsStore = Settings & {
  update: (patch: Partial<Settings>) => void
  setVolume: (userId: string, volume: number) => void
  setStreamVolume: (userId: string, volume: number) => void
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...defaultSettings,
      update: (patch) => set(patch),
      setVolume: (userId, volume) => set((s) => ({ volumes: { ...s.volumes, [userId]: volume } })),
      setStreamVolume: (userId, volume) => set((s) => ({ streamVolumes: { ...s.streamVolumes, [userId]: volume } })),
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

/**
 * Readable name of a KeyboardEvent.code, e.g. "KeyV" -> "V". Takes the
 * strings from useT() so a language change re-renders the label.
 */
export function keyLabel(code: string, m: Messages): string {
  if (code.startsWith('Mouse')) return m.keys.mouse(code.slice(5))
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  const names: Record<string, string> = { Space: 'Space', Backquote: '`', CapsLock: 'Caps Lock', ...m.keys.names }
  return names[code] ?? code
}

const MODIFIER_KEYS = /^(Control|Shift|Alt|Meta)(Left|Right)$/

export const isModifierKey = (code: string) => MODIFIER_KEYS.test(code)

/** A key press as stored in muteKey and deafenKey: its modifiers in a fixed order, then the code. */
export function shortcutOf(e: KeyboardEvent): string {
  const modifiers = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta']
  return [...modifiers.filter(Boolean), e.code].join('+')
}

export const shortcutLabel = (shortcut: string, m: Messages) =>
  shortcut
    .split('+')
    .map((part, i, all) => (i < all.length - 1 ? part : keyLabel(part, m)))
    .join(' + ')
