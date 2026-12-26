import { ActionIcon, Alert, Button, Code, CopyButton, Group, Loader, PasswordInput, Stack, Text, TextInput, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { IconCheck, IconCopy, IconDeviceDesktop, IconDeviceMobile, IconShieldCheck } from '@tabler/icons-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  changeEmail,
  changePassword,
  confirmEmail,
  deleteAccount,
  disableTwoStep,
  enableTwoStep,
  endOtherSessions,
  endSession,
  isStrongPassword,
  listSessions,
  setupTwoStep,
  type LoginSession,
} from '@drgn/core/api/auth'
import { useSession } from '@drgn/core/session'
import { PasswordStrength } from '../../components/PasswordStrength'
import { QrCode } from '../../components/QrCode'
import { t, useLocale, useT } from '../../i18n'
import { describeAuthError } from '../../i18n/errors'
import { openUi } from '../../stores/ui'
import { leaveRoom } from '../../stores/voice'
import { describeDevice } from './devices'
import { Section } from './Section'

/** Runs an account request, with its progress and what went wrong. */
function useRequest() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(describeAuthError(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

const done = (message: string) => notifications.show({ color: 'teal', message })

function Problem({ text }: { text: string }) {
  if (!text) return null
  return (
    <Text size="sm" c="red" role="alert">
      {text}
    </Text>
  )
}

/** A form that opens from a button and closes again. */
function Disclosure({ label, color, children }: { label: string; color?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  if (open) return <Stack gap="sm">{children(() => setOpen(false))}</Stack>
  return (
    <Button w="fit-content" size="sm" variant={color ? 'light' : 'default'} color={color} onClick={() => setOpen(true)}>
      {label}
    </Button>
  )
}

function FormButtons({ submit, busy, disabled, color, onCancel }: { submit: string; busy: boolean; disabled: boolean; color?: string; onCancel: () => void }) {
  const T = useT()
  return (
    <Group gap="xs">
      <Button type="submit" size="sm" color={color} loading={busy} disabled={disabled}>
        {submit}
      </Button>
      <Button size="sm" variant="default" onClick={onCancel}>
        {T.common.cancel}
      </Button>
    </Group>
  )
}

function CurrentPassword({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const T = useT().security
  return (
    <PasswordInput
      label={T.currentPassword}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      autoComplete="current-password"
      required
    />
  )
}

function PasswordForm({ close }: { close: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const { busy, error, run } = useRequest()
  const T = useT().security
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await changePassword(current, next)
      done(t().security.passwordChanged)
      close()
    })
  }
  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <CurrentPassword value={current} onChange={setCurrent} />
        <PasswordInput
          label={T.newPassword}
          value={next}
          onChange={(e) => setNext(e.currentTarget.value)}
          autoComplete="new-password"
          required
        />
        <PasswordStrength password={next} />
        <Problem text={error} />
        <FormButtons submit={T.changePassword} busy={busy} disabled={!current || !isStrongPassword(next)} onCancel={close} />
      </Stack>
    </form>
  )
}

function EmailForm({ close }: { close: () => void }) {
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [code, setCode] = useState('')
  const { busy, error, run } = useRequest()
  const T = useT().security

  const send = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => setSentTo((await changeEmail(password, email.trim())).email))
  }
  const confirm = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      useSession.setState({ account: await confirmEmail(code.trim()) })
      done(t().security.emailChanged)
      close()
    })
  }

  if (sentTo) {
    return (
      <form onSubmit={confirm}>
        <Stack gap="sm">
          <Text size="sm">{T.emailCodeSent(sentTo)}</Text>
          <TextInput
            label={T.code}
            value={code}
            onChange={(e) => setCode(e.currentTarget.value)}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            w={160}
          />
          <Problem text={error} />
          <FormButtons submit={T.changeEmail} busy={busy} disabled={!/^\d{6}$/.test(code.trim())} onCancel={close} />
        </Stack>
      </form>
    )
  }
  return (
    <form onSubmit={send}>
      <Stack gap="sm">
        <TextInput
          label={T.newEmail}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          autoComplete="email"
          required
        />
        <CurrentPassword value={password} onChange={setPassword} />
        <Problem text={error} />
        <FormButtons submit={T.sendCode} busy={busy} disabled={!password || !email.trim()} onCancel={close} />
      </Stack>
    </form>
  )
}

