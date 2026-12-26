import { useState } from 'react'
import { Image, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native'
import {
  ApiError,
  forgotPassword,
  isStrongPassword,
  login,
  needsTwoStep,
  register,
  resendCode,
  resetPassword,
  verifyEmail,
  type Account,
} from '@drgn/core/api/auth'
import { useSession } from '@drgn/core/session'
import { describe, T } from '../strings'
import { Button, ErrorText, Field, Label, LinkButton } from '../ui'

type Step = 'login' | 'register' | 'verify' | 'forgot' | 'reset' | 'twoStep'

const TITLES: Record<Step, string> = {
  login: T.signIn,
  register: T.signUp,
  verify: T.confirmEmail,
  forgot: T.forgot,
  reset: T.newPassword,
  twoStep: T.twoStepTitle,
}

export function SignInScreen() {
  const [step, setStep] = useState<Step>('login')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /** A sign-in that still needs the two-step code. */
  const [pending, setPending] = useState<{ signIn: (totp: string) => Promise<Account> } | null>(null)
  const signedIn = useSession((s) => s.signedIn)

  const go = (next: Step, message = '') => {
    setStep(next)
    setCode('')
    setError(message)
  }

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(describe(e))
    } finally {
      setBusy(false)
    }
  }

  /** Signs in, or asks for the two-step code first. */
  const attempt = async (signIn: (totp: string) => Promise<Account>) => {
    try {
      signedIn(await signIn(''))
    } catch (e) {
      if (!needsTwoStep(e)) throw e
      setPending({ signIn })
      go('twoStep')
    }
  }

  const address = email.trim().toLowerCase()
  const isCode = (e: unknown, name: string) => e instanceof ApiError && e.code === name

  const submit = () =>
    run(async () => {
      switch (step) {
        case 'login':
          try {
            await attempt((totp) => login(address, password, totp))
          } catch (e) {
            if (!isCode(e, 'email_unverified')) throw e
            go('verify')
          }
          break
        case 'register':
          try {
            await register(address, username.trim(), password)
            go('verify')
          } catch (e) {
            // The account exists even when its email could not be sent.
            if (!isCode(e, 'email_failed')) throw e
            go('verify', describe(e))
          }
          break
        case 'verify':
          signedIn(await verifyEmail(address, code.trim()))
          break
        case 'forgot':
          await forgotPassword(address)
          setPassword('')
          go('reset')
          break
        case 'reset': {
          const reset = code.trim()
          await attempt((totp) => resetPassword(address, reset, password, totp))
          break
        }
        case 'twoStep':
          if (pending) signedIn(await pending.signIn(code.trim()))
      }
    })

  const choosesPassword = step === 'register' || step === 'reset'
  const complete = {
    login: address && password,
    register: address && username.trim().length >= 2 && isStrongPassword(password),
    verify: code.trim(),
    forgot: address,
    reset: code.trim() && isStrongPassword(password),
    twoStep: code.trim(),
  }[step]

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 16, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Image source={require('../../assets/icon.png')} style={{ width: 40, height: 40, borderRadius: 10 }} />
            <Label bold size={18}>
              drgn voice
            </Label>
          </View>
          <Label bold size={26}>
            {TITLES[step]}
          </Label>

          {(step === 'verify' || step === 'reset') && <Label dim>{T.codeSent(address)}</Label>}
          {(step === 'login' || step === 'register' || step === 'forgot') && (
            <Field
              label={T.email}
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoComplete="email"
              textContentType="username"
            />
          )}
          {step === 'register' && (
            <Field label={T.displayName} value={username} onChangeText={setUsername} maxLength={32} autoComplete="nickname" />
          )}
          {(step === 'verify' || step === 'reset' || step === 'twoStep') && (
            <Field
              key={step}
              label={step === 'twoStep' ? T.twoStep : T.code}
              value={code}
              onChangeText={setCode}
              autoFocus
              autoComplete="one-time-code"
              // Recovery codes work in place of the two-step code and have letters.
              keyboardType={step === 'twoStep' ? 'default' : 'number-pad'}
            />
          )}
          {(step === 'login' || choosesPassword) && (
            <Field
              label={step === 'reset' ? T.newPassword : T.password}
              hint={choosesPassword ? T.passwordHint : undefined}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete={choosesPassword ? 'new-password' : 'current-password'}
              textContentType={choosesPassword ? 'newPassword' : 'password'}
            />
          )}

          <ErrorText>{error}</ErrorText>
          <Button
            label={step === 'forgot' ? T.sendCode : step === 'login' || step === 'register' ? TITLES[step] : T.confirm}
            onPress={submit}
            busy={busy}
            disabled={!complete}
          />

          <View style={{ alignItems: 'center', gap: 4 }}>
            {step === 'login' && <LinkButton label={T.noAccount} onPress={() => go('register')} />}
            {step === 'login' && <LinkButton label={T.forgot} onPress={() => go('forgot')} />}
            {step === 'register' && <LinkButton label={T.haveAccount} onPress={() => go('login')} />}
            {step === 'verify' && (
              <LinkButton label={T.resend} onPress={() => run(async () => void (await resendCode(address)))} />
            )}
            {step !== 'login' && step !== 'register' && <LinkButton label={T.back} onPress={() => go('login')} />}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}
