// Account endpoints. Tokens live in httpOnly cookies the browser attaches by
// itself, so nothing here ever touches a token.

export type Account = {
  id: string
  email: string
  username: string
  avatarUrl: string
  /** Signing in also takes a code from an authenticator app. */
  twoStep: boolean
}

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

/** Renews the access token. Null when the login has ended. */
async function refresh(): Promise<Account | null> {
  try {
    return await call('POST', 'refresh')
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

/** A request that needs a login. The access token may have expired since the last one. */
async function signedInCall<T>(method: string, path: string, body?: unknown): Promise<T | null> {
  try {
    return await call<T>(method, path, body)
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'unauthenticated' || !(await refresh())) throw error
    return call<T>(method, path, body)
  }
}

/** Creates the account and emails a code; signing in waits for verifyEmail. */
export const register = (email: string, username: string, password: string) =>
  call<{ email: string }>('POST', 'register', { email, username, password }) as Promise<{ email: string }>

/**
 * Fails with code "email_unverified" until the email is verified; a fresh code
 * is then on its way. Fails with "totp_required" when the account has two-step
 * sign-in: ask for the code and call again with it.
 */
export const login = (email: string, password: string, totp = '') =>
  call('POST', 'login', { email, password, totp }) as Promise<Account>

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
  return refresh()
}

/** Whether signing in failed only for want of the two-step code. */
export const needsTwoStep = (error: unknown) => error instanceof ApiError && error.code === 'totp_required'

/** Emails a reset code, if the address has an account. Says nothing either way. */
export const forgotPassword = (email: string) => call('POST', 'password/forgot', { email })

/** Sets a new password with an emailed code and signs in. May fail with "totp_required", like login. */
export const resetPassword = (email: string, code: string, newPassword: string, totp = '') =>
  call('POST', 'password/reset', { email, code, newPassword, totp }) as Promise<Account>

/** Changes the password and signs every other device out. */
export const changePassword = (password: string, newPassword: string) =>
  signedInCall('POST', 'password', { password, newPassword })

/** Emails a code to the new address; confirmEmail completes the change. */
export const changeEmail = (password: string, email: string) =>
  signedInCall<{ email: string }>('POST', 'email', { password, email }) as Promise<{ email: string }>

export const confirmEmail = (code: string) => signedInCall<Account>('POST', 'email/confirm', { code }) as Promise<Account>

/** A device that is signed in. */
export type LoginSession = {
  id: string
  userAgent: string
  ip: string
  createdAt: string
  lastUsedAt: string
  /** The one asking. */
  current: boolean
}

export const listSessions = () => signedInCall<LoginSession[]>('GET', 'sessions') as Promise<LoginSession[]>
export const endSession = (id: string) => signedInCall('DELETE', `sessions/${encodeURIComponent(id)}`)
export const endOtherSessions = () => signedInCall('DELETE', 'sessions')

/** Starts setting up two-step sign-in. `url` is what the QR code for authenticator apps contains. */
export const setupTwoStep = (password: string) =>
  signedInCall<{ secret: string; url: string }>('POST', 'totp/setup', { password }) as Promise<{ secret: string; url: string }>

/** Completes the setup with a code from the app. Returns recovery codes, shown only once. */
export const enableTwoStep = async (totp: string) =>
  ((await signedInCall<{ recoveryCodes: string[] }>('POST', 'totp/enable', { totp })) as { recoveryCodes: string[] }).recoveryCodes

export const disableTwoStep = (password: string, totp: string) => signedInCall('POST', 'totp/disable', { password, totp })

/** Deletes the account for good. */
export const deleteAccount = (password: string, totp: string) => signedInCall('POST', 'account/delete', { password, totp })

export type PasswordRule = 'length' | 'lower' | 'upper' | 'digit' | 'symbol'

/** What the server requires of a password. Clients label each rule themselves. */
export const passwordRules: { id: PasswordRule; test: (value: string) => boolean }[] = [
  { id: 'length', test: (v) => [...v].length >= 8 },
  { id: 'lower', test: (v) => /\p{Ll}/u.test(v) },
  { id: 'upper', test: (v) => /\p{Lu}/u.test(v) },
  { id: 'digit', test: (v) => /\p{Nd}/u.test(v) },
  { id: 'symbol', test: (v) => /[^\p{L}\p{Nd}]/u.test(v) },
]

export const isStrongPassword = (password: string) => passwordRules.every((rule) => rule.test(password))
