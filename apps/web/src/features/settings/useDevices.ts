import { useEffect, useState } from 'react'

export type DeviceOption = { value: string; label: string }

/** Devices of a kind, refreshed when something is plugged in or out. */
export function useDevices(kind: MediaDeviceKind): DeviceOption[] {
  const [devices, setDevices] = useState<DeviceOption[]>([])
  useEffect(() => {
    const load = async () => {
      const all = await navigator.mediaDevices.enumerateDevices()
      const list = all
        .filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d, i) => ({ value: d.deviceId, label: d.label || `Thiết bị ${i + 1}` }))
      setDevices([{ value: '', label: 'Mặc định của hệ thống' }, ...list])
    }
    void load()
    navigator.mediaDevices.addEventListener('devicechange', load)
    return () => navigator.mediaDevices.removeEventListener('devicechange', load)
  }, [kind])
  return devices
}
