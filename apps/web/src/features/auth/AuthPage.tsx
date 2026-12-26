import {
  ApiError,
  isStrongPassword,
  login,
  needsTwoStep,
  register,
  resendCode,
  verifyEmail,
} from "@drgn/core/api/auth";
import { useSession } from "@drgn/core/session";
import {
  Anchor,
  Button,
  PasswordInput,
  PinInput,
  TextInput,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { useInterval } from "@mantine/hooks";
import {
  IconArrowLeft,
  IconLock,
  IconMailCheck,
  IconScreenShare,
  IconWaveSine,
} from "@tabler/icons-react";
import { useState, type ReactNode } from "react";
import { ColorSchemeToggle } from "../../components/ColorSchemeToggle";
import { LanguageToggle } from "../../components/LanguageToggle";
import { DragonMark, Logo } from "../../components/Logo";
import { PasswordStrength } from "../../components/PasswordStrength";
import { t, useT } from "../../i18n";
import { describeAuthError as describe } from "../../i18n/errors";
import {
  ForgotStep,
  TwoStepStep,
  type PendingSignIn,
} from "./RecoverySteps";

type Mode = "login" | "register" | "verify" | "forgot" | "twoStep";

const RESEND_SECONDS = 60;

function Feature({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="flex gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-teal-200">
        {icon}
      </span>
      <div>
        <div className="font-medium text-white">{title}</div>
        <div className="text-sm text-teal-100/70">{text}</div>
      </div>
    </div>
  );
}

function BrandPanel() {
  const T = useT().auth.brand;
  return (
    <aside className="relative hidden w-[44%] max-w-xl shrink-0 flex-col justify-between overflow-hidden bg-teal-900 p-10 lg:flex dark:bg-teal-950">
      <DragonMark
        size={460}
        waves={false}
        className="pointer-events-none absolute -right-24 -bottom-16 text-white/[0.06]"
      />
      <a href="/" className="inline-flex items-center gap-2 text-white">
        <DragonMark size={30} className="text-teal-300" />
        <span className="text-[17px] font-semibold tracking-tight">
          drgn voice
        </span>
      </a>
      <div className="relative">
        <h2 className="text-3xl leading-tight font-semibold tracking-tight text-white">
          {T.headline1}
          <br />
          {T.headline2}
        </h2>
        <div className="mt-8 flex flex-col gap-5">
          <Feature
            icon={<IconScreenShare size={18} stroke={1.75} />}
            title={T.screenTitle}
            text={T.screenText}
          />
          <Feature
            icon={<IconWaveSine size={18} stroke={1.75} />}
            title={T.noiseTitle}
            text={T.noiseText}
          />
          <Feature
            icon={<IconLock size={18} stroke={1.75} />}
            title={T.roomsTitle}
            text={T.roomsText}
          />
        </div>
      </div>
      <p className="relative text-xs text-teal-100/50">{T.footer}</p>
    </aside>
  );
}

function VerifyStep({
  email,
  onBack,
  initialError,
}: {
  email: string;
  onBack: () => void;
  initialError: string;
}) {
  const signedIn = useSession((s) => s.signedIn);
  const T = useT().auth.verify;
  const [code, setCode] = useState("");
  const [error, setError] = useState(initialError);
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);
  useInterval(() => setWait((w) => Math.max(0, w - 1)), 1000, {
    autoInvoke: true,
  });

  const submit = async (value = code) => {
    if (value.length !== 6) return;
    setLoading(true);
    setError("");
    setInfo("");
    try {
      signedIn(await verifyEmail(email, value));
    } catch (e) {
      setError(describe(e));
      setCode("");
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    setError("");
    setInfo("");
    try {
      await resendCode(email);
      setInfo(t().auth.verify.resent);
      setWait(RESEND_SECONDS);
    } catch (e) {
      setError(describe(e));
    }
  };

  return (
    <div>
      <span className="flex size-12 items-center justify-center rounded-xl bg-teal-500/12 text-teal-700 dark:text-teal-400">
        <IconMailCheck size={26} stroke={1.75} />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight">{T.title}</h1>
      <p className="mt-2 text-sm text-dim">
        {T.sentTo} <span className="font-medium text-fg">{email}</span>.{" "}
        {T.validity}
      </p>
      <form
        className="mt-6 flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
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
          aria-label={T.codeLabel}
        />
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}
        {info && (
          <p className="text-sm text-teal-700 dark:text-teal-400">{info}</p>
        )}
        <Button
          type="submit"
          fullWidth
          size="md"
          loading={loading}
          disabled={code.length !== 6}
        >
          {T.confirm}
        </Button>
      </form>
      <div className="mt-5 flex items-center justify-between text-sm">
        <Anchor
          component="button"
          type="button"
          size="sm"
          c="dimmed"
          onClick={onBack}
          className="inline-flex items-center gap-1"
        >
          <IconArrowLeft size={14} /> {T.back}
        </Anchor>
        {wait > 0 ? (
          <span className="text-dim tabular-nums">{T.resendIn(wait)}</span>
        ) : (
          <Anchor
            component="button"
            type="button"
            size="sm"
            onClick={() => void resend()}
          >
            {T.resend}
          </Anchor>
        )}
      </div>
    </div>
  );
}

