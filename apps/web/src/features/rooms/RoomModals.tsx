import { Button, Group, Modal, PasswordInput, Stack, Text, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useState } from 'react'
import { describeError } from '@drgn/core/api/gateway'
import { useSession } from '@drgn/core/session'
import { openUi, useUi } from '../../stores/ui'
import { createRoom, joinRoom } from '../../stores/voice'

export function CreateRoomModal() {
  const opened = useUi((s) => s.createRoom)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const form = useForm({
    initialValues: { name: '', password: '' },
    validate: {
      name: (v) => {
        const n = [...v.trim()].length
        return n >= 1 && n <= 50 ? null : 'Tên phòng có từ 1 đến 50 ký tự'
      },
      password: (v) => (v.length <= 64 ? null : 'Mật khẩu tối đa 64 ký tự'),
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
    <Modal opened={opened} onClose={close} title="Tạo phòng thoại" centered>
      <form onSubmit={submit}>
        <Stack>
          <TextInput label="Tên phòng" placeholder="Phòng chơi game" data-autofocus required {...form.getInputProps('name')} />
          <PasswordInput
            label="Mật khẩu"
            description="Để trống nếu ai cũng được vào"
            autoComplete="new-password"
            {...form.getInputProps('password')}
          />
          <Text size="xs" c="dimmed">
            Phòng tự đóng ngay khi người cuối cùng rời đi.
          </Text>
          {error && (
            <Text c="red" size="sm">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              Hủy
            </Button>
            <Button type="submit" loading={loading}>
              Tạo và vào phòng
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
    <Modal opened={!!roomId && !!room} onClose={close} title={`Vào phòng ${room?.name ?? ''}`} centered>
      <form onSubmit={submit}>
        <Stack>
          <PasswordInput
            label="Mật khẩu phòng"
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            error={error || undefined}
            autoComplete="off"
            data-autofocus
            required
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={close}>
              Hủy
            </Button>
            <Button type="submit" loading={loading} disabled={!password}>
              Vào phòng
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
