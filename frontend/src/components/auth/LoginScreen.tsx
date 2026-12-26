import { useState, type FormEvent, type ReactNode } from 'react'
import {
  AlertCircle,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  LockKeyhole,
  LogIn,
  Mail,
  Scale,
  ShieldCheck,
  WifiOff,
} from 'lucide-react'
import { useFirebaseAuth } from '../../auth/FirebaseAuthContext'
import { errorMessage, isCloudWorkspaceMode } from '../../services/api'
import { getFirebaseAuthErrorCode } from '../../services/firebase'
import { Button } from '../ui/Button'
import { InlineNotice } from '../ui/Feedback'

const featureHighlights = [
  {
    icon: FileText,
    title: 'Structured invoicing',
    description: 'Template-driven fee invoices with automatic totals, tax handling and print-ready PDFs.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure sign-in',
    description: 'Protected by Firebase Authentication with email and password access for your workspace.',
  },
  {
    icon: LockKeyhole,
    title: 'Workspace you control',
    description: 'Use the shared cloud workspace or keep records local to this computer, depending on your setup.',
  },
]

function BrandMark() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-[#101c35] shadow-lg shadow-black/20">
        <Scale size={24} strokeWidth={2.4} />
      </div>
      <div>
        <p className="text-lg font-bold tracking-wide text-white">AdvocateDesk</p>
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">Invoice Management</p>
      </div>
    </div>
  )
}

