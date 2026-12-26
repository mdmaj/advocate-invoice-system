import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  FileText,
  IndianRupee,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  UserRound,
} from 'lucide-react'
import type { Advocate, Invoice } from '@advocatedesk/shared'
import { advocateService } from '../../services/advocateService'
import { invoiceService } from '../../services/invoiceService'
import { errorMessage } from '../../services/api'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/Modal'
import { EmptyState, ErrorState, InlineNotice, LoadingState } from '../../components/ui/Feedback'
import { DocumentStatusBadge, EntityStatusBadge, PaymentStatusBadge, SampleBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/ui/Toast'
import { formatCurrency, formatDateShort, initials } from '../../utils/format'
import AdvocateFormModal from './AdvocateFormModal'

export default function AdvocateDetailsPage({ advocateId }: { advocateId: number }) {
  const navigation = useNavigation()
  const toast = useToast()
  const [advocate, setAdvocate] = useState<Advocate | null>(null)
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [toggleOpen, setToggleOpen] = useState(false)
  const [toggling, setToggling] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [adv, list] = await Promise.all([
        advocateService.get(advocateId),
        invoiceService.list({ advocateId, sort: 'newest' }),
      ])
      setAdvocate(adv)
      setInvoices(list)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [advocateId])

  useEffect(() => {
    void load()
  }, [load, navigation.dataVersion])

  async function confirmToggle() {
    if (!advocate) return
    setToggling(true)
    try {
      const next = await advocateService.toggleStatus(advocate.id)
      toast.success(`${next.name} is now ${next.status}.`)
      setToggleOpen(false)
      navigation.bumpDataVersion()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setToggling(false)
    }
  }

  if (loading && !advocate) return <LoadingState label="Loading advocate profile…" />
  if (error && !advocate) return <ErrorState message={error} onRetry={() => void load()} />
  if (!advocate) return null

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigation.goBack()}
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft size={16} /> Back
        </button>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditOpen(true)} icon={<Pencil size={15} />}>
            Edit Profile
          </Button>
          <Button variant="secondary" onClick={() => setToggleOpen(true)} icon={<Power size={15} />}>
            {advocate.status === 'active' ? 'Deactivate' : 'Activate'}
          </Button>
          <Button onClick={() => navigation.openInvoiceGenerator({ advocateId: advocate.id })} icon={<Plus size={16} />}>
            Create Invoice
          </Button>
        </div>
      </div>

      {advocate.status === 'inactive' && (
        <InlineNotice tone="warning" title="This advocate is inactive">
          Inactive advocates are hidden from invoice creation. Reactivate the profile to bill new invoices.
        </InlineNotice>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-xl font-bold text-blue-700">
            {initials(advocate.name)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">{advocate.name}</h1>
              <EntityStatusBadge status={advocate.status} />
            </div>
            <p className="mt-1 text-sm text-slate-500">{advocate.qualification} · Advocate</p>
            <div className="mt-4 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
              <InfoLine icon={<UserRound size={15} />} label="PAN Number" value={advocate.panNumber || 'Not provided'} />
              <InfoLine icon={<Phone size={15} />} label="Phone" value={advocate.phone || 'Not provided'} />
              <InfoLine icon={<Mail size={15} />} label="Email" value={advocate.email || 'Not provided'} />
              <InfoLine icon={<MapPin size={15} />} label="Office Address" value={advocate.address || 'Not provided'} />
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Total invoices" value={String(advocate.invoiceCount)} icon={<FileText size={18} />} tone="blue" />
        <StatTile label="Total billed" value={formatCurrency(advocate.totalBilled)} icon={<IndianRupee size={18} />} tone="violet" />
        <StatTile label="Amount received" value={formatCurrency(advocate.amountReceived)} icon={<IndianRupee size={18} />} tone="emerald" />
        <StatTile label="Pending amount" value={formatCurrency(advocate.pendingAmount)} icon={<IndianRupee size={18} />} tone="orange" />
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-slate-900">Associated Banks &amp; Companies</h2>
            <p className="mt-1 text-xs text-slate-500">Panel companies linked to this advocate.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
            {advocate.companies.length} linked
          </span>
        </div>
        {advocate.companies.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
            No companies are linked to this advocate yet. Assign companies from Banks &amp; Companies.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {advocate.companies.map((company) => (
              <button
                key={company.id}
                type="button"
                onClick={() => navigation.openCompany(company.id)}
                className="flex items-center gap-3 rounded-xl border border-slate-200 p-3.5 text-left transition hover:border-slate-300 hover:bg-slate-50"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                  <Building2 size={19} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{company.shortName}</p>
                  <p className="truncate text-xs text-slate-500">{company.name}</p>
                </div>
                <ArrowUpRight size={15} className="shrink-0 text-slate-400" />
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="font-bold text-slate-900">Invoices</h2>
            <p className="mt-1 text-xs text-slate-500">All invoices raised by {advocate.name}.</p>
          </div>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'invoices', invoiceFilters: { advocateId: advocate.id } })}
            className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700 hover:text-blue-900"
          >
            Open in Invoices <ArrowUpRight size={15} />
          </button>
        </div>
        {invoices.length === 0 ? (
          <EmptyState
            icon={<FileText size={32} />}
            title="No invoices yet"
            message="Create the first invoice for this advocate."
            action={
              <Button size="sm" onClick={() => navigation.openInvoiceGenerator({ advocateId: advocate.id })} icon={<Plus size={14} />}>
                Create Invoice
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Invoice number</th>
                  <th className="px-5 py-3.5 font-semibold">Company</th>
                  <th className="px-5 py-3.5 font-semibold">Date</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Amount</th>
                  <th className="px-5 py-3.5 font-semibold">Document</th>
                  <th className="px-5 py-3.5 font-semibold">Payment</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-5 py-3.5 text-sm font-semibold text-blue-700">
                      {invoice.invoiceNumber}
                      {invoice.isSample && <span className="ml-2"><SampleBadge /></span>}
                    </td>
                    <td className="px-5 py-3.5 text-sm text-slate-600">{invoice.companyShortName}</td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-sm text-slate-500">{formatDateShort(invoice.invoiceDate)}</td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right text-sm font-semibold text-slate-900">
                      {formatCurrency(invoice.totalAmount)}
                    </td>
                    <td className="px-5 py-3.5"><DocumentStatusBadge status={invoice.documentStatus} /></td>
                    <td className="px-5 py-3.5"><PaymentStatusBadge status={invoice.paymentStatus} /></td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => navigation.openInvoice(invoice.id)}
                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label={`Open invoice ${invoice.invoiceNumber}`}
                      >
                        <ArrowUpRight size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <AdvocateFormModal
        open={editOpen}
        advocate={advocate}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => {
          toast.success(`${saved.name} updated.`)
          setEditOpen(false)
          navigation.bumpDataVersion()
        }}
      />

      <ConfirmDialog
        open={toggleOpen}
        title={advocate.status === 'active' ? 'Deactivate advocate?' : 'Activate advocate?'}
        message={
          advocate.status === 'active'
            ? `${advocate.name} will be marked inactive and hidden from active lists and new invoice selection. Existing invoices are not changed.`
            : `${advocate.name} will be marked active and available again for new invoices.`
        }
        confirmLabel={advocate.status === 'active' ? 'Deactivate' : 'Activate'}
        tone={advocate.status === 'active' ? 'danger' : 'primary'}
        busy={toggling}
        onConfirm={() => void confirmToggle()}
        onCancel={() => setToggleOpen(false)}
      />
    </div>
  )
}

function InfoLine({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 text-slate-400">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
        <p className="break-words text-sm text-slate-700">{value}</p>
      </div>
    </div>
  )
}

export function StatTile({
  label,
  value,
  icon,
  tone,
}: {
  label: string
  value: string
  icon: React.ReactNode
  tone: 'blue' | 'violet' | 'emerald' | 'orange' | 'slate'
}) {
  const tones = {
    blue: 'bg-blue-50 text-blue-700',
    violet: 'bg-violet-50 text-violet-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    orange: 'bg-orange-50 text-orange-700',
    slate: 'bg-slate-100 text-slate-600',
  }
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <p className="mt-2 truncate text-2xl font-bold text-slate-900">{value}</p>
      </div>
      <div className={`shrink-0 rounded-xl p-2.5 ${tones[tone]}`}>{icon}</div>
    </div>
  )
}
