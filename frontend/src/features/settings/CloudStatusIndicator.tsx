import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react'
import { FIRESTORE_WORKSPACE_ID } from '@advocatedesk/shared'
import { useFirebaseAuth } from '../../auth/FirebaseAuthContext'
import {
  checkFirestoreWorkspaceAccess,
  type FirestoreCloudStatus,
  type FirestoreConnectionResult,
} from '../../services/firestore'
import {
  checkCloudWorkspaceConnection,
  type CloudConnectionResult,
  type CloudConnectionStatus,
} from '../../services/cloudApi'
import { getCloudConfigStatus } from '../../services/cloudConfig'
import { Button } from '../../components/ui/Button'
import { isCloudWorkspaceMode, isWebPreviewMode } from '../../services/api'

function statusPresentation(status: FirestoreCloudStatus) {
  switch (status) {
    case 'not-configured':
      return {
        label: 'Not configured',
        Icon: CloudOff,
        iconBox: 'bg-slate-100 text-slate-500',
        badge: 'bg-slate-100 text-slate-600',
        message: 'Firebase Web App configuration is missing. Local data remains available.',
      }
    case 'checking':
      return {
        label: 'Checking connection',
        Icon: Loader2,
        iconBox: 'bg-blue-50 text-blue-700',
        badge: 'bg-blue-50 text-blue-700',
        message: 'Verifying the Firebase session and workspace membership…',
      }
    case 'connected':
      return {
        label: 'Connected',
        Icon: CheckCircle2,
        iconBox: 'bg-emerald-50 text-emerald-700',
        badge: 'bg-emerald-50 text-emerald-700',
        message: 'Authenticated read succeeded for the shared AdvocateDesk workspace.',
      }
    case 'offline':
      return {
        label: 'Offline',
        Icon: WifiOff,
        iconBox: 'bg-amber-50 text-amber-700',
        badge: 'bg-amber-50 text-amber-700',
        message: 'The cloud workspace is unavailable right now. Local data remains available.',
      }
    case 'authentication-required':
      return {
        label: 'Authentication required',
        Icon: ShieldCheck,
        iconBox: 'bg-amber-50 text-amber-700',
        badge: 'bg-amber-50 text-amber-700',
        message: 'A live Firebase sign-in is required. Offline-cache sessions cannot access Firestore.',
      }
    case 'access-denied':
      return {
        label: 'Access denied',
        Icon: CloudOff,
        iconBox: 'bg-rose-50 text-rose-700',
        badge: 'bg-rose-50 text-rose-700',
        message: 'Your account is not an active member of the AdvocateDesk workspace.',
      }
    case 'error':
    default:
      return {
        label: 'Error',
        Icon: AlertCircle,
        iconBox: 'bg-rose-50 text-rose-700',
        badge: 'bg-rose-50 text-rose-700',
        message: 'Unable to verify the cloud workspace. Local data remains available.',
      }
  }
}

function supabasePresentation(status: CloudConnectionStatus) {
  switch (status) {
    case 'checking':
      return {
        label: 'Checking connection',
        Icon: Loader2,
        iconBox: 'bg-blue-50 text-blue-700',
        badge: 'bg-blue-50 text-blue-700',
        message: 'Verifying the live Firebase session with the shared Supabase workspace…',
      }
    case 'connected':
      return {
        label: 'Connected',
        Icon: CheckCircle2,
        iconBox: 'bg-emerald-50 text-emerald-700',
        badge: 'bg-emerald-50 text-emerald-700',
        message: 'Live Firebase session verified. Shared records are read from and written to Supabase.',
      }
    case 'offline':
      return {
        label: 'Offline',
        Icon: WifiOff,
        iconBox: 'bg-amber-50 text-amber-700',
        badge: 'bg-amber-50 text-amber-700',
        message: 'The shared cloud workspace requires internet access. Cloud operations are unavailable offline.',
      }
    case 'authentication-required':
      return {
        label: 'Authentication required',
        Icon: ShieldCheck,
        iconBox: 'bg-amber-50 text-amber-700',
        badge: 'bg-amber-50 text-amber-700',
        message: 'Sign in with Firebase on an internet connection. Cloud mode never uses Browser Demo localStorage data.',
      }
    case 'access-denied':
      return {
        label: 'Access denied',
        Icon: CloudOff,
        iconBox: 'bg-rose-50 text-rose-700',
        badge: 'bg-rose-50 text-rose-700',
        message: 'Your account is not an active member of this shared AdvocateDesk workspace.',
      }
    case 'error':
    default:
      return {
        label: 'Error',
        Icon: AlertCircle,
        iconBox: 'bg-rose-50 text-rose-700',
        badge: 'bg-rose-50 text-rose-700',
        message: 'Unable to verify the shared cloud workspace. Check the configuration and try again.',
      }
  }
}

