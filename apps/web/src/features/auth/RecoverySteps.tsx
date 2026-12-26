// The less common ways into an account: a forgotten password, and the code of
// two-step sign-in.

import { Anchor, Button, PasswordInput, PinInput, TextInput } from '@mantine/core'
import { IconArrowLeft, IconKey, IconShieldLock } from '@tabler/icons-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { forgotPassword, isStrongPassword, needsTwoStep, resetPassword, type Account } from '@drgn/core/api/auth'
import { useSession } from '@drgn/core/session'
import { PasswordStrength } from '../../components/PasswordStrength'
import { t, useT } from '../../i18n'
import { describeAuthError } from '../../i18n/errors'

/** A sign-in that still needs the code of two-step sign-in. */
export type PendingSignIn = (totp: string) => Promise<Account>

function Step({ icon, title, onBack, children }: { icon: ReactNode; title: string; onBack: () => void; children: ReactNode }) {
  const T = useT().auth.verify
  return (
    <div>
      <span className="flex size-12 items-center justify-center rounded-xl bg-teal-500/12 text-teal-700 dark:text-teal-400">
        {icon}
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
      <Anchor
        component="button"
        type="button"
        size="sm"
        c="dimmed"
        onClick={onBack}
        mt="lg"
        className="inline-flex items-center gap-1"
      >
        <IconArrowLeft size={14} /> {T.back}
      </Anchor>
    </div>
  )
}

const Problem = ({ text }: { text: string }) => (text ? <p className="text-sm text-red-600 dark:text-red-400">{text}</p> : null)

export function TwoStepStep({ signIn, onBack }: { signIn: PendingSignIn; onBack: () => void }) {
  const signedIn = useSession((s) => s.signedIn)
  const T = useT().auth
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      signedIn(await signIn(code.trim()))
    } catch (e) {
      setError(describeAuthError(e))
      setCode('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Step icon={<IconShieldLock size={26} stroke={1.75} />} title={T.twoStep.title} onBack={onBack}>
      <p className="mt-2 text-sm text-dim">{T.twoStep.text}</p>
      <form className="mt-6 flex flex-col gap-4" onSubmit={submit}>
        <TextInput
          label={T.twoStep.code}
          value={code}
          onChange={(e) => setCode(e.currentTarget.value)}
          autoComplete="one-time-code"
          autoFocus
          spellCheck={false}
          size="md"
          classNames={{ input: 'font-mono tracking-widest' }}
        />
        <Problem text={error} />
        <Button type="submit" fullWidth size="md" loading={loading} disabled={!code.trim()}>
          {T.signIn}
        </Button>
      </form>
    </Step>
  )
}

export function ForgotStep({
  initialEmail,
  onTwoStep,
  onBack,
}: {
  initialEmail: string
  onTwoStep: (signIn: PendingSignIn) => void
  onBack: () => void
}) {
  const signedIn = useSession((s) => s.signedIn)
  const T = useT().auth
  const [email, setEmail] = useState(initialEmail)
  const [sent, setSent] = useState(false)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const run = async (work: () => Promise<void>) => {
    setLoading(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(describeAuthError(e))
    } finally {
      setLoading(false)
    }
  }

  const send = (event: FormEvent) => {
    event.preventDefault()
    const address = email.trim()
    if (!/^\S+@\S+\.\S+$/.test(address)) return setError(t().auth.invalidEmail)
    void run(async () => {
      await forgotPassword(address)
      setSent(true)
    })
  }

  const reset = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      const signIn: PendingSignIn = (totp) => resetPassword(email.trim(), code, password, totp)
      try {
        signedIn(await signIn(''))
      } catch (e) {
        if (!needsTwoStep(e)) throw e
        onTwoStep(signIn)
      }
    })
  }

  return (
    <Step icon={<IconKey size={26} stroke={1.75} />} title={T.forgot.title} onBack={onBack}>
      {sent ? (
        <>
          <p className="mt-2 text-sm text-dim">
            {T.forgot.sentTo} <span className="font-medium text-fg">{email.trim()}</span>. {T.verify.validity}
          </p>
          <form className="mt-6 flex flex-col gap-4" onSubmit={reset}>
            <PinInput
              length={6}
              type="number"
              oneTimeCode
              autoFocus
              placeholder=""
              size="lg"
              value={code}
              onChange={setCode}
              aria-label={T.verify.codeLabel}
            />
            <PasswordInput
              label={T.forgot.newPassword}
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              autoComplete="new-password"
              size="md"
              required
            />
            <PasswordStrength password={password} />
            <Problem text={error} />
            <Button type="submit" fullWidth size="md" loading={loading} disabled={code.length !== 6 || !isStrongPassword(password)}>
              {T.forgot.submit}
            </Button>
          </form>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-dim">{T.forgot.text}</p>
          <form className="mt-6 flex flex-col gap-4" onSubmit={send} noValidate>
            <TextInput
              label={T.email}
              placeholder={T.emailPlaceholder}
              value={email}
              onChange={(e) => setEmail(e.currentTarget.value)}
              type="email"
              autoComplete="email"
              autoFocus
              size="md"
              required
            />
            <Problem text={error} />
            <Button type="submit" fullWidth size="md" loading={loading} disabled={!email.trim()}>
              {T.forgot.send}
            </Button>
          </form>
        </>
      )}
    </Step>
  )
}
