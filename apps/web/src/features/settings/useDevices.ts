import { useEffect, useState } from 'react'
import { useT } from '../../i18n'

export type DeviceOption = { value: string; label: string }

/** Devices of a kind, refreshed when something is plugged in or out. */
export function useDevices(kind: MediaDeviceKind): DeviceOption[] {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const T = useT()
  useEffect(() => {
    const load = async () => {
      const all = await navigator.mediaDevices.enumerateDevices()
      setDevices(all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'))
    }
    void load()
    navigator.mediaDevices.addEventListener('devicechange', load)
    return () => navigator.mediaDevices.removeEventListener('devicechange', load)
  }, [kind])
  // Labelled at render time, so a language change relabels the list.
  return [
    { value: '', label: T.settings.defaultDevice },
    ...devices.map((d, i) => ({ value: d.deviceId, label: d.label || T.settings.device(i + 1) })),
  ]
}
