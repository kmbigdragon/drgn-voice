// Where the server is. A page the server itself serves needs no setup; any
// other client (mobile, a desktop shell loading local files) calls setServer.

let base = ''
let language = ''

export function setServer(url: string) {
  base = url.replace(/\/+$/, '')
}

/**
 * The interface language, sent as Accept-Language so the server writes
 * emails in it. Empty leaves the browser's own header.
 */
export function setLanguage(tag: string) {
  language = tag
}

export const languageHeader = (): Record<string, string> => (language ? { 'Accept-Language': language } : {})

/** Whether requests go to another origin, which needs explicit credentials. */
export const crossOrigin = () => base !== ''

export function httpUrl(path: string) {
  return base + path
}

/** Resolves a URL the server handed out, such as an avatar: its own paths are relative. */
export function serverUrl(url: string) {
  return url.startsWith('/') ? base + url : url
}

export function wsUrl(path: string) {
  const origin = base || `${location.protocol}//${location.host}`
  return origin.replace(/^http/, 'ws') + path
}
