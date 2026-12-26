// The page the address bar asks for. Only the room part of the address
// changes while the app runs (see features/rooms/roomUrl.ts); moving between
// the home page and the app is an ordinary page load, so a call is never left
// running behind a page that does not show it.

import { desktop, type Invite } from '@drgn/core/desktop'
import { parseRoomKey } from '@drgn/core/media/e2ee'

export type Route = { page: 'home' } | { page: 'app'; code: string | null }

/** Room codes: 6 characters of [A-Za-z0-9], case-sensitive. */
export const ROOM_CODE = /^[A-Za-z0-9]{6}$/

export function parseRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean)
  if (parts[0] !== 'app') return { page: 'home' }
  const code = parts[1] && ROOM_CODE.test(parts[1]) ? parts[1] : null
  return { page: 'app', code }
}

function initial(): Route {
  const route = parseRoute(location.pathname)
  // The desktop app is the app: it skips the home page.
  if (route.page === 'home' && desktop()) {
    history.replaceState(null, '', '/app')
    return { page: 'app', code: null }
  }
  return route
}

/** The encryption key in a link: "#k=<key>". Browsers never send this part to the server. */
function keyOf(hash: string): string | null {
  const key = new URLSearchParams(hash.replace(/^#/, '')).get('k')
  return key && parseRoomKey(key) ? key : null
}

export const route: Route = initial()

/** The room this page was opened for. */
export const initialInvite: Invite | null =
  route.page === 'app' && route.code ? { code: route.code, key: keyOf(location.hash) } : null

export const roomPath = (code: string | null) => (code ? `/app/${code}` : '/app')

const fragment = (key: string | null) => (key ? `#k=${key}` : '')

/** Full link to a room, for sharing. */
export const roomLink = ({ code, key }: Invite) => `${location.origin}${roomPath(code)}${fragment(key)}`

/** The same, opening the desktop app. */
export const desktopLink = ({ code, key }: Invite) => `drgn://join/${code}${fragment(key)}`

/** Puts a room in the address bar without adding a history entry. */
export function showRoomInAddress(invite: Invite | null) {
  const path = roomPath(invite?.code ?? null) + fragment(invite?.key ?? null)
  if (location.pathname + location.hash !== path) history.replaceState(null, '', path)
}

/**
 * Reads what someone typed or pasted: a room code or a room link. Returns
 * null when there is no valid code in it.
 */
export function readInvite(input: string): Invite | null {
  const text = input.trim()
  if (ROOM_CODE.test(text)) return { code: text, key: null }
  try {
    const url = new URL(text)
    const desktopCode = /^drgn:\/\/join\/([A-Za-z0-9]{6})\/?(?:[?#]|$)/i.exec(text)?.[1]
    const parsed = parseRoute(url.pathname)
    const code = desktopCode ?? (parsed.page === 'app' ? parsed.code : null)
    return code ? { code, key: keyOf(url.hash) } : null
  } catch {
    return null
  }
}
