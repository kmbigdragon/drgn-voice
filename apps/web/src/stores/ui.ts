import { create } from 'zustand'
import { route } from './route'

type Ui = {
  settings: boolean
  createRoom: boolean
  screenShare: boolean
  /** Room waiting for its password. */
  passwordFor: string | null
  /** Code of a room the page was opened for (/app/<code>), until answered. */
  invite: string | null
  navOpen: boolean
}

export const useUi = create<Ui>()(() => ({
  settings: false,
  createRoom: false,
  screenShare: false,
  passwordFor: null,
  invite: route.page === 'app' ? route.code : null,
  navOpen: false,
}))

export const openUi = (patch: Partial<Ui>) => useUi.setState(patch)
