import { Anchor, Button, PasswordInput, PinInput, Progress, TextInput } from '@mantine/core'
import { useForm } from '@mantine/form'
import { useInterval } from '@mantine/hooks'
import { IconArrowLeft, IconCheck, IconLock, IconMailCheck, IconScreenShare, IconWaveSine, IconX } from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'
import { ApiError, login, passwordRules, register, resendCode, verifyEmail } from '@drgn/core/api/auth'
import { ColorSchemeToggle } from '../../components/ColorSchemeToggle'
import { DragonMark, Logo } from '../../components/Logo'
import { useSession } from '@drgn/core/session'

type Mode = 'login' | 'register' | 'verify'

const messages: Record<string, string> = {
  bad_credentials: 'Email hoặc mật khẩu không đúng.',
  email_taken: 'Email này đã được đăng ký.',
  rate_limited: 'Bạn thử quá nhiều lần, hãy đợi một lát.',
  invalid_email: 'Email không hợp lệ.',
  invalid_username: 'Tên hiển thị phải có từ 2 đến 32 ký tự.',
  weak_password: 'Mật khẩu chưa đủ mạnh.',
  code_wrong: 'Mã không đúng, hãy kiểm tra lại.',
  code_expired: 'Mã đã hết hạn hoặc bị nhập sai quá nhiều lần. Hãy gửi mã mới.',
  resend_too_soon: 'Mã vừa được gửi, đợi một chút rồi thử lại.',
  email_failed: 'Không gửi được email xác thực. Hãy thử gửi lại sau.',
}

const describe = (e: unknown) => (e instanceof ApiError ? (messages[e.code] ?? e.message) : 'Không kết nối được tới máy chủ.')

const RESEND_SECONDS = 60

function PasswordRequirement({ meets, label }: { meets: boolean; label: string }) {
  return (
    <span className={`flex items-center gap-1.5 text-xs ${meets ? 'text-teal-700 dark:text-teal-400' : 'text-dim'}`}>
      {meets ? <IconCheck size={14} stroke={2} /> : <IconX size={14} stroke={2} />}
      {label}
    </span>
  )
}

function Feature({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-teal-200">{icon}</span>
      <div>
        <div className="font-medium text-white">{title}</div>
        <div className="text-sm text-teal-100/70">{text}</div>
      </div>
    </div>
  )
}

function BrandPanel() {
  return (
    <aside className="relative hidden w-[44%] max-w-xl shrink-0 flex-col justify-between overflow-hidden bg-teal-900 p-10 lg:flex dark:bg-teal-950">
      <DragonMark size={460} waves={false} className="pointer-events-none absolute -right-24 -bottom-16 text-white/[0.06]" />
      <span className="inline-flex items-center gap-2 text-white">
        <DragonMark size={30} className="text-teal-300" />
        <span className="text-[17px] font-semibold tracking-tight">drgn voice</span>
      </span>
      <div className="relative">
        <h2 className="text-3xl leading-tight font-semibold tracking-tight text-white">
          Nói chuyện và chia sẻ màn hình,
          <br />
          mượt như ngồi cạnh nhau.
        </h2>
        <div className="mt-8 flex flex-col gap-5">
          <Feature
            icon={<IconScreenShare size={18} stroke={1.75} />}
            title="Chia sẻ màn hình 2K 60 FPS"
            text="Mã hóa bằng GPU, người xem nhận đúng chất lượng mạng của họ chịu được."
          />
          <Feature
            icon={<IconWaveSine size={18} stroke={1.75} />}
            title="Lọc tiếng ồn ngay trên máy"
            text="Tiếng quạt, bàn phím bị lọc trước khi rời khỏi máy bạn."
          />
          <Feature
            icon={<IconLock size={18} stroke={1.75} />}
            title="Phòng riêng có mật khẩu"
            text="Ai cũng tạo được phòng; phòng tự biến mất khi mọi người rời đi."
          />
        </div>
      </div>
      <p className="relative text-xs text-teal-100/50">Push-to-talk · Ping từng người · Giao diện sáng và tối</p>
    </aside>
  )
}

function VerifyStep({ email, onBack, initialError }: { email: string; onBack: () => void; initialError: string }) {
  const signedIn = useSession((s) => s.signedIn)
  const [code, setCode] = useState('')
  const [error, setError] = useState(initialError)
  const [info, setInfo] = useState('')
  const [loading, setLoading] = useState(false)
  const [wait, setWait] = useState(RESEND_SECONDS)
  useInterval(() => setWait((w) => Math.max(0, w - 1)), 1000, { autoInvoke: true })

  const submit = async (value = code) => {
    if (value.length !== 6) return
    setLoading(true)
    setError('')
    setInfo('')
    try {
      signedIn(await verifyEmail(email, value))
    } catch (e) {
      setError(describe(e))
      setCode('')
    } finally {
      setLoading(false)
    }
  }

  const resend = async () => {
    setError('')
    setInfo('')
    try {
      await resendCode(email)
      setInfo('Đã gửi mã mới.')
      setWait(RESEND_SECONDS)
    } catch (e) {
      setError(describe(e))
    }
  }

  return (
    <div>
      <span className="flex size-12 items-center justify-center rounded-xl bg-teal-500/12 text-teal-700 dark:text-teal-400">
        <IconMailCheck size={26} stroke={1.75} />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">Kiểm tra email của bạn</h1>
      <p className="mt-2 text-sm text-dim">
        Mã gồm 6 chữ số đã được gửi tới <span className="font-medium text-fg">{email}</span>. Mã có hiệu lực trong 15 phút.
      </p>
      <form
        className="mt-6 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <PinInput
          length={6}
          type="number"
          oneTimeCode
          autoFocus
          placeholder=""
          size="lg"
          value={code}
          onChange={setCode}
          onComplete={(v) => void submit(v)}
          error={!!error}
          aria-label="Mã xác thực"
        />
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {info && <p className="text-sm text-teal-700 dark:text-teal-400">{info}</p>}
        <Button type="submit" fullWidth size="md" loading={loading} disabled={code.length !== 6}>
          Xác nhận
        </Button>
      </form>
      <div className="mt-5 flex items-center justify-between text-sm">
        <Anchor component="button" type="button" size="sm" c="dimmed" onClick={onBack} className="inline-flex items-center gap-1">
          <IconArrowLeft size={14} /> Quay lại
        </Anchor>
        {wait > 0 ? (
          <span className="text-dim tabular-nums">Gửi lại mã sau {wait}s</span>
        ) : (
          <Anchor component="button" type="button" size="sm" onClick={() => void resend()}>
            Gửi lại mã
          </Anchor>
        )}
      </div>
    </div>
  )
}

