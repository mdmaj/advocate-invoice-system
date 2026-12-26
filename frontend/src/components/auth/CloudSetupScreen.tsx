import { CloudOff, RefreshCw } from 'lucide-react'
import { getCloudConfigStatus } from '../../services/cloudConfig'
import { Button } from '../ui/Button'

/**
 * Shown when the shared Supabase cloud workspace is explicitly enabled but its
 * browser configuration is invalid. It lists safe issue descriptions only and
 * never displays raw environment values.
 */
export default function CloudSetupScreen({ onRetry }: { onRetry?: () => void }) {
  const status = getCloudConfigStatus()
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-xl rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-rose-50 p-2.5 text-rose-700">
            <CloudOff size={20} />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-slate-900">Shared cloud workspace is not configured correctly</h1>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Cloud mode was explicitly enabled, so Browser Demo localStorage data is not used. Fix the configuration
              issues below and rebuild or redeploy the web app.
            </p>
          </div>
        </div>
        <ul className="mt-4 list-disc space-y-2 rounded-xl border border-rose-100 bg-rose-50/50 p-4 pl-8 text-sm text-rose-900">
          {(status.issueMessages.length > 0
            ? status.issueMessages
            : ['Cloud workspace configuration is incomplete.']
          ).map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Only the Supabase project URL and publishable/anon key belong in browser <code>VITE_*</code> variables. Rotate
          any secret or service-role key that was placed in a browser variable and keep migration credentials server-side.
        </p>
        {onRetry && (
          <Button className="mt-5" onClick={onRetry} icon={<RefreshCw size={14} />}>
            Check Again
          </Button>
        )}
      </div>
    </div>
  )
}
