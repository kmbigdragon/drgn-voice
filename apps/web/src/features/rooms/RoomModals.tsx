import { Alert, Anchor, Avatar, Button, Group, Modal, NumberInput, PasswordInput, Stack, Switch, Text, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { IconDeviceDesktop, IconLock, IconShieldLock, IconVolume } from '@tabler/icons-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { desktop, type Invite } from '@drgn/core/desktop'
import type { Room } from '@drgn/core/proto/voice_pb'
import { findRoom, useSession } from '@drgn/core/session'
import { UserAvatar } from '../../components/UserAvatar'
import { t, useT } from '../../i18n'
import { describeError } from '../../i18n/errors'
import { canEncrypt } from '../../media/encryption'
import { desktopLink, readInvite } from '../../stores/route'
import { openUi, useUi } from '../../stores/ui'
import { createRoom, findRoomKey, joinRoom, useVoice } from '../../stores/voice'

export function CreateRoomModal() {
  const opened = useUi((s) => s.createRoom)
  const T = useT()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const form = useForm({
    initialValues: { name: '', password: '', maxMembers: '' as number | string, encrypted: false, hidden: false, removeInactive: true },
    validate: {
      name: (v) => {
        const n = [...v.trim()].length
        return n >= 1 && n <= 50 ? null : t().createRoom.nameLength
      },
      password: (v) => (v.length <= 64 ? null : t().createRoom.passwordLength),
      maxMembers: (v) => (v === '' || Number(v) >= 2 ? null : t().createRoom.limitRange),
    },
  })

  const close = () => {
    openUi({ createRoom: false })
    form.reset()
    setError('')
  }

  const submit = form.onSubmit(async ({ name, password, maxMembers, encrypted, hidden, removeInactive }) => {
    setLoading(true)
    setError('')
    try {
      await createRoom({
        name: name.trim(),
        password,
        maxMembers: Number(maxMembers) || 0,
        encrypted,
        hidden,
        keepInactive: !removeInactive,
      })
      close()
      openUi({ navOpen: false })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setLoading(false)
    }
  })

  return (
    <Modal opened={opened} onClose={close} title={T.createRoom.title} centered>
      <form onSubmit={submit}>
        <Stack>
          <TextInput
            label={T.createRoom.name}
            placeholder={T.createRoom.namePlaceholder}
            data-autofocus
            required
            {...form.getInputProps('name')}
          />
          <Switch
            label={T.rooms.hidden}
            description={T.rooms.hiddenHint}
            {...form.getInputProps('hidden', { type: 'checkbox' })}
          />
          <PasswordInput
            label={T.createRoom.password}
            description={T.createRoom.passwordHint}
            autoComplete="new-password"
            {...form.getInputProps('password')}
          />
          <NumberInput
            label={T.createRoom.limit}
            description={T.createRoom.limitHint}
            allowDecimal={false}
            allowNegative={false}
            max={1000}
            {...form.getInputProps('maxMembers')}
          />
          <Switch
            label={T.rooms.removeInactive}
            description={T.rooms.removeInactiveHint}
            {...form.getInputProps('removeInactive', { type: 'checkbox' })}
          />
          <Switch
            label={T.createRoom.encrypt}
            description={canEncrypt() ? T.createRoom.encryptHint : T.errors.encryptionUnsupported}
            disabled={!canEncrypt()}
            {...form.getInputProps('encrypted', { type: 'checkbox' })}
          />
          <Text size="xs" c="dimmed">
            {T.createRoom.closesNote}
          </Text>
          {error && (
            <Text c="red" size="sm">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              {T.common.cancel}
            </Button>
            <Button type="submit" loading={loading}>
              {T.createRoom.submit}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

/**
 * Asks for whatever a room needs: its password, and for an encrypted one the
 * invite link, unless the key is known already.
 */
function JoinForm({ room, offeredKey, close, children }: { room: Room; offeredKey: string | null; close: () => void; children?: ReactNode }) {
  const encrypted = room.keyCheck.length > 0
  const T = useT()
  const [password, setPassword] = useState('')
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  // Undefined until checked, null when it has to be asked for.
  const [key, setKey] = useState<string | null | undefined>(encrypted ? undefined : null)
  const needsLink = encrypted && key === null
  const possible = !encrypted || canEncrypt()

  useEffect(() => {
    if (!encrypted) return
    let current = true
    void findRoomKey(room, offeredKey).then((found) => current && setKey(found))
    return () => {
      current = false
    }
  }, [encrypted, room, offeredKey])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      let known = key ?? null
      if (needsLink) {
        known = await findRoomKey(room, readInvite(link)?.key ?? link.trim())
        if (!known) return setError(T.joinRoom.keyWrong)
      }
      await joinRoom(room.id, password, known)
      close()
      openUi({ navOpen: false })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <Stack>
        {children}
        {needsLink && possible && (
          <TextInput
            label={T.joinRoom.keyLabel}
            description={T.joinRoom.keyText}
            placeholder="https://…/app/aB3xY9#k=…"
            value={link}
            onChange={(e) => setLink(e.currentTarget.value)}
            autoComplete="off"
            spellCheck={false}
            data-autofocus
            required
          />
        )}
        {room.locked && (
          <PasswordInput
            label={T.joinRoom.password}
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            autoComplete="off"
            data-autofocus={!needsLink || undefined}
            required
          />
        )}
        {!possible && (
          <Alert color="yellow" icon={<IconShieldLock size={18} />}>
            {T.errors.encryptionUnsupported}
          </Alert>
        )}
        {error && (
          <Text c="red" size="sm">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={close}>
            {T.common.cancel}
          </Button>
          <Button
            type="submit"
            loading={loading}
            disabled={!possible || key === undefined || (room.locked && !password) || (needsLink && !link.trim())}
            data-autofocus={(!room.locked && !needsLink) || undefined}
          >
            {T.joinRoom.submit}
          </Button>
        </Group>
      </Stack>
    </form>
  )
}

/** For a room picked from the list that has a password or is encrypted. */
export function JoinModal() {
  const roomId = useUi((s) => s.joining)
  const room = useSession((s) => s.rooms.find((r) => r.id === roomId))
  const T = useT()
  const close = () => openUi({ joining: null })
  return (
    <Modal opened={!!room} onClose={close} title={T.joinRoom.title(room?.name ?? '')} centered>
      {room && <JoinForm key={room.id} room={room} offeredKey={null} close={close} />}
    </Modal>
  )
}

function RoomSummary({ room }: { room: Room }) {
  const T = useT()
  const shown = room.members.slice(0, 6)
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-400">
        {room.keyCheck.length ? (
          <IconShieldLock size={22} stroke={1.75} />
        ) : room.locked ? (
          <IconLock size={22} stroke={1.75} />
        ) : (
          <IconVolume size={22} stroke={1.75} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{room.name}</div>
        <div className="text-xs text-dim">
          {T.rooms.code} <span className="font-mono font-medium text-fg">{room.code}</span> · {T.rooms.people(room.members.length)}
        </div>
      </div>
      {shown.length > 0 && (
        <Avatar.Group spacing={8}>
          {shown.map((m) => (
            <UserAvatar key={m.userId} name={m.username} url={m.avatarUrl} size={28} className="border-2 border-raised" />
          ))}
        </Avatar.Group>
      )}
    </div>
  )
}

function OpenInApp({ invite }: { invite: Invite }) {
  const T = useT()
  if (desktop()) return null
  return (
    <Anchor href={desktopLink(invite)} size="sm" className="inline-flex w-fit items-center gap-1.5">
      <IconDeviceDesktop size={16} stroke={1.75} /> {T.joinRoom.openInApp}
    </Anchor>
  )
}

/**
 * Answers a room link (/app/<code>). Joining waits for a click: the
 * microphone and audio playback only start reliably from a user gesture.
 */
export function InviteModal() {
  const invite = useUi((s) => s.invite)
  const code = invite?.code
  const online = useSession((s) => s.status === 'online')
  const room = useSession((s) => s.rooms.find((r) => r.code === code))
  const myRoom = useVoice((s) => s.roomId)
  const T = useT()
  const close = () => openUi({ invite: null })

  // Once the room list has arrived: hidden rooms are asked for, a code nobody
  // uses is reported, and an invite to the room we are already in needs no answer.
  const known = room?.id
  useEffect(() => {
    if (!code || !online) return
    if (known) {
      if (myRoom === known) openUi({ invite: null })
      return
    }
    let current = true
    const giveUp = (message: string) => {
      if (!current) return
      notifications.show({ color: 'yellow', title: t().joinRoom.notFoundTitle, message })
      openUi({ invite: null })
    }
    findRoom(code).then(
      (found) => found || giveUp(t().joinRoom.notFound(code)),
      (error) => giveUp(describeError(error)),
    )
    return () => {
      current = false
    }
  }, [code, online, known, myRoom])

  return (
    <Modal opened={!!invite && online && !!room && myRoom !== room.id} onClose={close} title={T.joinRoom.invited} centered>
      {room && invite && (
        <JoinForm key={room.id} room={room} offeredKey={invite.key} close={close}>
          <RoomSummary room={room} />
          <OpenInApp invite={invite} />
        </JoinForm>
      )}
    </Modal>
  )
}