export function AuthPage() {
  const [mode, setMode] = useState<Mode>('login')
  const [pendingEmail, setPendingEmail] = useState('')
  const [error, setError] = useState('')
  const [verifyError, setVerifyError] = useState('')
  const [loading, setLoading] = useState(false)
  const signedIn = useSession((s) => s.signedIn)

  const form = useForm({
    mode: 'controlled',
    initialValues: { email: '', username: '', password: '' },
    validate: {
      email: (v) => (/^\S+@\S+\.\S+$/.test(v.trim()) ? null : 'Email không hợp lệ'),
      username: (v) => {
        if (mode !== 'register') return null
        const n = [...v.trim()].length
        return n >= 2 && n <= 32 ? null : 'Tên hiển thị phải có từ 2 đến 32 ký tự'
      },
      password: (v) => {
        if (mode !== 'register') return v ? null : 'Nhập mật khẩu'
        return passwordRules.every((r) => r.test(v)) ? null : 'Mật khẩu chưa đáp ứng đủ yêu cầu'
      },
    },
  })

  const password = form.values.password
  const met = passwordRules.filter((r) => r.test(password)).length
  const strength = (met * 100) / passwordRules.length

  const toVerify = (email: string, message = '') => {
    setPendingEmail(email)
    setVerifyError(message)
    setMode('verify')
  }

  const submit = form.onSubmit(async ({ email, username, password }) => {
    setLoading(true)
    setError('')
    const address = email.trim()
    try {
      if (mode === 'login') signedIn(await login(address, password))
      else toVerify((await register(address, username.trim(), password)).email)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'email_unverified') toVerify(address.toLowerCase())
      // The account exists even when its email could not be sent.
      else if (e instanceof ApiError && e.code === 'email_failed' && mode === 'register') toVerify(address.toLowerCase(), describe(e))
      else setError(describe(e))
    } finally {
      setLoading(false)
    }
  })

  const switchMode = () => {
    setMode(mode === 'login' ? 'register' : 'login')
    setError('')
    form.clearErrors()
  }

  return (
    <div className="flex h-full bg-app">
      <BrandPanel />
      <main className="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className="flex items-center justify-between p-4 lg:justify-end">
          <span className="lg:hidden">
            <Logo />
          </span>
          <ColorSchemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-16">
          <div className="w-full max-w-[380px]">
            {mode === 'verify' ? (
              <VerifyStep
                key={pendingEmail}
                email={pendingEmail}
                initialError={verifyError}
                onBack={() => {
                  setMode('login')
                  setError('')
                }}
              />
            ) : (
              <>
                <h1 className="text-2xl font-semibold tracking-tight">{mode === 'login' ? 'Chào mừng trở lại' : 'Tạo tài khoản'}</h1>
                <p className="mt-1.5 text-sm text-dim">
                  {mode === 'login' ? 'Chưa có tài khoản? ' : 'Đã có tài khoản? '}
                  <Anchor size="sm" component="button" type="button" onClick={switchMode} fw={500}>
                    {mode === 'login' ? 'Đăng ký' : 'Đăng nhập'}
                  </Anchor>
                </p>

                <form onSubmit={submit} noValidate className="mt-7 flex flex-col gap-4">
                  <TextInput label="Email" placeholder="ban@email.com" autoComplete="email" size="md" required {...form.getInputProps('email')} />
                  {mode === 'register' && (
                    <TextInput
                      label="Tên hiển thị"
                      description="Có thể đổi bất cứ lúc nào"
                      autoComplete="nickname"
                      size="md"
                      required
                      {...form.getInputProps('username')}
                    />
                  )}
                  <PasswordInput
                    label="Mật khẩu"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    size="md"
                    required
                    {...form.getInputProps('password')}
                  />
                  {mode === 'register' && password && (
                    <div>
                      <Progress
                        color={met === passwordRules.length ? 'teal' : met > 2 ? 'yellow' : 'red'}
                        value={strength}
                        size={4}
                        mb="xs"
                      />
                      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                        {passwordRules.map((rule) => (
                          <PasswordRequirement key={rule.label} label={rule.label} meets={rule.test(password)} />
                        ))}
                      </div>
                    </div>
                  )}
                  {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
                  <Button type="submit" fullWidth size="md" loading={loading} mt={4}>
                    {mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
                  </Button>
                  {mode === 'register' && (
                    <p className="text-center text-xs text-dim">Bạn sẽ nhận một mã qua email để xác thực tài khoản.</p>
                  )}
                </form>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
