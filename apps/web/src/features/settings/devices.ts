// Names a signed-in device from its User-Agent header.

const APPS: [RegExp, string][] = [
  [/\bEdgA?\//, 'Edge'],
  [/\bOPR\//, 'Opera'],
  [/\bFirefox\//, 'Firefox'],
  [/\bFxiOS\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bSafari\//, 'Safari'],
]

const SYSTEMS: [RegExp, string][] = [
  [/\bAndroid\b/, 'Android'],
  [/\b(?:iPhone|iPad)\b/, 'iOS'],
  [/\bWindows\b/, 'Windows'],
  [/\bMac OS X\b/, 'macOS'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bLinux\b/, 'Linux'],
]

const find = (list: [RegExp, string][], agent: string) => list.find(([pattern]) => pattern.test(agent))?.[1]

export type Device = {
  /** Null for the drgn voice app itself. */
  app: string | null
  system: string
  mobile: boolean
}

export function describeDevice(agent: string): Device | null {
  const own = /\bElectron\/|\bdrgn-voice\b/i.test(agent)
  const app = own ? null : find(APPS, agent)
  const system = find(SYSTEMS, agent)
  if (app === undefined || !system) return null
  return { app, system, mobile: system === 'Android' || system === 'iOS' }
}