function SupabaseCloudStatus() {
  const firebaseAuth = useFirebaseAuth()
  const config = getCloudConfigStatus()
  const [result, setResult] = useState<CloudConnectionResult | null>(null)
  const [checking, setChecking] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    if (!config.ready) {
      setChecking(false)
      setResult(null)
      return () => {
        cancelled = true
      }
    }
    if (firebaseAuth.status === 'loading') {
      setChecking(true)
      setResult(null)
      return () => {
        cancelled = true
      }
    }
    if (firebaseAuth.status !== 'authenticated' || firebaseAuth.mode !== 'firebase' || !firebaseAuth.isOnline) {
      setChecking(false)
      setResult({
        status: firebaseAuth.status === 'unauthenticated' ? 'authentication-required' : 'offline',
        workspaceId: 'advocatedesk',
        message:
          firebaseAuth.status === 'unauthenticated'
            ? 'Sign in with Firebase to access the shared cloud workspace.'
            : 'A live Firebase session and internet connection are required for the shared cloud workspace.',
        checkedAt: new Date().toISOString(),
      })
      return () => {
        cancelled = true
      }
    }
    setChecking(true)
    void checkCloudWorkspaceConnection()
      .then((next) => {
        if (cancelled) return
        setResult(next)
        setChecking(false)
      })
      .catch(() => {
        if (cancelled) return
        setResult({
          status: 'error',
          workspaceId: 'advocatedesk',
          message: 'Unable to verify the shared cloud workspace. Check the configuration and try again.',
          checkedAt: new Date().toISOString(),
        })
        setChecking(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    config.ready,
    firebaseAuth.status,
    firebaseAuth.mode,
    firebaseAuth.isOnline,
    firebaseAuth.user?.uid,
    reloadToken,
  ])

  const status: CloudConnectionStatus = checking || !result ? 'checking' : result.status
  const presentation = supabasePresentation(status)
  const Icon = presentation.Icon
  const message = checking || !result ? presentation.message : result.message

  if (!config.ready) {
    return (
      <section className="rounded-xl border border-rose-200 bg-rose-50/40 p-4" aria-live="polite">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-rose-50 p-2.5 text-rose-700">
            <CloudOff size={20} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-2 font-semibold text-slate-900">
                <Cloud size={17} className="text-slate-400" />
                Shared cloud workspace (Supabase)
              </h3>
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                Configuration blocked
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Cloud mode is enabled but its browser configuration is invalid. Browser Demo localStorage data is not used.
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-rose-800">
              {(config.issueMessages.length > 0 ? config.issueMessages : ['Cloud configuration is incomplete.']).map(
                (item) => (
                  <li key={item}>{item}</li>
                ),
              )}
            </ul>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className="rounded-xl border border-slate-200 p-4" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className={`rounded-xl p-2.5 ${presentation.iconBox}`}>
            <Icon size={20} className={status === 'checking' ? 'animate-spin' : ''} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-2 font-semibold text-slate-900">
                <Cloud size={17} className="text-slate-400" />
                Shared cloud workspace (Supabase)
              </h3>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${presentation.badge}`}>
                {presentation.label}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">{message}</p>
            {result && !checking && (
              <p className="mt-1 text-[11px] text-slate-400">
                Workspace: <span className="font-mono">{result.workspaceId}</span>
                {result.role ? ` · Role: ${result.role}` : ''}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={checking}
          onClick={() => setReloadToken((value) => value + 1)}
          icon={<RefreshCw size={14} />}
        >
          Check Again
        </Button>
      </div>
      <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-500">
        Cloud mode is enabled. Advocates, companies, invoices, expenses, audit history and eligible settings are stored in
        Supabase PostgreSQL with private PDFs in Supabase Storage. Writes require live Firebase Authentication and an
        internet connection; cloud restore is disabled. Local-only PIN lock and seed metadata are not stored in the cloud.
      </p>
    </section>
  )
}

function FirestoreCloudStatusCard() {
  const firebaseAuth = useFirebaseAuth()
  const browserDemo = isWebPreviewMode()
  const [result, setResult] = useState<FirestoreConnectionResult | null>(null)
  const [checking, setChecking] = useState(true)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    setChecking(true)

    // Wait for the existing Firebase Auth listener to settle before probing.
    // This avoids briefly showing "Authentication required" during startup.
    if (firebaseAuth.status === 'loading') {
      setResult(null)
      return () => {
        cancelled = true
      }
    }

    void checkFirestoreWorkspaceAccess({
      status: firebaseAuth.status,
      mode: firebaseAuth.mode,
      isOnline: firebaseAuth.isOnline,
      uid: firebaseAuth.user?.uid ?? null,
    })
      .then((next) => {
        if (cancelled) return
        setResult(next)
        setChecking(false)
      })
      .catch(() => {
        if (cancelled) return
        setResult({
          status: 'error',
          message: 'Unable to verify the cloud workspace. Local data remains available.',
          workspaceId: FIRESTORE_WORKSPACE_ID,
          checkedAt: new Date().toISOString(),
        })
        setChecking(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    firebaseAuth.status,
    firebaseAuth.mode,
    firebaseAuth.isOnline,
    firebaseAuth.user?.uid,
    reloadToken,
  ])

  const status: FirestoreCloudStatus = checking || !result ? 'checking' : result.status
  const presentation = statusPresentation(status)
  const Icon = presentation.Icon
  const message = checking || !result ? presentation.message : result.message

  return (
    <section className="rounded-xl border border-slate-200 p-4" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className={`rounded-xl p-2.5 ${presentation.iconBox}`}>
            <Icon size={20} className={status === 'checking' ? 'animate-spin' : ''} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-2 font-semibold text-slate-900">
                <Cloud size={17} className="text-slate-400" />
                Cloud workspace
              </h3>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${presentation.badge}`}>
                {presentation.label}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">{message}</p>
            {result && !checking && (result.status === 'connected' || result.status === 'error') && (
              <p className="mt-1 text-[11px] text-slate-400">
                Workspace: <span className="font-mono">{result.workspaceId}</span>
                {result.role ? ` · Role: ${result.role}` : ''}
                {result.code ? ` · Code: ${result.code}` : ''}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={checking}
          onClick={() => setReloadToken((value) => value + 1)}
          icon={<RefreshCw size={14} />}
        >
          Check Again
        </Button>
      </div>
      <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-500">
        {browserDemo
          ? 'This is a read-only cloud status check. Browser Demo records are stored only in this browser (localStorage) on this device and are not synchronized to Firestore or shared with other users.'
          : 'This is a read-only status check. Phase 5A does not synchronize or upload local records. SQLite remains the primary operational database and local features stay available regardless of cloud status.'}
      </p>
    </section>
  )
}

export default function CloudStatusIndicator() {
  return isCloudWorkspaceMode() ? <SupabaseCloudStatus /> : <FirestoreCloudStatusCard />
}
