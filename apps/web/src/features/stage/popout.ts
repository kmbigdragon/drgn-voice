// Videos playing in windows of their own. The windows belong to this page:
// they show parts of the same React tree and close together with it.

import { notifications } from '@mantine/notifications'
import { create } from 'zustand'
import { t } from '../../i18n'

/** Open windows by tile key. */
export const usePopOuts = create<{ windows: Record<string, Window> }>()(() => ({ windows: {} }))

function copyStyles(target: Document) {
  for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
    const copy = target.importNode(node, true)
    if (copy instanceof HTMLLinkElement || copy.nodeName === 'LINK') {
      copy.setAttribute('href', (node as HTMLLinkElement).href)
    }
    target.head.append(copy)
  }
  for (const { name, value } of document.documentElement.attributes) target.documentElement.setAttribute(name, value)
  target.body.style.cssText = 'margin:0;background:#000;overflow:hidden'
}

/** Moves a video to its own window. Call from a click handler. */
export function popOut(key: string, title: string) {
  const open = usePopOuts.getState().windows[key]
  if (open && !open.closed) return open.focus()
  const popup = window.open('', '', 'popup,width=1280,height=720')
  if (!popup) {
    notifications.show({ color: 'yellow', message: t().stage.popupBlocked })
    return
  }
  popup.document.title = title
  copyStyles(popup.document)
  popup.addEventListener('pagehide', () => forget(key))
  usePopOuts.setState((s) => ({ windows: { ...s.windows, [key]: popup } }))
}

function forget(key: string) {
  usePopOuts.setState((s) => ({ windows: Object.fromEntries(Object.entries(s.windows).filter(([k]) => k !== key)) }))
}

export function closePopOut(key: string) {
  const popup = usePopOuts.getState().windows[key]
  forget(key)
  popup?.close()
}

window.addEventListener('pagehide', () => {
  for (const popup of Object.values(usePopOuts.getState().windows)) popup.close()
})
