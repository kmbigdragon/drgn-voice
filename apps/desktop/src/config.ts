// Small JSON settings file in the user's app data folder.

import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { GpuMode } from '@drgn/core/desktop'

export type Bounds = { x?: number; y?: number; width: number; height: number; maximized: boolean }

export type Config = {
  bounds?: Bounds
  gpu?: GpuMode
}

const file = () => path.join(app.getPath('userData'), 'config.json')

export function loadConfig(): Config {
  try {
    const data = JSON.parse(readFileSync(file(), 'utf8')) as Config
    return typeof data === 'object' && data ? data : {}
  } catch {
    return {}
  }
}

export function saveConfig(config: Config) {
  const target = file()
  mkdirSync(path.dirname(target), { recursive: true })
  // Write then rename, so a crash never leaves half a file behind.
  writeFileSync(`${target}.tmp`, JSON.stringify(config, null, 2))
  renameSync(`${target}.tmp`, target)
}