function CopyIcon({ value }: { value: string }) {
  const T = useT().common
  return (
    <CopyButton value={value}>
      {({ copied, copy }) => (
        <Tooltip label={copied ? T.copied : T.copy}>
          <ActionIcon variant="subtle" color={copied ? 'teal' : 'gray'} onClick={copy} aria-label={T.copy}>
            {copied ? <IconCheck size={16} /> : <IconCopy size={16} stroke={1.75} />}
          </ActionIcon>
        </Tooltip>
      )}
    </CopyButton>
  )
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const M = useT()
  const T = M.security
  return (
    <Alert color="teal" icon={<IconShieldCheck size={18} />} title={T.recoveryTitle}>
      <Stack gap="sm">
        <Text size="sm">{T.recoveryText}</Text>
        <div className="grid w-fit grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm" data-recovery-codes>
          {codes.map((code) => (
            <span key={code}>{code}</span>
          ))}
        </div>
        <Group gap="xs">
          <CopyButton value={codes.join('\n')}>
            {({ copied, copy }) => (
              <Button size="xs" variant="default" leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />} onClick={copy}>
                {copied ? M.common.copied : M.common.copy}
              </Button>
            )}
          </CopyButton>
          <Button size="xs" onClick={onDone}>
            {M.common.done}
          </Button>
        </Group>
      </Stack>
    </Alert>
  )
}

function TwoStepSetup({ close }: { close: () => void }) {
  const [password, setPassword] = useState('')
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null)
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState<string[] | null>(null)
  const { busy, error, run } = useRequest()
  const T = useT().security

  const finish = () => {
    // Only now, so that this form stays open while the codes are shown.
    useSession.setState((s) => ({ account: s.account && { ...s.account, twoStep: true } }))
    close()
  }

  if (recovery) return <RecoveryCodes codes={recovery} onDone={finish} />
  if (setup) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => setRecovery(await enableTwoStep(code.trim())))
        }}
      >
        <div className="flex flex-wrap items-start gap-5">
          <QrCode text={setup.url} label={T.scan} />
          <Stack gap="sm" flex={1} miw={220}>
            <Text size="sm">{T.scan}</Text>
            <Group gap={4} wrap="nowrap">
              <Code className="break-all">{setup.secret}</Code>
              <CopyIcon value={setup.secret} />
            </Group>
            <TextInput
              label={T.enterCode}
              value={code}
              onChange={(e) => setCode(e.currentTarget.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              w={200}
            />
            <Problem text={error} />
            <FormButtons submit={T.turnOn} busy={busy} disabled={!/^\d{6}$/.test(code.trim())} onCancel={close} />
          </Stack>
        </div>
      </form>
    )
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void run(async () => setSetup(await setupTwoStep(password)))
      }}
    >
      <Stack gap="sm">
        <CurrentPassword value={password} onChange={setPassword} />
        <Problem text={error} />
        <FormButtons submit={T.turnOn} busy={busy} disabled={!password} onCancel={close} />
      </Stack>
    </form>
  )
}

function TwoStepOff({ close }: { close: () => void }) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const { busy, error, run } = useRequest()
  const T = useT().security
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await disableTwoStep(password, code.trim())
      useSession.setState((s) => ({ account: s.account && { ...s.account, twoStep: false } }))
      done(t().security.twoStepDisabled)
      close()
    })
  }
  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <CurrentPassword value={password} onChange={setPassword} />
        <TextInput label={T.codeOrRecovery} value={code} onChange={(e) => setCode(e.currentTarget.value)} autoComplete="one-time-code" required />
        <Problem text={error} />
        <FormButtons submit={T.turnOff} busy={busy} disabled={!password || !code.trim()} color="red" onCancel={close} />
      </Stack>
    </form>
  )
}

