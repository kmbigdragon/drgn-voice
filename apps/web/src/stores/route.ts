// The page the address bar asks for. Only the room part of the address
// changes while the app runs (see features/rooms/roomUrl.ts); moving between
// the home page and the app is an ordinary page load, so a call is never left
// running behind a page that does not show it.

import { desktop } from '@drgn/core/desktop'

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

export const route: Route = initial()

export const roomPath = (code: string | null) => (code ? `/app/${code}` : '/app')

/** Full link to a room, for sharing. */
export const roomLink = (code: string) => `${location.origin}${roomPath(code)}`

/** Puts a room in the address bar without adding a history entry. */
export function showRoomInAddress(code: string | null) {
  const path = roomPath(code)
  if (location.pathname !== path) history.replaceState(null, '', path)
}

/**
 * Reads a room code from what someone typed or pasted: the code itself or a
 * room link. Returns null when there is no valid code in it.
 */
export function readRoomCode(input: string): string | null {
  const text = input.trim()
  if (ROOM_CODE.test(text)) return text
  try {
    const url = new URL(text)
    const parsed = parseRoute(url.pathname)
    return parsed.page === 'app' ? parsed.code : null
  } catch {
    return null
  }
}