export default function LoginScreen() {
  const firebaseAuth = useFirebaseAuth()
  const cloudMode = isCloudWorkspaceMode()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)

  function clearError() {
    setError(null)
    setErrorCode(null)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    clearError()
    if (!email.trim()) {
      setError('Enter your email address.')
      return
    }
    if (!password) {
      setError('Enter your password.')
      return
    }
    if (!firebaseAuth.isOnline) {
      setError(
        'You are offline. Connect to the internet to sign in. Previously signed-in users can continue using AdvocateDesk offline.',
      )
      return
    }
    setBusy(true)
    try {
      await firebaseAuth.signIn(email, password)
      setPassword('')
    } catch (err) {
      setError(errorMessage(err))
      setErrorCode(getFirebaseAuthErrorCode(err) || null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="auth-panel relative hidden overflow-hidden px-10 py-12 text-white lg:flex lg:flex-col lg:justify-between xl:px-16 xl:py-14">
        <div className="auth-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -right-28 top-1/3 h-80 w-80 rounded-full border border-white/10"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -right-12 top-[calc(33%+80px)] h-40 w-40 rounded-full border border-amber-400/20"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <BrandMark />
        </div>

        <div className="relative z-10 max-w-xl py-12">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
            Legal billing workspace
          </p>
          <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight text-white xl:text-4xl">
            Invoicing made precise for advocates and their clients.
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-slate-300">
            Prepare professional fee invoices, manage advocates and banks, track payments, and export print-ready PDFs
            from one secure workspace.
          </p>

          <ul className="mt-9 space-y-5">
            {featureHighlights.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex items-start gap-3.5">
                <span className="mt-0.5 shrink-0 rounded-lg bg-white/10 p-1.5 text-amber-300">
                  <Icon size={16} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-white">{title}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">{description}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-slate-500">
          © {new Date().getFullYear()} AdvocateDesk · Professional invoice management for legal practices
        </p>
      </aside>

      <main className="flex min-h-screen flex-col bg-slate-50">
        <div className="auth-panel relative overflow-hidden px-5 pb-12 pt-6 text-white lg:hidden">
          <div className="auth-grid pointer-events-none absolute inset-0" aria-hidden="true" />
          <div className="relative">
            <BrandMark />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-300">
              Professional fee invoicing for advocates, banks and companies.
            </p>
          </div>
        </div>

        <div className="relative -mt-6 flex flex-1 items-start justify-center px-4 pb-10 sm:px-6 lg:mt-0 lg:items-center lg:px-10 lg:py-12">
          <div className="w-full max-w-[430px]">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xl shadow-slate-900/[0.06] sm:p-8">
              <div className="mb-6">
                <h2 className="text-2xl font-bold tracking-tight text-slate-900">Sign in</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
                  {cloudMode
                    ? 'Use your Firebase email and password to access the shared cloud workspace.'
                    : 'Use your Firebase email and password. Local records stay on this computer.'}
                </p>
              </div>

              {!firebaseAuth.isOnline && (
                <div className="mb-5">
                  <InlineNotice tone="warning" title="You are offline">
                    {cloudMode
                      ? 'The shared cloud workspace requires an internet connection and a live Firebase sign-in.'
                      : 'A new sign-in requires an internet connection. If you have signed in on this computer before, reopen the app to use your offline session.'}
                  </InlineNotice>
                </div>
              )}

              <form className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
                <div className="space-y-1.5">
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail
                      size={16}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="login-email"
                      autoFocus
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value)
                        if (error || errorCode) clearError()
                      }}
                      placeholder="name@example.com"
                      required
                      disabled={busy}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? 'login-error' : undefined}
                      className="form-input h-11 pl-10"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <div className="relative">
                    <KeyRound
                      size={16}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value)
                        if (error || errorCode) clearError()
                      }}
                      placeholder="Enter your password"
                      required
                      disabled={busy}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? 'login-error' : undefined}
                      className="form-input h-11 pl-10 pr-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      disabled={busy}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    id="login-error"
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
                  >
                    <AlertCircle size={17} className="mt-0.5 shrink-0 text-rose-500" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="break-words leading-relaxed">{error}</p>
                      {errorCode && (
                        <p className="mt-1 break-all font-mono text-[11px] text-rose-500">
                          Firebase error code: {errorCode}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <Button
                  type="submit"
                  loading={busy}
                  disabled={!firebaseAuth.isOnline}
                  className="h-11 w-full text-sm"
                  icon={<LogIn size={17} />}
                >
                  {busy ? 'Signing in…' : 'Sign In'}
                </Button>
              </form>
            </div>

            <p className="mt-5 flex items-start justify-center gap-1.5 px-2 text-center text-[11px] leading-relaxed text-slate-400">
              <ShieldCheck size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>
                {cloudMode
                  ? 'Cloud mode requires a live Firebase sign-in and internet connection. Shared records are stored in Supabase and never fall back to local Browser Demo data.'
                  : 'Your first sign-in requires internet access. After that, AdvocateDesk can reopen offline on this computer using your saved session.'}
              </span>
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}

function AuthScreenCard({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'warning' | 'danger'
}) {
  const border = {
    neutral: 'border-slate-200',
    warning: 'border-amber-200',
    danger: 'border-rose-200',
  }[tone]

  return (
    <div className="auth-panel flex min-h-screen items-center justify-center p-4 sm:p-6">
      <div className={`relative w-full max-w-lg rounded-2xl border bg-white p-6 shadow-2xl shadow-black/20 sm:p-8 ${border}`}>
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-[#101c35]">
            <Scale size={22} strokeWidth={2.4} />
          </div>
          <div>
            <p className="text-base font-bold tracking-wide text-slate-900">AdvocateDesk</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Invoice Management</p>
          </div>
        </div>
        {children}
      </div>
    </div>
  )
}

export function FirebaseSetupScreen({
  missingEnvVars,
  onRetry,
}: {
  missingEnvVars: string[]
  onRetry: () => void
}) {
  return (
    <AuthScreenCard tone="warning">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <WifiOff size={21} />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Firebase Authentication is not configured</h1>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Add the Firebase Web App values to <code className="rounded bg-slate-100 px-1.5 py-0.5">frontend/.env</code>{' '}
        (see <code className="rounded bg-slate-100 px-1.5 py-0.5">frontend/.env.example</code>) and restart the app.
      </p>
      {missingEnvVars.length > 0 && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Missing variables</p>
          <ul className="mt-2 space-y-1 font-mono text-xs text-slate-700">
            {missingEnvVars.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Only use client-side Firebase web configuration values. Never place Firebase Admin credentials or service account
        keys in the app.
      </p>
      <Button className="mt-5 w-full sm:w-auto" onClick={onRetry}>
        Check Again
      </Button>
    </AuthScreenCard>
  )
}

export function FirebaseAuthErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <AuthScreenCard tone="danger">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
          <AlertCircle size={21} />
        </div>
        <h1 className="text-lg font-bold text-slate-900">AdvocateDesk could not verify sign-in</h1>
      </div>
      <p className="mt-3 break-words text-sm leading-relaxed text-slate-600">{message}</p>
      <Button className="mt-5 w-full sm:w-auto" onClick={onRetry}>
        Try Again
      </Button>
    </AuthScreenCard>
  )
}
