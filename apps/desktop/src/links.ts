// drgn://join/<code>#k=<key> links, which the website's invite page opens to
// bring people into a room in this app. Anyone can put such a link anywhere, so
// nothing but a room code and a key in the exact expected form gets through;
// the page still asks before it joins.

import type { Invite } from '@drgn/core/desktop'

export const SCHEME = 'drgn'

const LINK = /^drgn:\/\/join\/([a-z0-9]{6})\/?(?:#k=([\w-]{22}))?$/i

export function parseLink(link: string): Invite | null {
  const match = LINK.exec(link)
  return match && { code: match[1], key: match[2] ?? null }
}

/** Windows and Linux pass the link as a command line argument. */
export function inviteIn(argv: readonly string[]): Invite | null {
  for (const argument of argv) {
    const invite = parseLink(argument)
    if (invite) return invite
  }
  return null
}
