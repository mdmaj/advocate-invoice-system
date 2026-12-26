import { useEffect, useState, type ReactNode } from 'react'
import {
  Building2,
  ChartNoAxesCombined,
  Cloud,
  FileText,
  Globe,
  HelpCircle,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Receipt,
  Scale,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react'
import type { AuthStatus } from '@advocatedesk/shared'
import { useFirebaseAuth } from '../../auth/FirebaseAuthContext'
import { dashboardService } from '../../services/dashboardService'
import { isCloudWorkspaceMode, isWebPreviewMode } from '../../services/api'
import { useNavigation, type PageName } from './navigation'

const navigation: { label: string; icon: typeof LayoutDashboard; page: PageName }[] = [
  { label: 'Dashboard', icon: LayoutDashboard, page: 'dashboard' },
  { label: 'Advocates', icon: Users, page: 'advocates' },
  { label: 'Banks & Companies', icon: Building2, page: 'companies' },
  { label: 'Invoices', icon: FileText, page: 'invoices' },
  { label: 'Expenses', icon: Receipt, page: 'expenses' },
  { label: 'Reports', icon: ChartNoAxesCombined, page: 'reports' },
]

const moduleSubtitle: Record<string, string> = {
  Dashboard: 'Workspace overview and recent activity.',
  Advocates: 'Manage advocate profiles, panels and billing.',
  'Banks & Companies': 'Manage client companies, templates and associations.',
  Invoices: 'Create, finalize and track invoices.',
  Expenses: 'Record and track professional expenses.',
  Reports: 'Analyse billing, payments and revenue.',
  Settings: 'Configure numbering, bank details, backups and security.',
  'Help & Support': 'Guidance and information about this application.',
}

export default function AppShell({
  children,
  authStatus,
  onLock,
}: {
  children: ReactNode
  authStatus: AuthStatus
  onLock: () => void
}) {
  const navigationState = useNavigation()
  const firebaseAuth = useFirebaseAuth()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [invoiceCount, setInvoiceCount] = useState<number | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const webPreview = isWebPreviewMode()
  const cloudMode = isCloudWorkspaceMode()
  const { page, moduleFor, dataVersion } = navigationState
  const activeModule = moduleFor(page.name)
  const offlineSession = firebaseAuth.mode === 'offline-cache' || !firebaseAuth.isOnline
  const accountEmail = firebaseAuth.user?.email || 'Administrator'
  const accountInitial = accountEmail.trim().charAt(0).toUpperCase() || 'A'

  useEffect(() => {
    let cancelled = false
    dashboardService
      .get()
      .then((data) => {
        if (!cancelled) setInvoiceCount(data.stats.totalInvoices)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [dataVersion])

  useEffect(() => {
    if (!mobileMenuOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [mobileMenuOpen])

  const go = (target: PageName) => {
    navigationState.navigate({ name: target })
    setMobileMenuOpen(false)
  }

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await firebaseAuth.signOut()
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <aside
        id="app-sidebar"
        aria-label="Sidebar navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[#101c35] text-white transition-transform duration-300 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0`}
      >
        <div className="flex h-20 items-center gap-3 border-b border-white/10 px-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400 text-[#101c35]">
            <Scale size={23} strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-wide">AdvocateDesk</h1>
            <p className="text-[10px] uppercase tracking-[2px] text-slate-400">Invoice Management</p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="-mr-2 ml-auto rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 lg:hidden"
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-7">
          <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[2px] text-slate-500">Workspace</p>
          <nav className="space-y-1" aria-label="Primary navigation">
            {navigation.map((item) => {
              const Icon = item.icon
              const active = activeModule === item.label
              return (
                <button
                  key={item.page}
                  type="button"
                  onClick={() => go(item.page)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    active
                      ? 'bg-amber-400 font-semibold text-[#101c35] shadow-lg shadow-amber-900/20'
                      : 'text-slate-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon size={18} className="shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">{item.label}</span>
                  {item.page === 'invoices' && invoiceCount !== null && (
                    <span
                      className={`ml-auto shrink-0 rounded-md px-2 py-0.5 text-xs ${
                        active ? 'bg-[#101c35]/10' : 'bg-white/10'
                      }`}
                    >
                      {invoiceCount}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="space-y-1 border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => go('settings')}
            aria-current={activeModule === 'Settings' ? 'page' : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
              activeModule === 'Settings'
                ? 'bg-amber-400 font-semibold text-[#101c35] shadow-lg shadow-amber-900/20'
                : 'text-slate-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Settings size={18} className="shrink-0" aria-hidden="true" /> Settings
          </button>
          <button
            type="button"
            onClick={() => go('help')}
            aria-current={activeModule === 'Help & Support' ? 'page' : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
              activeModule === 'Help & Support'
                ? 'bg-amber-400 font-semibold text-[#101c35] shadow-lg shadow-amber-900/20'
                : 'text-slate-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <HelpCircle size={18} className="shrink-0" aria-hidden="true" /> Help &amp; Support
          </button>
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/5 p-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400 font-bold text-[#101c35]">
              {accountInitial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold" title={accountEmail}>
                {accountEmail}
              </p>
              <p className="truncate text-xs text-slate-400">
                {webPreview
                  ? 'Browser Demo · Local data only'
                  : cloudMode
                    ? offlineSession
                      ? 'Offline · cloud writes unavailable'
                      : 'Shared cloud workspace'
                    : offlineSession
                      ? authStatus.lockEnabled
                        ? 'Offline session · PIN lock on'
                        : 'Offline session'
                      : authStatus.lockEnabled
                        ? 'Signed in · PIN lock on'
                        : 'Signed in'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {authStatus.lockEnabled && (
                <button
                  type="button"
                  onClick={onLock}
                  title="Lock workspace"
                  aria-label="Lock workspace"
                  className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  <Lock size={16} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation overlay"
        />
      )}

      <main className="min-h-screen lg:ml-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:h-20 sm:px-6 md:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              className="-ml-2 shrink-0 rounded-lg p-2 text-slate-600 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 lg:hidden"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              aria-expanded={mobileMenuOpen}
              aria-controls="app-sidebar"
            >
              <Menu size={23} />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900 sm:text-lg">{activeModule}</h2>
              <p className="hidden truncate text-xs text-slate-500 sm:block">{moduleSubtitle[activeModule]}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {webPreview ? (
              <div
                className="flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1.5 sm:px-3 sm:py-2"
                title="Browser demo — data is stored only in this browser (localStorage), not shared cloud data"
              >
                <Globe size={13} className="shrink-0 text-amber-700" />
                <span className="text-xs font-semibold text-amber-800">Browser Demo</span>
              </div>
            ) : offlineSession ? (
              <div
                className="hidden items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3 py-2 sm:flex"
                title="Signed in using the offline session saved on this computer"
              >
                <WifiOff size={13} className="text-amber-700" />
                <span className="text-xs font-medium text-amber-800">Offline Session</span>
              </div>
            ) : cloudMode ? (
              <div
                className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 sm:flex"
                title="Shared Supabase cloud workspace with live Firebase Authentication"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="text-xs font-medium text-emerald-700">Shared Cloud</span>
              </div>
            ) : (
              <div className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 sm:flex">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="text-xs font-medium text-emerald-700">Offline Ready</span>
              </div>
            )}
            {authStatus.lockEnabled && (
              <button
                type="button"
                onClick={onLock}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:px-3"
                title="Lock workspace"
              >
                <Lock size={15} />
                <span className="hidden sm:inline">Lock</span>
              </button>
            )}
            <div
              className="hidden h-9 w-9 items-center justify-center rounded-full bg-slate-200 text-sm font-bold text-slate-700 sm:flex"
              title={accountEmail}
            >
              {accountInitial}
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-[1600px] space-y-6 p-4 sm:p-5 md:space-y-7 md:p-8">
          {webPreview && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <Globe size={18} className="mt-0.5 shrink-0 text-amber-700" />
              <p className="leading-relaxed">
                <span className="font-semibold">Browser Demo</span> — records you create or edit are stored only in this
                browser (localStorage) on this device. They are not shared with other users and are not synchronized to
                Firebase. Use Settings → Data &amp; Backup to download a copy.
              </p>
            </div>
          )}
          {cloudMode && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
            >
              <Cloud size={18} className="mt-0.5 shrink-0 text-emerald-700" />
              <p className="leading-relaxed">
                <span className="font-semibold">Shared cloud workspace</span> — records are stored in Supabase and shared
                between workspace owners. Saving changes requires a live Firebase sign-in and internet connection; PDFs are
                stored in private Supabase Storage. Cloud restore is disabled.
              </p>
            </div>
          )}
          {children}
          <footer className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 pb-2 text-center text-xs text-slate-400">
            {webPreview ? <Globe size={12} /> : cloudMode ? <Cloud size={12} /> : <WifiOff size={12} />}
            <span>
              {webPreview
                ? 'AdvocateDesk Invoice Management · Browser Demo (local to this browser — not shared cloud data)'
                : cloudMode
                  ? 'AdvocateDesk Invoice Management · Shared cloud workspace (Supabase)'
                  : 'AdvocateDesk Invoice Management · Local-first desktop application'}
            </span>
          </footer>
        </div>
      </main>
    </div>
  )
}
