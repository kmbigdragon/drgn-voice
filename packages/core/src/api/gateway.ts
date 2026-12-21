// The realtime connection: protobuf frames over one WebSocket. Requests carry
// an id and resolve with the matching reply, gRPC style; everything else the
// server sends is an event.

import { create, fromBinary, toBinary, type MessageInitShape } from '@bufbuild/protobuf'
import {
  ClientFrameSchema,
  ErrorCode,
  ServerFrameSchema,
  type ServerFrame,
} from '../proto/voice_pb'
import { restoreSession } from './auth'
import { wsUrl } from './endpoint'

type ClientBody = NonNullable<MessageInitShape<typeof ClientFrameSchema>['body']>
type ServerBody = ServerFrame['body']
type EventCase = Exclude<NonNullable<ServerBody['case']>, 'error' | 'ack' | 'roomJoined' | 'publisherAnswer'>
type EventValue<C extends EventCase> = Extract<ServerBody, { case: C }>['value']

export type GatewayStatus = 'connecting' | 'online' | 'offline' | 'signed-out'

export class RequestError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const REQUEST_TIMEOUT = 15_000

class Gateway {
  private socket: WebSocket | null = null
  private nextId = 1
  private pending = new Map<number, { resolve: (body: ServerBody) => void; reject: (error: Error) => void }>()
  private handlers = new Map<EventCase, Set<(value: never) => void>>()
  private statusListeners = new Set<(status: GatewayStatus) => void>()
  private retry = 0
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private wanted = false
  status: GatewayStatus = 'offline'

  start() {
    if (this.wanted) return
    this.wanted = true
    void this.connect()
  }

  stop() {
    this.wanted = false
    clearTimeout(this.retryTimer)
    this.socket?.close(1000)
    this.socket = null
    this.setStatus('offline')
  }

  on<C extends EventCase>(event: C, handler: (value: EventValue<C>) => void): () => void {
    let set = this.handlers.get(event)
    if (!set) this.handlers.set(event, (set = new Set()))
    set.add(handler as (value: never) => void)
    return () => set.delete(handler as (value: never) => void)
  }

  onStatus(listener: (status: GatewayStatus) => void): () => void {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  /** Sends a request and resolves with the server's reply. */
  request(body: ClientBody): Promise<ServerBody> {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Mất kết nối tới máy chủ'))
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('Máy chủ không phản hồi'))
      }, REQUEST_TIMEOUT)
      this.pending.set(id, {
        resolve: (reply) => {
          clearTimeout(timer)
          resolve(reply)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      socket.send(toBinary(ClientFrameSchema, create(ClientFrameSchema, { id, body })))
    })
  }

  /** Sends a message that needs no reply. Dropped while offline. */
  notify(body: ClientBody) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(toBinary(ClientFrameSchema, create(ClientFrameSchema, { body })))
    }
  }

  private async connect() {
    this.setStatus('connecting')
    try {
      // The socket cannot report an expired login, so make sure it is fresh first.
      if (!(await restoreSession())) {
        this.wanted = false
        this.setStatus('signed-out')
        return
      }
    } catch {
      this.scheduleRetry()
      return
    }
    if (!this.wanted) return

    const socket = new WebSocket(wsUrl('/ws'))
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onmessage = (event) => this.receive(new Uint8Array(event.data as ArrayBuffer))
    socket.onclose = () => {
      if (this.socket !== socket) return
      this.socket = null
      for (const { reject } of this.pending.values()) reject(new Error('Mất kết nối tới máy chủ'))
      this.pending.clear()
      if (this.wanted) this.scheduleRetry()
    }
  }

  private receive(data: Uint8Array) {
    const frame = fromBinary(ServerFrameSchema, data)
    if (frame.replyTo !== 0) {
      const request = this.pending.get(frame.replyTo)
      this.pending.delete(frame.replyTo)
      if (frame.body.case === 'error') request?.reject(new RequestError(frame.body.value.code, frame.body.value.message))
      else request?.resolve(frame.body)
      return
    }
    const { case: event, value } = frame.body
    if (!event || event === 'error' || event === 'ack' || event === 'roomJoined' || event === 'publisherAnswer') return
    if (event === 'snapshot') {
      this.retry = 0
      this.setStatus('online')
    }
    for (const handler of this.handlers.get(event) ?? []) handler(value as never)
  }

  private scheduleRetry() {
    this.setStatus('connecting')
    const delay = Math.min(10_000, 500 * 2 ** this.retry++) * (0.75 + Math.random() / 2)
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => void this.connect(), delay)
  }

  private setStatus(status: GatewayStatus) {
    if (this.status === status) return
    this.status = status
    for (const listener of this.statusListeners) listener(status)
  }
}

export const gateway = new Gateway()

const errorMessages: Partial<Record<ErrorCode, string>> = {
  [ErrorCode.ROOM_NOT_FOUND]: 'Phòng này không còn tồn tại.',
  [ErrorCode.WRONG_PASSWORD]: 'Mật khẩu phòng không đúng.',
  [ErrorCode.ROOM_FULL]: 'Phòng đã đầy.',
  [ErrorCode.RATE_LIMITED]: 'Bạn thử quá nhiều lần, hãy đợi một lát.',
  [ErrorCode.NOT_IN_ROOM]: 'Bạn chưa ở trong phòng nào.',
}

/** A message for the user, in Vietnamese, for anything a request may throw. */
export function describeError(error: unknown): string {
  if (error instanceof RequestError) return errorMessages[error.code] ?? 'Yêu cầu không hợp lệ.'
  if (error instanceof Error) return error.message
  return 'Đã có lỗi xảy ra.'
}
