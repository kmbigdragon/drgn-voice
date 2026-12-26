import { ConnectionError, RequestError } from '@drgn/core/api/gateway'
import { ApiError } from '@drgn/core/api/auth'
import { ErrorCode } from '@drgn/core/proto/voice_pb'
import { EncryptionError } from '../media/encryption'
import { t } from '.'

/** A message for the user, in their language, for anything a request may throw. */
export function describeError(error: unknown): string {
  const m = t().errors
  if (error instanceof RequestError) {
    switch (error.code) {
      case ErrorCode.ROOM_NOT_FOUND:
        return m.roomNotFound
      case ErrorCode.WRONG_PASSWORD:
        return m.wrongPassword
      case ErrorCode.ROOM_FULL:
        return m.roomFull
      case ErrorCode.RATE_LIMITED:
        return m.rateLimited
      case ErrorCode.NOT_IN_ROOM:
        return m.notInRoom
      case ErrorCode.NOT_OWNER:
        return m.notOwner
      case ErrorCode.REMOVED:
        return m.removed
      default:
        return m.invalid
    }
  }
  if (error instanceof EncryptionError) return error.reason === 'key' ? m.keyMissing : m.encryptionUnsupported
  if (error instanceof ConnectionError) return error.reason === 'offline' ? m.offline : m.timeout
  if (error instanceof Error && error.message) return error.message
  return m.unknown
}

/** Same, for the account endpoints. */
export function describeAuthError(error: unknown): string {
  if (error instanceof ApiError) return t().auth.errors[error.code] ?? error.message
  return t().errors.unreachable
}
