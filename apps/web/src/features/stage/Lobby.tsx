import { Avatar, Button, CloseButton, TextInput, Tooltip } from '@mantine/core'
import { IconArrowRight, IconHash, IconLock, IconMoon, IconPlus, IconShieldLock, IconVolume } from '@tabler/icons-react'
import { useState } from 'react'
import { DragonMark } from '../../components/Logo'
import { UserAvatar } from '../../components/UserAvatar'
import type { Room } from '@drgn/core/proto/voice_pb'
import { findRoom, useSession } from '@drgn/core/session'
import { useT } from '../../i18n'
import { describeError } from '../../i18n/errors'
import { readInvite } from '../../stores/route'
import { openUi } from '../../stores/ui'
import { useVoice } from '../../stores/voice'
import { RoomAge } from '../rooms/RoomAge'
import { HiddenMark, LiveBadge } from '../rooms/RoomList'
import { isFull, requestJoin } from '../rooms/actions'

/** Joins a room by its code, or by a pasted room link. */
function JoinByCode({ disabled }: { disabled: boolean }) {
  const T = useT()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [looking, setLooking] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const invite = readInvite(value)
    if (!invite) return setError(T.lobby.codeInvalid)
    setLooking(true)
    try {
      const room = await findRoom(invite.code)
      if (!room) return setError(T.lobby.codeNotFound)
      setError('')
      setValue('')
      void requestJoin(room.id, invite.key)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setLooking(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex items-start gap-2">
      <TextInput
        aria-label={T.rooms.code}
        placeholder={T.lobby.codePlaceholder}
        leftSection={<IconHash size={16} stroke={1.75} />}
        value={value}
        onChange={(e) => {
          setValue(e.currentTarget.value)
          setError('')
        }}
        error={error || undefined}
        autoComplete="off"
        spellCheck={false}
        classNames={{ input: 'font-mono tracking-wide placeholder:font-sans placeholder:tracking-normal' }}
        className="w-60"
      />
      <Button type="submit" variant="default" loading={looking} disabled={disabled || !value.trim()}>
        {T.lobby.joinByCode}
      </Button>
    </form>
  )
}

function RoomCard({ room, disabled }: { room: Room; disabled: boolean }) {
  const T = useT()
  const live = room.members.some((m) => m.screen)
  const shown = room.members.slice(0, 5)
  const encrypted = room.keyCheck.length > 0
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => void requestJoin(room.id)}
      className="group flex flex-col rounded-xl border border-line bg-raised p-4 text-left shadow-xs transition hover:-translate-y-px hover:border-teal-500/50 hover:shadow-md disabled:cursor-progress disabled:opacity-70"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-400">
          {encrypted ? (
            <IconShieldLock size={20} stroke={1.75} />
          ) : room.locked ? (
            <IconLock size={20} stroke={1.75} />
          ) : (
            <IconVolume size={20} stroke={1.75} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold">{room.name}</span>
            {room.hidden && <HiddenMark />}
            {live && <LiveBadge />}
            <RoomAge room={room} className="ml-auto text-xs text-dim" />
          </div>
          <div className="text-xs text-dim">
            {room.code && <span className="font-mono">{room.code} · </span>}
            {T.rooms.people(room.members.length)}
            {isFull(room) ? ` · ${T.rooms.full}` : ''}
            {room.locked ? ` · ${T.rooms.hasPassword}` : ''}
            {encrypted ? ` · ${T.rooms.encrypted}` : ''}
          </div>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between">
        {shown.length ? (
          <Avatar.Group spacing={8}>
            {shown.map((m) => (
              <Tooltip key={m.userId} label={m.username}>
                <UserAvatar name={m.username} url={m.avatarUrl} size={28} className="border-2 border-raised" />
              </Tooltip>
            ))}
            {room.members.length > shown.length && (
              <Avatar size={28} className="border-2 border-raised">
                +{room.members.length - shown.length}
              </Avatar>
            )}
          </Avatar.Group>
        ) : (
          <span className="text-xs text-dim">{T.rooms.nobody}</span>
        )}
        <span className="flex items-center gap-1 text-sm font-medium text-teal-700 opacity-0 transition group-hover:opacity-100 dark:text-teal-400">
          {T.rooms.join} <IconArrowRight size={16} />
        </span>
      </div>
    </button>
  )
}

/** For someone who comes back to the computer after being taken out of a room. */
function AwayNotice() {
  const away = useVoice((s) => s.away)
  const T = useT()
  if (!away) return null
  const dismiss = () => useVoice.setState({ away: null })
  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-raised p-4 shadow-xs" role="status">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-400">
        <IconMoon size={20} stroke={1.75} />
      </span>
      <div className="min-w-48 flex-1">
        <p className="font-semibold">{T.lobby.awayTitle}</p>
        <p className="text-sm text-dim">{T.lobby.awayText}</p>
      </div>
      <Button
        size="sm"
        onClick={() => {
          dismiss()
          openUi({ invite: away })
        }}
      >
        {T.lobby.goBack}
      </Button>
      <CloseButton onClick={dismiss} aria-label={T.lobby.dismiss} />
    </div>
  )
}

export function Lobby() {
  const rooms = useSession((s) => s.rooms)
  const account = useSession((s) => s.account)
  const joining = useVoice((s) => s.phase === 'joining')
  const T = useT()
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-5xl flex-col px-6 py-8 sm:px-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-dim">{T.lobby.hello(account?.username ?? '')}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{T.lobby.title}</h1>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <JoinByCode disabled={joining} />
            <Button leftSection={<IconPlus size={16} stroke={2} />} onClick={() => openUi({ createRoom: true })}>
              {T.lobby.createRoom}
            </Button>
          </div>
        </div>

        <AwayNotice />

        {rooms.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
            <DragonMark size={64} className="text-teal-700/30 dark:text-teal-400/30" />
            <h2 className="mt-5 text-lg font-semibold">{T.lobby.noneTitle}</h2>
            <p className="mt-1 max-w-sm text-sm text-dim">{T.lobby.noneText}</p>
            <Button mt="lg" variant="light" leftSection={<IconPlus size={16} />} onClick={() => openUi({ createRoom: true })}>
              {T.lobby.createFirst}
            </Button>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rooms.map((room) => (
              <RoomCard key={room.id} room={room} disabled={joining} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
