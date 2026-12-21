import { Avatar, Button, Group, Modal, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { notifications } from '@mantine/notifications'
import { IconLock, IconVolume } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import { useSession } from '@drgn/core/session'
import { UserAvatar } from '../../components/UserAvatar'
import { t, useT } from '../../i18n'
import { describeError } from '../../i18n/errors'
import { openUi, useUi } from '../../stores/ui'
import { createRoom, joinRoom, useVoice } from '../../stores/voice'

export function CreateRoomModal() {
  const opened = useUi((s) => s.createRoom)
  const T = useT()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const form = useForm({
    initialValues: { name: '', password: '' },
    validate: {
      name: (v) => {
        const n = [...v.trim()].length
        return n >= 1 && n <= 50 ? null : t().createRoom.nameLength
      },
      password: (v) => (v.length <= 64 ? null : t().createRoom.passwordLength),
    },
  })

  const close = () => {
    openUi({ createRoom: false })
    form.reset()
    setError('')
  }

  const submit = form.onSubmit(async ({ name, password }) => {
    setLoading(true)
    setError('')
    try {
      await createRoom(name.trim(), password)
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
          <PasswordInput
            label={T.createRoom.password}
            description={T.createRoom.passwordHint}
            autoComplete="new-password"
            {...form.getInputProps('password')}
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

export function PasswordModal() {
  const roomId = useUi((s) => s.passwordFor)
  const room = useSession((s) => s.rooms.find((r) => r.id === roomId))
  const T = useT()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const close = () => {
    openUi({ passwordFor: null })
    setPassword('')
    setError('')
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!roomId) return
    setLoading(true)
    setError('')
    try {
      await joinRoom(roomId, password)
      close()
      openUi({ navOpen: false })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal opened={!!roomId && !!room} onClose={close} title={T.joinRoom.title(room?.name ?? '')} centered>
      <form onSubmit={submit}>
        <Stack>
          <PasswordInput
            label={T.joinRoom.password}
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            error={error || undefined}
            autoComplete="off"
            data-autofocus
            required
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              {T.common.cancel}
            </Button>
            <Button type="submit" loading={loading} disabled={!password}>
              {T.joinRoom.submit}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

/**
 * Answers a room link (/app/<code>). Joining waits for a click: the
 * microphone and audio playback only start reliably from a user gesture.
 */
export function InviteModal() {
  const code = useUi((s) => s.invite)
  const online = useSession((s) => s.status === 'online')
  const room = useSession((s) => s.rooms.find((r) => r.code === code))
  const myRoom = useVoice((s) => s.roomId)
  const T = useT()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  // Once the room list has arrived: a code nobody uses is reported, and an
  // invite to the room we are already in needs no answer.
  useEffect(() => {
    if (!code || !online) return
    if (!room) {
      notifications.show({ color: 'yellow', title: t().joinRoom.notFoundTitle, message: t().joinRoom.notFound(code) })
      openUi({ invite: null })
    } else if (myRoom === room.id) {
      openUi({ invite: null })
    }
  }, [code, online, room, myRoom])

  const close = () => {
    openUi({ invite: null })
    setPassword('')
    setError('')
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!room) return
    setLoading(true)
    setError('')
    try {
      await joinRoom(room.id, password)
      close()
      openUi({ navOpen: false })
    } catch (e) {
      setError(describeError(e))
    } finally {
      setLoading(false)
    }
  }

  const shown = room?.members.slice(0, 6) ?? []
  return (
    <Modal opened={!!code && online && !!room && myRoom !== room.id} onClose={close} title={T.joinRoom.invited} centered>
      {room && (
        <form onSubmit={submit}>
          <Stack>
            <div className="flex items-center gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-400">
                {room.locked ? <IconLock size={22} stroke={1.75} /> : <IconVolume size={22} stroke={1.75} />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{room.name}</div>
                <div className="text-xs text-dim">
                  {T.rooms.code} <span className="font-mono font-medium text-fg">{room.code}</span> ·{' '}
                  {T.rooms.people(room.members.length)}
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
            {room.locked && (
              <PasswordInput
                label={T.joinRoom.password}
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                autoComplete="off"
                data-autofocus
                required
              />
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
              <Button type="submit" loading={loading} disabled={room.locked && !password} data-autofocus={!room.locked || undefined}>
                {T.joinRoom.submit}
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  )
}
