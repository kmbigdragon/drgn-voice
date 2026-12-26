// Room links: opened from another app, or pasted.

import { Linking } from 'react-native'
import { create } from 'zustand'
import { httpUrl } from '@drgn/core/api/endpoint'

/** The code in a room code, a web link (…/app/<code>) or an app link (drgn://join/<code>). */
export function readCode(input: string): string | null {
  const text = input.trim()
  if (/^[A-Za-z0-9]{6}$/.test(text)) return text
  return /^(?:https?:\/\/[^/]+\/app|drgn:\/\/join)\/([A-Za-z0-9]{6})\/?(?:[?#]|$)/i.exec(text)?.[1] ?? null
}

export const roomLink = (code: string) => httpUrl(`/app/${code}`)

/** The code of a link the app was opened with, until it is answered. */
export const useInvite = create<{ code: string | null }>()(() => ({ code: null }))

const open = (url: string | null | undefined) => {
  const code = url && readCode(url)
  if (code) useInvite.setState({ code })
}

Linking.addEventListener('url', ({ url }) => open(url))
void Linking.getInitialURL().then(open)
