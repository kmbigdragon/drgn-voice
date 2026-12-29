import { create } from 'zustand'
import { gateway, RequestError, type GatewayStatus } from './api/gateway'
import * as auth from './api/auth'
import { ErrorCode, type Room } from './proto/voice_pb'

type SessionStore = {
  phase: 'loading' | 'signed-out' | 'ready'
  account: auth.Account | null
  status: GatewayStatus
  /** All rooms this user may see, oldest first. Hidden ones are among them once their code was looked up. */
  rooms: Room[]
  /** How far the server's clock is ahead of this one, in milliseconds. */
  serverAheadMs: number
  signedIn: (account: auth.Account) => void
  signOut: () => Promise<void>
  /** The login ended elsewhere, e.g. with the account. */
  signedOut: () => void
}

export const useSession = create<SessionStore>()((set, get) => ({
  phase: 'loading',
  account: null,
  status: 'offline',
  rooms: [],
  serverAheadMs: 0,
  signedIn: (account) => {
    set({ account, phase: 'ready' })
    gateway.start()
  },
  signOut: async () => {
    await auth.logout().catch(() => {})
    get().signedOut()
  },
  signedOut: () => {
    gateway.stop()
    set({ account: null, phase: 'signed-out', rooms: [] })
  },
}))

const sortRooms = (rooms: Room[]) => rooms.sort((a, b) => Number(a.createdAtMs - b.createdAtMs))

gateway.onStatus((status) => {
  useSession.setState({ status })
  if (status === 'signed-out') useSession.setState({ phase: 'signed-out', account: null, rooms: [] })
})

gateway.on('snapshot', ({ self, rooms, nowMs }) => {
  useSession.setState((s) => ({
    rooms: sortRooms([...rooms]),
    // Servers before 1.1.2 do not tell.
    serverAheadMs: nowMs ? Number(nowMs) - Date.now() : 0,
    account: self ? { email: '', twoStep: false, ...s.account, id: self.id, username: self.username, avatarUrl: self.avatarUrl } : s.account,
  }))
})

gateway.on('roomUpserted', ({ room }) => {
  if (!room) return
  useSession.setState((s) => ({ rooms: sortRooms([...s.rooms.filter((r) => r.id !== room.id), room]) }))
})

gateway.on('roomRemoved', ({ roomId }) => {
  useSession.setState((s) => ({ rooms: s.rooms.filter((r) => r.id !== roomId) }))
})

gateway.on('profileUpdated', ({ self }) => {
  useSession.setState((s) => ({
    account: s.account && self ? { ...s.account, username: self.username, avatarUrl: self.avatarUrl } : s.account,
  }))
})

/** The open room with a code, or null. Asks the server for the ones that are hidden. */
export async function findRoom(code: string): Promise<Room | null> {
  const listed = () => useSession.getState().rooms.find((r) => r.code === code) ?? null
  const room = listed()
  if (room) return room
  try {
    await gateway.request({ case: 'findRoom', value: { code } })
  } catch (error) {
    if (error instanceof RequestError && error.code === ErrorCode.ROOM_NOT_FOUND) return null
    throw error
  }
  // It was added to the list before the reply came.
  return listed()
}

let bootstrapped = false

/** Restores the login and connects. Only the first call does anything. */
export async function bootstrapSession() {
  if (bootstrapped) return
  bootstrapped = true
  try {
    const account = await auth.restoreSession()
    if (account) useSession.getState().signedIn(account)
    else useSession.setState({ phase: 'signed-out' })
  } catch {
    // Server unreachable: keep trying through the gateway's backoff.
    useSession.setState({ phase: 'ready' })
    gateway.start()
  }
}
