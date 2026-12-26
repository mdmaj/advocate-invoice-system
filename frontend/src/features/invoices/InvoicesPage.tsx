import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Eye,
  FileDown,
  FilePlus2,
  FilterX,
  IndianRupee,
  Pencil,
  Printer,
  ReceiptText,
  Search,
  Wallet,
} from 'lucide-react'
import type { Advocate, Company, DocumentStatus, Invoice, InvoiceFilters, PaymentStatus } from '@advocatedesk/shared'
import { invoiceService } from '../../services/invoiceService'
import { advocateService } from '../../services/advocateService'
import { companyService } from '../../services/companyService'
import { errorMessage } from '../../services/api'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { EmptyState, ErrorState, InlineNotice, LoadingState } from '../../components/ui/Feedback'
import { DocumentStatusBadge, PaymentStatusBadge, SampleBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/ui/Toast'
import { formatCurrency, formatDateShort } from '../../utils/format'
import { documentTypeForTemplate, documentTypeLabel } from '@advocatedesk/shared'
import { exportInvoicePdf, printInvoice } from './invoiceFileActions'

interface FilterState {
  search: string
  advocateId: string
  companyId: string
  documentStatus: DocumentStatus | 'all'
  paymentStatus: PaymentStatus | 'all'
  startDate: string
  endDate: string
  sort: NonNullable<InvoiceFilters['sort']>
}

const emptyFilters: FilterState = {
  search: '',
  advocateId: 'all',
  companyId: 'all',
  documentStatus: 'all',
  paymentStatus: 'all',
  startDate: '',
  endDate: '',
  sort: 'newest',
}

export default function InvoicesPage({ initialFilters }: { initialFilters?: Partial<InvoiceFilters> }) {
  const navigation = useNavigation()
  const toast = useToast()
  const [filters, setFilters] = useState<FilterState>(() => ({
    ...emptyFilters,
    advocateId: initialFilters?.advocateId ? String(initialFilters.advocateId) : 'all',
    companyId: initialFilters?.companyId ? String(initialFilters.companyId) : 'all',
    documentStatus: initialFilters?.documentStatus ?? 'all',
    paymentStatus: initialFilters?.paymentStatus ?? 'all',
    search: initialFilters?.search ?? '',
    startDate: initialFilters?.startDate ?? '',
    endDate: initialFilters?.endDate ?? '',
    sort: initialFilters?.sort ?? 'newest',
  }))
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [advocates, setAdvocates] = useState<Advocate[]>([])
  const [companies, setCompanies] = useState<Company[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([advocateService.list(), companyService.list()])
      .then(([advocateList, companyList]) => {
        setAdvocates(advocateList)
        setCompanies(companyList)
      })
      .catch(() => undefined)
  }, [navigation.dataVersion])

  const query = useMemo<InvoiceFilters>(
    () => ({
      search: filters.search.trim() || undefined,
      advocateId: filters.advocateId === 'all' ? null : Number(filters.advocateId),
      companyId: filters.companyId === 'all' ? null : Number(filters.companyId),
      documentStatus: filters.documentStatus,
      paymentStatus: filters.paymentStatus,
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      sort: filters.sort,
    }),
    [filters],
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setInvoices(await invoiceService.list(query))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [query])

  useEffect(() => {
    void load()
  }, [load, navigation.dataVersion])

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (filters.search.trim()) count += 1
    if (filters.advocateId !== 'all') count += 1
    if (filters.companyId !== 'all') count += 1
    if (filters.documentStatus !== 'all') count += 1
    if (filters.paymentStatus !== 'all') count += 1
    if (filters.startDate) count += 1
    if (filters.endDate) count += 1
    if (filters.sort !== 'newest') count += 1
    return count
  }, [filters])

  const totals = useMemo(() => {
    const counted = invoices.filter((invoice) => invoice.documentStatus !== 'cancelled')
    return {
      count: invoices.length,
      billed: counted.reduce((sum, invoice) => sum + invoice.totalAmount, 0),
      received: counted.reduce((sum, invoice) => sum + invoice.amountReceived, 0),
      pending: counted.reduce((sum, invoice) => sum + Math.max(0, invoice.totalAmount - invoice.amountReceived), 0),
    }
  }, [invoices])

  async function handleExport(invoice: Invoice) {
    setBusy(`pdf-${invoice.id}`)
    const ok = await exportInvoicePdf(invoice, toast)
    setBusy(null)
    if (ok) navigation.bumpDataVersion()
  }

  async function handlePrint(invoice: Invoice) {
    setBusy(`print-${invoice.id}`)
    await printInvoice(invoice, toast)
    setBusy(null)
  }

  const dateError = Boolean(filters.startDate && filters.endDate && filters.startDate > filters.endDate)

  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm text-slate-500">Workspace / Invoices</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Invoice Register</h1>
          <p className="mt-1 text-sm text-slate-500">
            Create invoices, finalize documents, record payments and export PDFs.
          </p>
        </div>
        <Button className="w-full sm:w-auto" onClick={() => navigation.openInvoiceGenerator()} icon={<FilePlus2 size={18} />}>
          New Invoice
        </Button>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryTile label="Invoices in view" value={String(totals.count)} icon={<ReceiptText size={18} />} tone="blue" />
        <SummaryTile label="Total billed (excl. cancelled)" value={formatCurrency(totals.billed)} icon={<IndianRupee size={18} />} tone="violet" />
        <SummaryTile label="Amount received" value={formatCurrency(totals.received)} icon={<Wallet size={18} />} tone="emerald" />
        <SummaryTile label="Pending amount" value={formatCurrency(totals.pending)} icon={<IndianRupee size={18} />} tone="orange" />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900">Search &amp; Filters</h2>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => setFilters({ ...emptyFilters })}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
            >
              <FilterX size={14} /> Clear {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'}
            </button>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="relative xl:col-span-2">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={filters.search}
              onChange={(event) => setFilters((prev) => ({ ...prev, search: event.target.value }))}
              placeholder="Search invoice number, borrower, loan number, case number, reference…"
              className="form-input pl-9"
              aria-label="Search invoices"
            />
          </div>
          <select
            value={filters.advocateId}
            onChange={(event) => setFilters((prev) => ({ ...prev, advocateId: event.target.value }))}
            className="form-input bg-white"
            aria-label="Filter by advocate"
          >
            <option value="all">All advocates</option>
            {advocates.map((advocate) => (
              <option key={advocate.id} value={String(advocate.id)}>
                {advocate.name}
              </option>
            ))}
          </select>
          <select
            value={filters.companyId}
            onChange={(event) => setFilters((prev) => ({ ...prev, companyId: event.target.value }))}
            className="form-input bg-white"
            aria-label="Filter by company"
          >
            <option value="all">All companies</option>
            {companies.map((company) => (
              <option key={company.id} value={String(company.id)}>
                {company.shortName}
              </option>
            ))}
          </select>
          <select
            value={filters.documentStatus}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, documentStatus: event.target.value as FilterState['documentStatus'] }))
            }
            className="form-input bg-white"
            aria-label="Filter by document status"
          >
            <option value="all">All document statuses</option>
            <option value="draft">Draft</option>
            <option value="finalized">Finalized</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <select
            value={filters.paymentStatus}
            onChange={(event) =>
              setFilters((prev) => ({ ...prev, paymentStatus: event.target.value as FilterState['paymentStatus'] }))
            }
            className="form-input bg-white"
            aria-label="Filter by payment status"
          >
            <option value="all">All payment statuses</option>
            <option value="unpaid">Unpaid</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="paid">Paid</option>
          </select>
          <label className="flex min-w-0 items-center gap-2 text-xs font-medium text-slate-500">
            <span className="shrink-0 whitespace-nowrap">From</span>
            <input
              type="date"
              value={filters.startDate}
              onChange={(event) => setFilters((prev) => ({ ...prev, startDate: event.target.value }))}
              className="form-input min-w-0 flex-1"
              aria-label="Start date"
            />
          </label>
          <label className="flex min-w-0 items-center gap-2 text-xs font-medium text-slate-500">
            <span className="shrink-0 whitespace-nowrap">To</span>
            <input
              type="date"
              value={filters.endDate}
              onChange={(event) => setFilters((prev) => ({ ...prev, endDate: event.target.value }))}
              className="form-input min-w-0 flex-1"
              aria-label="End date"
            />
          </label>
          <select
            value={filters.sort}
            onChange={(event) => setFilters((prev) => ({ ...prev, sort: event.target.value as FilterState['sort'] }))}
            className="form-input bg-white xl:col-span-1"
            aria-label="Sort invoices"
          >
            <option value="newest">Sort: Newest first</option>
            <option value="oldest">Sort: Oldest first</option>
            <option value="amount_desc">Sort: Amount high to low</option>
            <option value="amount_asc">Sort: Amount low to high</option>
          </select>
        </div>

        {dateError && (
          <div className="mt-3">
            <InlineNotice tone="danger">The start date cannot be after the end date.</InlineNotice>
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="font-bold text-slate-900">Invoices</h2>
            <p className="mt-1 text-xs text-slate-500">
              Document status tracks finalisation; payment status tracks money received. They are independent.
            </p>
          </div>
          {loading && invoices.length > 0 && <span className="text-xs text-slate-400">Refreshing…</span>}
        </div>

        {loading && invoices.length === 0 ? (
          <LoadingState label="Loading invoices…" />
        ) : error ? (
          <div className="p-5">
            <ErrorState message={error} onRetry={() => void load()} />
          </div>
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={<ReceiptText size={34} />}
            title={activeFilterCount > 0 ? 'No invoices match these filters' : 'No invoices yet'}
            message={
              activeFilterCount > 0
                ? 'Try adjusting or clearing the filters to see more invoices.'
                : 'Create your first invoice to get started.'
            }
            action={
              activeFilterCount > 0 ? (
                <Button size="sm" variant="secondary" onClick={() => setFilters({ ...emptyFilters })} icon={<FilterX size={14} />}>
                  Clear Filters
                </Button>
              ) : (
                <Button size="sm" onClick={() => navigation.openInvoiceGenerator()} icon={<FilePlus2 size={14} />}>
                  New Invoice
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left" aria-label="Invoice register">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3.5 font-semibold">Invoice number</th>
                  <th className="px-4 py-3.5 font-semibold">Advocate</th>
                  <th className="px-4 py-3.5 font-semibold">Company / Bank</th>
                  <th className="px-4 py-3.5 font-semibold">Invoice date</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Total</th>
                  <th className="px-4 py-3.5 font-semibold">Payment status</th>
                  <th className="px-4 py-3.5 font-semibold">Document status</th>
                  <th className="px-4 py-3.5 font-semibold">Created</th>
                  <th className="px-4 py-3.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="transition hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => navigation.openInvoice(invoice.id)}
                        className="text-sm font-semibold text-blue-700 hover:underline"
                      >
                        {invoice.invoiceNumber}
                      </button>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            documentTypeForTemplate(invoice.snapshot?.template ?? invoice.templateConfiguration) === 'reimbursement'
                              ? 'bg-violet-50 text-violet-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {documentTypeLabel(documentTypeForTemplate(invoice.snapshot?.template ?? invoice.templateConfiguration))}
                        </span>
                        {invoice.isSample && <SampleBadge />}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-sm text-slate-700">{invoice.advocateName}</td>
                    <td className="px-4 py-3.5 text-sm text-slate-600">
                      <div className="font-medium text-slate-700">{invoice.companyShortName}</div>
                      <div className="text-xs text-slate-400">{invoice.companyName}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-sm text-slate-500">{formatDateShort(invoice.invoiceDate)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right text-sm font-semibold text-slate-900">
                      {formatCurrency(invoice.totalAmount)}
                      {invoice.amountReceived > 0 && invoice.paymentStatus !== 'paid' && (
                        <div className="text-[11px] font-normal text-emerald-600">
                          {formatCurrency(invoice.amountReceived)} received
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5"><PaymentStatusBadge status={invoice.paymentStatus} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5"><DocumentStatusBadge status={invoice.documentStatus} /></td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-500">{formatDateShort(invoice.createdAt.slice(0, 10))}</td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <ActionIcon label="View invoice" onClick={() => navigation.openInvoice(invoice.id)}>
                          <Eye size={16} />
                        </ActionIcon>
                        {invoice.documentStatus !== 'cancelled' && (
                          <ActionIcon
                            label={invoice.documentStatus === 'draft' ? 'Edit draft' : 'Edit invoice'}
                            onClick={() => navigation.openInvoiceGenerator({ invoiceId: invoice.id })}
                          >
                            <Pencil size={16} />
                          </ActionIcon>
                        )}
                        <ActionIcon
                          label="Export PDF"
                          loading={busy === `pdf-${invoice.id}`}
                          onClick={() => void handleExport(invoice)}
                        >
                          <FileDown size={16} />
                        </ActionIcon>
                        <ActionIcon
                          label="Print"
                          loading={busy === `print-${invoice.id}`}
                          onClick={() => void handlePrint(invoice)}
                        >
                          <Printer size={16} />
                        </ActionIcon>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-slate-100 px-5 py-3.5 text-xs text-slate-500">
          <span className="leading-relaxed">
            Showing {invoices.length} invoice{invoices.length === 1 ? '' : 's'}
            {activeFilterCount > 0 ? ' matching the current filters' : ''}.
          </span>
          <span className="mt-1 block text-[11px] text-slate-400 sm:hidden">Scroll horizontally to see all columns.</span>
        </div>
      </section>
    </div>
  )
}

function SummaryTile({
  label,
  value,
  icon,
  tone,
}: {
  label: string
  value: string
  icon: React.ReactNode
  tone: 'blue' | 'violet' | 'emerald' | 'orange'
}) {
  const tones = {
    blue: 'bg-blue-50 text-blue-700',
    violet: 'bg-violet-50 text-violet-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    orange: 'bg-orange-50 text-orange-700',
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <p className="mt-2 truncate text-2xl font-bold tabular-nums text-slate-900" title={value}>{value}</p>
      </div>
      <div className={`shrink-0 rounded-xl p-2.5 ${tones[tone]}`}>{icon}</div>
    </div>
  )
}

function ActionIcon({
  label,
  onClick,
  loading = false,
  children,
}: {
  label: string
  onClick: () => void
  loading?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={loading}
      className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {loading ? <span className="block h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" /> : children}
    </button>
  )
}
