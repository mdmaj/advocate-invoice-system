import { useState } from 'react'
import { KeyRound, Lock, Scale, ShieldCheck } from 'lucide-react'
import type { AuthStatus } from '../../types'
import { getApi, errorMessage } from '../../services/api'
import { Button } from '../ui/Button'

export default function LockScreen({
  status,
  onUnlocked,
}: {
  status: AuthStatus
  onUnlocked: (status: AuthStatus) => void
}) {
  const [pin, setPin] = useState('')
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
    <div className="flex min-h-screen items-center justify-center bg-[#101c35] p-5">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400 text-[#101c35]">
            <Scale size={26} strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-wide text-slate-900">AdvocateDesk</h1>
            <p className="text-[10px] uppercase tracking-[2px] text-slate-500">Invoice Management</p>
          </div>
        </div>

        <div className="mt-8 flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="rounded-xl bg-[#172746] p-2.5 text-white">
            <Lock size={20} />
          </div>
          <div>
            <p className="font-semibold text-slate-900">Workspace locked</p>
            <p className="text-xs text-slate-500">Enter the {status.hasPin ? 'administrator PIN' : 'PIN'} to unlock your local records.</p>
          </div>
        </div>

        <form
          className="mt-6 space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600">Administrator PIN</span>
            <div className="relative">
              <KeyRound size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                autoFocus
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="Enter PIN"
                className="form-input pl-9 tracking-[0.35em]"
              />
            </div>
          </label>

          {error && (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
              {error}
            </p>
          )}

          <Button type="submit" loading={busy} className="w-full" icon={<ShieldCheck size={17} />}>
            Unlock Workspace
          </Button>
        </form>

        <p className="mt-6 text-center text-[11px] leading-relaxed text-slate-400">
          Your data stays on this computer. If you forget the PIN, the workspace can only be reset by restoring a backup.
        </p>
      </div>
    </div>
  )
}