export function AuthPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [pendingEmail, setPendingEmail] = useState("");
  const [error, setError] = useState("");
  const [verifyError, setVerifyError] = useState("");
  const [pendingSignIn, setPendingSignIn] = useState<PendingSignIn | null>(null);
  const [loading, setLoading] = useState(false);
  const signedIn = useSession((s) => s.signedIn);
  const T = useT().auth;

  const form = useForm({
    mode: "controlled",
    initialValues: { email: "", username: "", password: "" },
    validate: {
      email: (v) =>
        /^\S+@\S+\.\S+$/.test(v.trim()) ? null : t().auth.invalidEmail,
      username: (v) => {
        if (mode !== "register") return null;
        const n = [...v.trim()].length;
        return n >= 2 && n <= 32 ? null : t().auth.nameLength;
      },
      password: (v) => {
        if (mode !== "register") return v ? null : t().auth.enterPassword;
        return isStrongPassword(v) ? null : t().auth.passwordRulesUnmet;
      },
    },
  });

  const toVerify = (email: string, message = "") => {
    setPendingEmail(email);
    setVerifyError(message);
    setMode("verify");
  };

  const toTwoStep = (signIn: PendingSignIn) => {
    setPendingSignIn(() => signIn);
    setMode("twoStep");
  };

  const toLogin = () => {
    setPendingSignIn(null);
    setMode("login");
    setError("");
  };

  const submit = form.onSubmit(async ({ email, username, password }) => {
    setLoading(true);
    setError("");
    const address = email.trim();
    try {
      if (mode === "login") signedIn(await login(address, password));
      else toVerify((await register(address, username.trim(), password)).email);
    } catch (e) {
      if (e instanceof ApiError && e.code === "email_unverified")
        toVerify(address.toLowerCase());
      else if (needsTwoStep(e))
        toTwoStep((totp) => login(address, password, totp));
      // The account exists even when its email could not be sent.
      else if (
        e instanceof ApiError &&
        e.code === "email_failed" &&
        mode === "register"
      )
        toVerify(address.toLowerCase(), describe(e));
      else setError(describe(e));
    } finally {
      setLoading(false);
    }
  });

  const switchMode = () => {
    setMode(mode === "login" ? "register" : "login");
    setError("");
    form.clearErrors();
  };

  return (
    <div className="flex h-full bg-app">
      <BrandPanel />
      <main className="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className="flex items-center justify-between p-4 lg:justify-end">
          <a href="/" className="lg:hidden" aria-label={T.home}>
            <Logo />
          </a>
          <div className="flex items-center">
            <LanguageToggle />
            <ColorSchemeToggle />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-16">
          <div className="w-full max-w-[380px]">
            {mode === "verify" ? (
              <VerifyStep
                key={pendingEmail}
                email={pendingEmail}
                initialError={verifyError}
                onBack={toLogin}
              />
            ) : mode === "forgot" ? (
              <ForgotStep
                initialEmail={form.values.email}
                onTwoStep={toTwoStep}
                onBack={toLogin}
              />
            ) : mode === "twoStep" && pendingSignIn ? (
              <TwoStepStep signIn={pendingSignIn} onBack={toLogin} />
            ) : (
              <>
                <h1 className="text-2xl font-semibold tracking-tight">
                  {mode === "login" ? T.welcomeBack : T.createAccount}
                </h1>
                <p className="mt-1.5 text-sm text-dim">
                  {mode === "login" ? T.noAccount : T.haveAccount}
                  <Anchor
                    size="sm"
                    component="button"
                    type="button"
                    onClick={switchMode}
                    fw={500}
                  >
                    {mode === "login" ? T.register : T.signIn}
                  </Anchor>
                </p>

                <form
                  onSubmit={submit}
                  noValidate
                  className="mt-7 flex flex-col gap-4"
                >
                  <TextInput
                    label={T.email}
                    placeholder={T.emailPlaceholder}
                    autoComplete="email"
                    size="md"
                    required
                    {...form.getInputProps("email")}
                  />
                  {mode === "register" && (
                    <TextInput
                      label={T.displayName}
                      description={T.displayNameHint}
                      autoComplete="nickname"
                      size="md"
                      required
                      {...form.getInputProps("username")}
                    />
                  )}
                  <PasswordInput
                    label={T.password}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    size="md"
                    required
                    {...form.getInputProps("password")}
                  />
                  {mode === "register" && (
                    <PasswordStrength password={form.values.password} />
                  )}
                  {error && (
                    <p className="text-sm text-red-600 dark:text-red-400">
                      {error}
                    </p>
                  )}
                  <Button
                    type="submit"
                    fullWidth
                    size="md"
                    loading={loading}
                    mt={4}
                  >
                    {mode === "login" ? T.signIn : T.createAccount}
                  </Button>
                  {mode === "login" && (
                    <Anchor
                      size="sm"
                      component="button"
                      type="button"
                      c="dimmed"
                      onClick={() => setMode("forgot")}
                      className="self-center"
                    >
                      {T.forgot.link}
                    </Anchor>
                  )}
                  {mode === "register" && (
                    <p className="text-center text-xs text-dim">
                      {T.codeNotice}
                    </p>
                  )}
                </form>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
