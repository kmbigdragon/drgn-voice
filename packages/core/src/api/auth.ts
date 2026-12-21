// Account endpoints. Tokens live in httpOnly cookies the browser attaches by
// itself, so nothing here ever touches a token.

export type Account = { id: string; email: string; username: string; avatarUrl: string }

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

import { crossOrigin, httpUrl, languageHeader } from './endpoint'

async function call<T = Account>(method: string, path: string, body?: unknown): Promise<T | null> {
  const response = await fetch(httpUrl(`/api/auth/${path}`), {
    method,
    credentials: crossOrigin() ? 'include' : 'same-origin',
    headers: { ...languageHeader(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (response.status === 204) return null
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(response.status, data.code ?? 'unknown', data.message ?? response.statusText)
  return data as T
}

/** Creates the account and emails a code; signing in waits for verifyEmail. */
export const register = (email: string, username: string, password: string) =>
  call<{ email: string }>('POST', 'register', { email, username, password }) as Promise<{ email: string }>

/** Fails with code "email_unverified" until the email is verified; a fresh code is then on its way. */
export const login = (email: string, password: string) => call('POST', 'login', { email, password }) as Promise<Account>

export const verifyEmail = (email: string, code: string) => call('POST', 'verify', { email, code }) as Promise<Account>

export const resendCode = (email: string) => call('POST', 'verify/resend', { email })

export const logout = () => call('POST', 'logout')

/** Returns the signed-in account, renewing the access token when needed, or null. */
export async function restoreSession(): Promise<Account | null> {
  try {
    return await call('GET', 'me')
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
  }
  try {
    return await call('POST', 'refresh')
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export type PasswordRule = 'length' | 'lower' | 'upper' | 'digit' | 'symbol'

/** What the server requires of a password. Clients label each rule themselves. */
export const passwordRules: { id: PasswordRule; test: (value: string) => boolean }[] = [
  { id: 'length', test: (v) => [...v].length >= 8 },
  { id: 'lower', test: (v) => /\p{Ll}/u.test(v) },
  { id: 'upper', test: (v) => /\p{Lu}/u.test(v) },
  { id: 'digit', test: (v) => /\p{Nd}/u.test(v) },
  { id: 'symbol', test: (v) => /[^\p{L}\p{Nd}]/u.test(v) },
]
