// Desktop downloads, always the newest release on GitHub.
//
// GitHub redirects /releases/latest/download/<file> to that file in the most
// recent release, so these links never need updating as long as every release
// names its files the same way (see apps/desktop/electron-builder.yml and
// .github/workflows/release.yml). The version shown next to them is fetched
// separately and is purely informative.

import { useEffect, useState } from 'react'

/** owner/name of the repository whose releases carry the desktop builds. */
export const REPO: string = import.meta.env.VITE_RELEASES_REPO || 'kmbigdragon/drgn-voice'
export const API_REPO: string = import.meta.env.VITE_API_REPO || 'kmbigdragon/drgn-voice-api'

export const repoUrl = (repo: string) => `https://github.com/${repo}`
export const releasesUrl = `${repoUrl(REPO)}/releases`

export type Platform = 'windows' | 'macArm' | 'macIntel' | 'deb' | 'rpm' | 'arch'

export const assets: Record<Platform, string> = {
  windows: 'drgn-voice-setup.exe',
  macArm: 'drgn-voice-mac-arm64.dmg',
  macIntel: 'drgn-voice-mac-x64.dmg',
  deb: 'drgn-voice-linux.deb',
  rpm: 'drgn-voice-linux.rpm',
  arch: 'drgn-voice-linux.pacman',
}

export const downloadUrl = (platform: Platform) => `${releasesUrl}/latest/download/${assets[platform]}`

/**
 * The visitor's desktop platform, or null on phones and unknown systems.
 * Browsers do not reveal a Mac's processor reliably; Apple silicon is the
 * default, Intel is one click away. On Linux the distribution shows only in
 * some user agents (Firefox on Ubuntu or Fedora, for example); Debian and
 * Ubuntu packages are the default.
 */
export function detectPlatform(): Platform | null {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }
  if (nav.userAgentData?.mobile) return null
  const hint = (nav.userAgentData?.platform || navigator.platform || navigator.userAgent).toLowerCase()
  if (/android|iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase())) return null
  if (hint.includes('win')) return 'windows'
  if (hint.includes('mac')) return 'macArm'
  if (hint.includes('linux') || hint.includes('x11')) return linuxFamily(navigator.userAgent.toLowerCase())
  return null
}

function linuxFamily(agent: string): Platform {
  if (/fedora|red ?hat|centos|rocky|alma|suse/.test(agent)) return 'rpm'
  if (/\b(arch|manjaro|endeavouros)\b/.test(agent)) return 'arch'
  return 'deb'
}

export type LatestRelease = { state: 'loading' } | { state: 'ready'; version: string; url: string } | { state: 'none' }

const CACHE_KEY = 'drgn-voice-latest-release'
const CACHE_TTL = 10 * 60 * 1000

/** Tag of the newest release, cached for a few minutes (GitHub rate-limits anonymous calls). */
function cachedRelease(): LatestRelease | null {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null') as { at: number; value: LatestRelease } | null
    return cached && Date.now() - cached.at < CACHE_TTL ? cached.value : null
  } catch {
    return null
  }
}

export function useLatestRelease(): LatestRelease {
  const [release, setRelease] = useState<LatestRelease>(() => cachedRelease() ?? { state: 'loading' })
  const fresh = release.state !== 'loading'
  useEffect(() => {
    if (fresh) return
    const controller = new AbortController()
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    })
      .then(async (response) => {
        const value: LatestRelease = response.ok
          ? await response.json().then((data: { tag_name?: string; html_url?: string }) =>
              data.tag_name ? { state: 'ready', version: data.tag_name, url: data.html_url ?? releasesUrl } : { state: 'none' },
            )
          : { state: 'none' }
        setRelease(value)
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), value }))
        } catch {
          // storage full or blocked
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setRelease({ state: 'none' })
      })
    return () => controller.abort()
  }, [fresh])
  return release
}
