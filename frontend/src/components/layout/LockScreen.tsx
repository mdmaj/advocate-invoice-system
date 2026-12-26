import { useState } from 'react'
import { AlertCircle, Eye, EyeOff, KeyRound, Lock, LogOut, Scale, ShieldCheck } from 'lucide-react'
import type { AuthStatus } from '@advocatedesk/shared'
import { useFirebaseAuth } from '../../auth/FirebaseAuthContext'
import { getApi, errorMessage } from '../../services/api'
import { Button } from '../ui/Button'

export default function LockScreen({
  status,
  onUnlocked,
}: {
  status: AuthStatus
  onUnlocked: (status: AuthStatus) => void
}) {
  const firebaseAuth = useFirebaseAuth()
  const [pin, setPin] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (busy) return
    if (!pin.trim()) {
      setError('Enter your administrator PIN to continue.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const next = await getApi().auth.unlock(pin)
      setPin('')
      onUnlocked(next)
    } catch (err) {
      setError(errorMessage(err))
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-panel flex min-h-screen items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl shadow-black/20 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-[#101c35]">
              <Scale size={24} strokeWidth={2.4} />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-wide text-slate-900">AdvocateDesk</h1>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Invoice Management</p>
            </div>
          </div>

          <div className="mt-6 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="shrink-0 rounded-lg bg-[#172746] p-2 text-white">
              <Lock size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Workspace locked</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                Enter the {status.hasPin ? 'administrator PIN' : 'PIN'} to unlock your local records.
              </p>
            </div>
          </div>

          <form
            className="mt-5 space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <div className="space-y-1.5">
              <label htmlFor="lock-pin" className="block text-xs font-semibold text-slate-700">
                Administrator PIN
              </label>
              <div className="relative">
                <KeyRound
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="lock-pin"
                  autoFocus
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  value={pin}
                  disabled={busy}
                  onChange={(event) => {
                    setPin(event.target.value.replace(/\D/g, '').slice(0, 12))
                    if (error) setError(null)
                  }}
                  placeholder="Enter PIN"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'lock-error' : undefined}
                  className="form-input h-11 pl-10 pr-11 tracking-[0.3em] placeholder:tracking-normal"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((visible) => !visible)}
                  aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                  aria-pressed={showPin}
                  disabled={busy}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {showPin ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {error && (
              <div
                id="lock-error"
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
              >
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-500" aria-hidden="true" />
                <p className="min-w-0 break-words leading-relaxed">{error}</p>
              </div>
            )}

            <Button type="submit" loading={busy} className="h-11 w-full" icon={<ShieldCheck size={17} />}>
              Unlock Workspace
            </Button>
          </form>

          <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
            <span className="min-w-0 truncate">
              Signed in as{' '}
              <strong className="font-semibold text-slate-700">{firebaseAuth.user?.email || 'Firebase user'}</strong>
            </span>
            <button
              type="button"
              onClick={() => void firebaseAuth.signOut()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-1 py-0.5 font-semibold text-slate-600 transition hover:text-slate-900"
            >
              <LogOut size={13} /> Sign out
            </button>
          </div>
        </div>

        <p className="mt-4 px-2 text-center text-[11px] leading-relaxed text-slate-400">
          Your data stays on this computer. If you forget the PIN, the workspace can only be reset by restoring a backup.
        </p>
      </div>
    </div>
  )
}