function Sessions() {
  const [sessions, setSessions] = useState<LoginSession[] | null>(null)
  const { busy, error, run } = useRequest()
  const locale = useLocale((s) => s.locale)
  const T = useT().security

  useEffect(() => {
    let current = true
    listSessions().then(
      (list) => current && setSessions(list),
      () => current && setSessions([]),
    )
    return () => {
      current = false
    }
  }, [])

  if (!sessions) return <Loader size="sm" />
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <Stack gap="xs">
      {sessions.map((session) => {
        const device = describeDevice(session.userAgent)
        const Icon = device?.mobile ? IconDeviceMobile : IconDeviceDesktop
        return (
          <div key={session.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
            <Icon size={20} stroke={1.5} className="shrink-0 text-dim" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">
                {device ? T.onSystem(device.app ?? T.desktopApp, device.system) : T.unknownDevice}
                {session.current && <span className="ml-2 text-xs text-teal-700 dark:text-teal-400">{T.thisDevice}</span>}
              </div>
              <div className="truncate text-xs text-dim">
                {session.ip && `${session.ip} · `}
                {T.lastUsed(time.format(new Date(session.lastUsedAt)))}
              </div>
            </div>
            {!session.current && (
              <Button
                size="compact-sm"
                variant="subtle"
                color="red"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await endSession(session.id)
                    setSessions((list) => list?.filter((s) => s.id !== session.id) ?? null)
                  })
                }
              >
                {T.signOutDevice}
              </Button>
            )}
          </div>
        )
      })}
      <Problem text={error} />
      {sessions.some((s) => !s.current) && (
        <Button
          w="fit-content"
          size="sm"
          variant="light"
          color="red"
          loading={busy}
          onClick={() =>
            void run(async () => {
              await endOtherSessions()
              setSessions((list) => list?.filter((s) => s.current) ?? null)
              done(t().security.othersSignedOut)
            })
          }
        >
          {T.signOutOthers}
        </Button>
      )}
    </Stack>
  )
}

function DeleteAccount({ close }: { close: () => void }) {
  const twoStep = useSession((s) => s.account?.twoStep ?? false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const { busy, error, run } = useRequest()
  const T = useT().security
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await deleteAccount(password, code.trim())
      await leaveRoom()
      openUi({ settings: false })
      useSession.getState().signedOut()
      done(t().security.deleted)
    })
  }
  return (
    <form onSubmit={submit}>
      <Stack gap="sm">
        <CurrentPassword value={password} onChange={setPassword} />
        {twoStep && (
          <TextInput label={T.codeOrRecovery} value={code} onChange={(e) => setCode(e.currentTarget.value)} autoComplete="one-time-code" required />
        )}
        <Problem text={error} />
        <FormButtons submit={T.deleteConfirm} busy={busy} disabled={!password || (twoStep && !code.trim())} color="red" onCancel={close} />
      </Stack>
    </form>
  )
}

export function SecurityTab() {
  const account = useSession((s) => s.account)
  const T = useT().security
  if (!account) return null
  return (
    <Stack gap="xl">
      <Section title={T.password}>
        <Disclosure label={T.changePassword}>{(close) => <PasswordForm close={close} />}</Disclosure>
      </Section>
      <Section title={T.email}>
        <Text size="sm">{account.email}</Text>
        <Disclosure label={T.changeEmail}>{(close) => <EmailForm close={close} />}</Disclosure>
      </Section>
      <Section title={T.twoStep}>
        <Text size="sm" c={account.twoStep ? undefined : 'dimmed'}>
          {account.twoStep ? T.twoStepOn : T.twoStepOff}
        </Text>
        {account.twoStep ? (
          <Disclosure key="off" label={T.turnOff} color="red">
            {(close) => <TwoStepOff close={close} />}
          </Disclosure>
        ) : (
          <Disclosure key="on" label={T.turnOn}>
            {(close) => <TwoStepSetup close={close} />}
          </Disclosure>
        )}
      </Section>
      <Section title={T.sessions}>
        <Sessions />
      </Section>
      <Section title={T.deleteAccount}>
        <Text size="sm" c="dimmed">
          {T.deleteText}
        </Text>
        <Disclosure label={T.deleteAccount} color="red">
          {(close) => <DeleteAccount close={close} />}
        </Disclosure>
      </Section>
    </Stack>
  )
}
