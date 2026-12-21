import { create } from 'zustand'

type Ui = {
  settings: boolean
  createRoom: boolean
  screenShare: boolean
  /** Room waiting for its password. */
  passwordFor: string | null
  navOpen: boolean
}

export const useUi = create<Ui>()(() => ({
  settings: false,
  createRoom: false,
  screenShare: false,
  passwordFor: null,
  navOpen: false,
}))

export const openUi = (patch: Partial<Ui>) => useUi.setState(patch)
