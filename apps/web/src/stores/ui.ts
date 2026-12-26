import { create } from 'zustand'
import type { Invite } from '@drgn/core/desktop'
import { initialInvite } from './route'

type Ui = {
  settings: boolean
  createRoom: boolean
  screenShare: boolean
  /** Room that needs a password or an encryption key before it can be joined. */
  joining: string | null
  /** The room a link was opened for (/app/<code>), until answered. */
  invite: Invite | null
  navOpen: boolean
}

export const useUi = create<Ui>()(() => ({
  settings: false,
  createRoom: false,
  screenShare: false,
  joining: null,
  invite: initialInvite,
  navOpen: false,
}))

export const openUi = (patch: Partial<Ui>) => useUi.setState(patch)
