import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  IndianRupee,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  WifiOff,
} from 'lucide-react'
import type { DashboardData, Invoice } from '@advocatedesk/shared'
import { dashboardService } from '../../services/dashboardService'
import { errorMessage, isCloudWorkspaceMode, isWebPreviewMode } from '../../services/api'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { ErrorState, LoadingState } from '../../components/ui/Feedback'
import { PaymentStatusBadge, SampleBadge } from '../../components/ui/StatusBadge'
import { formatCurrency, formatDateShort } from '../../utils/format'

function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export default function DashboardPage() {
  const navigation = useNavigation()
  const webPreview = isWebPreviewMode()
  const cloudMode = isCloudWorkspaceMode()
  const [data, setData] = useState<DashboardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await dashboardService.get())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, navigation.dataVersion])

  const recent = useMemo(() => {
    if (!data) return []
    const term = search.trim().toLowerCase()
    if (!term) return data.recentInvoices
    return data.recentInvoices.filter((invoice) =>
      [invoice.invoiceNumber, invoice.advocateName, invoice.companyName, invoice.companyShortName]
        .join(' ')
        .toLowerCase()
        .includes(term),
    )
  }, [data, search])

  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  if (loading && !data) return <LoadingState label="Loading your workspace…" />
  if (error && !data) return <ErrorState message={error} onRetry={() => void load()} />
  if (!data) return null

  const { stats } = data
  const maxMonthly = Math.max(1, ...data.monthlyBilling.map((month) => Math.max(month.billed, month.received)))
  const colors = ['bg-blue-100 text-blue-700', 'bg-violet-100 text-violet-700', 'bg-amber-100 text-amber-700', 'bg-emerald-100 text-emerald-700']
  const companySummaries = [...data.companySummaries].sort((a, b) => b.totalBilled - a.totalBilled)
  const maxCompanyBilled = Math.max(1, ...companySummaries.map((company) => company.totalBilled))

  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="mb-1 flex items-center gap-1.5 text-sm text-slate-500">
            <CalendarDays size={15} /> {today}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">
            {greeting()}, Administrator
          </h1>
          <p className="mt-1 text-sm text-slate-500">Here&apos;s what&apos;s happening with your invoices today.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void load()} icon={<RefreshCw size={16} className={loading ? 'animate-spin' : ''} />}>
            Refresh
          </Button>
          <Button onClick={() => navigation.openInvoiceGenerator()} icon={<Plus size={18} />}>
            Create New Invoice
          </Button>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total Invoices"
          value={String(stats.totalInvoices).padStart(2, '0')}
          detail={`${stats.draftInvoices} draft · ${stats.finalizedInvoices} finalized`}
          icon={<FileText size={20} />}
          color="blue"
          trend={`Across ${stats.totalAdvocates} advocates`}
          onClick={() => navigation.navigate({ name: 'invoices' })}
        />
        <StatCard
          title="Total Billed"
          value={formatCurrency(stats.totalBilled)}
          detail="Active, non-cancelled invoices"
          icon={<IndianRupee size={20} />}
          color="violet"
          trend={`${stats.activeCompanies} active companies`}
          onClick={() => navigation.navigate({ name: 'reports', reportType: 'total-revenue' })}
        />
        <StatCard
          title="Amount Received"
          value={formatCurrency(stats.amountReceived)}
          detail="Recorded against finalized invoices"
          icon={<CheckCircle2 size={20} />}
          color="emerald"
          trend={`${stats.paidInvoices} paid · ${stats.partialInvoices} partial`}
          onClick={() =>
            navigation.navigate({ name: 'invoices', invoiceFilters: { paymentStatus: 'paid' } })
          }
        />
        <StatCard
          title="Pending Amount"
          value={formatCurrency(stats.pendingAmount)}
          detail="Awaiting payment"
          icon={<Clock3 size={20} />}
          color="orange"
          trend={`${stats.unpaidInvoices} unpaid invoices`}
          onClick={() => navigation.navigate({ name: 'reports', reportType: 'pending-invoices' })}
        />
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MiniStat
          label="Total Advocates"
          value={String(stats.totalAdvocates).padStart(2, '0')}
          hint={`${stats.activeAdvocates} active`}
          onClick={() => navigation.navigate({ name: 'advocates' })}
        />
        <MiniStat
          label="Total Companies / Banks"
          value={String(stats.totalCompanies).padStart(2, '0')}
          hint={`${stats.activeCompanies} active`}
          onClick={() => navigation.navigate({ name: 'companies' })}
        />
        <MiniStat
          label="Draft Invoices"
          value={String(stats.draftInvoices).padStart(2, '0')}
          hint="Editable documents"
          onClick={() => navigation.navigate({ name: 'invoices', invoiceFilters: { documentStatus: 'draft' } })}
        />
        <MiniStat
          label="Finalized Invoices"
          value={String(stats.finalizedInvoices).padStart(2, '0')}
          hint="Locked documents"
          onClick={() => navigation.navigate({ name: 'invoices', invoiceFilters: { documentStatus: 'finalized' } })}
        />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-bold text-slate-900">Quick Actions</h2>
          <p className="mt-1 text-sm text-slate-500">Jump straight into the most common workspace tasks.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={() => navigation.openInvoiceGenerator()}
            className="flex items-center gap-3 rounded-xl bg-[#101c35] px-4 py-3 text-left text-sm font-semibold text-white transition hover:bg-[#172746]"
          >
            <span className="rounded-lg bg-white/10 p-2 text-amber-400"><Plus size={18} /></span>
            <span>
              Create New Invoice
              <span className="block text-xs font-normal text-slate-300">Start a fresh draft invoice</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'advocates', openAdd: true })}
            className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            <span className="rounded-lg bg-blue-50 p-2 text-blue-700"><UserPlus size={18} /></span>
            <span>
              Add Advocate
              <span className="block text-xs font-normal text-slate-500">Register a new advocate panel</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'companies', openAdd: true })}
            className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            <span className="rounded-lg bg-violet-50 p-2 text-violet-700"><Building2 size={18} /></span>
            <span>
              Add Company
              <span className="block text-xs font-normal text-slate-500">Add a bank or institution</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'invoices' })}
            className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700"><FileText size={18} /></span>
            <span>
              View All Invoices
              <span className="block text-xs font-normal text-slate-500">Search and filter the register</span>
            </span>
          </button>
        </div>
      </section>

      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Advocate Panels</h2>
            <p className="mt-1 text-sm text-slate-500">Manage your registered advocates and their invoices.</p>
          </div>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'advocates' })}
            className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700 hover:text-blue-900"
          >
            View all <ArrowUpRight size={16} />
          </button>
        </div>

        <div className="grid gap-5 xl:grid-cols-2">
          {data.advocateSummaries.map((advocate, index) => (
            <div key={advocate.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold ${colors[index % colors.length]}`}>
                    {advocate.initials}
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate font-bold text-slate-900" title={advocate.name}>{advocate.name}</h3>
                    <p className="truncate text-xs text-slate-500">{advocate.qualification || 'Advocate'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigation.openInvoiceGenerator({ advocateId: advocate.id })}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
                >
                  <Plus size={14} /> Invoice
                </button>
              </div>

              <div className="mt-6 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 sm:gap-4">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">Total invoices</p>
                  <p className="mt-1 text-lg font-bold tabular-nums text-slate-900 sm:text-xl">{advocate.invoiceCount.toString().padStart(2, '0')}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">Total billed</p>
                  <p className="mt-1 truncate text-lg font-bold tabular-nums text-slate-900 sm:text-xl" title={formatCurrency(advocate.totalBilled)}>{formatCurrency(advocate.totalBilled)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">Pending</p>
                  <p className="mt-1 truncate text-lg font-bold tabular-nums text-slate-900 sm:text-xl" title={formatCurrency(advocate.pendingAmount)}>{formatCurrency(advocate.pendingAmount)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigation.openAdvocate(advocate.id)}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
              >
                Open Advocate Panel <ArrowUpRight size={16} />
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900">Monthly Billing</h3>
            <p className="mt-1 text-xs text-slate-500">Billed versus received over the last six months.</p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#172746]" /> Billed</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Received</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {data.monthlyBilling.map((month) => (
            <div key={month.month} className="flex flex-col items-center">
              <div className="flex h-32 w-full items-end justify-center gap-1.5">
                <div
                  className="w-5 rounded-t bg-[#172746]"
                  style={{ height: `${Math.max(3, (month.billed / maxMonthly) * 100)}%` }}
                  title={`Billed ${formatCurrency(month.billed)}`}
                />
                <div
                  className="w-5 rounded-t bg-emerald-500"
                  style={{ height: `${Math.max(3, (month.received / maxMonthly) * 100)}%` }}
                  title={`Received ${formatCurrency(month.received)}`}
                />
              </div>
              <p className="mt-2 text-xs font-semibold text-slate-700">{month.label}</p>
              <p className="text-[11px] text-slate-500">{formatCurrency(month.billed)}</p>
              <p className="text-[11px] text-slate-400">{month.count} invoice{month.count === 1 ? '' : 's'}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900">Company-wise Billing Summary</h3>
            <p className="mt-1 text-xs text-slate-500">Active, non-cancelled invoices grouped by company or bank.</p>
          </div>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'reports', reportType: 'company-billing' })}
            className="text-xs font-semibold text-blue-700 hover:text-blue-900"
          >
            Open company billing report →
          </button>
        </div>
        {companySummaries.filter((company) => company.invoiceCount > 0).length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
            No invoices have been recorded yet. Create an invoice to see company-wise billing here.
          </p>
        ) : (
          <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
            {companySummaries
              .filter((company) => company.invoiceCount > 0)
              .map((company) => (
                <button
                  key={company.id}
                  type="button"
                  onClick={() => navigation.openCompany(company.id)}
                  className="group text-left"
                  title={`Open ${company.name}`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-sm font-semibold text-slate-700 group-hover:text-blue-700">
                      {company.shortName}
                      <span className="ml-2 text-xs font-normal text-slate-400">
                        {company.invoiceCount} invoice{company.invoiceCount === 1 ? '' : 's'}
                      </span>
                    </span>
                    <span className="whitespace-nowrap text-sm font-bold text-slate-900">
                      {formatCurrency(company.totalBilled)}
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[#172746] transition group-hover:bg-blue-700"
                      style={{ width: `${Math.max(4, (company.totalBilled / maxCompanyBilled) * 100)}%` }}
                    />
                  </div>
                </button>
              ))}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-bold text-slate-900">Recent Invoices</h3>
            <p className="mt-1 text-xs text-slate-500">Latest invoice activity from your advocates.</p>
          </div>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'invoices' })}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
          >
            View all invoices <ArrowUpRight size={14} />
          </button>
        </div>

        <div className="border-b border-slate-100 p-4">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search recent invoices by number, advocate or company…"
              aria-label="Search recent invoices"
              className="form-input pl-9"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] text-left">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-4 font-semibold">Invoice number</th>
                <th className="px-5 py-4 font-semibold">Advocate</th>
                <th className="px-5 py-4 font-semibold">Company / Bank</th>
                <th className="px-5 py-4 font-semibold">Date</th>
                <th className="px-5 py-4 font-semibold">Amount</th>
                <th className="px-5 py-4 font-semibold">Status</th>
                <th className="px-5 py-4 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recent.map((invoice) => (
                <RecentRow key={invoice.id} invoice={invoice} onOpen={() => navigation.openInvoice(invoice.id)} />
              ))}
              {recent.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                    No recent invoices match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-4">
          <p className="text-xs text-slate-500">
            Showing {recent.length} of the {stats.totalInvoices} recorded invoices
          </p>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'invoices' })}
            className="text-xs font-semibold text-blue-700 hover:text-blue-900"
          >
            Manage invoices →
          </button>
        </div>
      </section>

      <section className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-blue-100 bg-blue-50/70 p-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-blue-100 p-2.5 text-blue-700">
            <WifiOff size={20} />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              {webPreview
                ? 'Browser Demo data is stored only in this browser'
                : cloudMode
                  ? 'Shared cloud workspace with live Firebase sign-in'
                  : 'Your workspace works fully offline'}
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {webPreview
                ? 'You can create, edit, finalize and export invoices here. Records are kept in this browser’s local storage (localStorage) on this device only — they are not shared with other users or synced to Firebase. Download a backup from Settings → Data & Backup to keep a copy.'
                : cloudMode
                  ? 'Records are shared between workspace owners in Supabase PostgreSQL and private PDFs are stored in Supabase Storage. Saving changes requires a live Firebase sign-in and internet connection; cloud restore is disabled.'
                  : 'Invoice records, PDFs and backups are stored locally on this computer. No internet connection is required.'}
            </p>
          </div>
        </div>
        <span className="whitespace-nowrap rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-700">
          {webPreview ? 'Browser Demo · Local data' : cloudMode ? 'Shared Cloud · Supabase' : 'Local-first application'}
        </span>
      </section>
    </div>
  )
}

function RecentRow({ invoice, onOpen }: { invoice: Invoice; onOpen: () => void }) {
  return (
    <tr className="transition hover:bg-slate-50/80">
      <td className="whitespace-nowrap px-5 py-4 text-sm font-semibold text-blue-700">
        <button type="button" className="hover:underline" onClick={onOpen}>
          {invoice.invoiceNumber}
        </button>
        {invoice.isSample && <span className="ml-2"><SampleBadge /></span>}
      </td>
      <td className="whitespace-nowrap px-5 py-4 text-sm text-slate-700">{invoice.advocateName}</td>
      <td className="px-5 py-4 text-sm text-slate-600">{invoice.companyName}</td>
      <td className="whitespace-nowrap px-5 py-4 text-sm text-slate-500">{formatDateShort(invoice.invoiceDate)}</td>
      <td className="whitespace-nowrap px-5 py-4 text-sm font-semibold text-slate-900">{formatCurrency(invoice.totalAmount)}</td>
      <td className="px-5 py-4">
        <PaymentStatusBadge status={invoice.paymentStatus} />
      </td>
      <td className="px-5 py-4 text-right">
        <button
          type="button"
          aria-label={`Open invoice ${invoice.invoiceNumber}`}
          onClick={onOpen}
          className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <ArrowUpRight size={17} />
        </button>
      </td>
    </tr>
  )
}

function MiniStat({
  label,
  value,
  hint,
  onClick,
}: {
  label: string
  value: string
  hint: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-left shadow-sm transition hover:border-slate-300 hover:shadow-md"
    >
      <span>
        <span className="block text-xs font-medium text-slate-500">{label}</span>
        <span className="mt-1 block text-xl font-bold tracking-tight text-slate-900">{value}</span>
      </span>
      <span className="text-right text-[11px] font-medium text-slate-500">
        {hint}
        <span className="mt-1 block text-slate-400">View →</span>
      </span>
    </button>
  )
}

function StatCard({
  title,
  value,
  detail,
  icon,
  color,
  trend,
  onClick,
}: {
  title: string
  value: string
  detail: string
  icon: React.ReactNode
  color: 'blue' | 'violet' | 'emerald' | 'orange'
  trend: string
  onClick?: () => void
}) {
  const colorClasses = {
    blue: 'bg-blue-50 text-blue-700',
    violet: 'bg-violet-50 text-violet-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    orange: 'bg-orange-50 text-orange-700',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition enabled:hover:border-slate-300 enabled:hover:shadow-md disabled:cursor-default"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{title}</p>
        <div className={`shrink-0 rounded-xl p-2.5 ${colorClasses[color]}`}>{icon}</div>
      </div>
      <h3 className="mt-4 truncate text-2xl font-bold tabular-nums tracking-tight text-slate-900" title={value}>{value}</h3>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
      <div className="mt-4 text-xs font-medium text-slate-600">{trend}</div>
    </button>
  )
}
