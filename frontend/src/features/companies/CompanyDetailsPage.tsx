import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  FileText,
  Layers,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  Users,
} from 'lucide-react'
import type { Advocate, Company, Invoice } from '@advocatedesk/shared'
import { companyService } from '../../services/companyService'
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
import { documentTypeForTemplate, documentTypeLabel } from '@advocatedesk/shared'
import { StatTile } from '../advocates/AdvocateDetailsPage'
import CompanyFormModal from './CompanyFormModal'

export default function CompanyDetailsPage({ companyId }: { companyId: number }) {
  const navigation = useNavigation()
  const toast = useToast()
  const [company, setCompany] = useState<Company | null>(null)
  const [advocates, setAdvocates] = useState<Advocate[]>([])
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
      const [co, advocateList, invoiceList] = await Promise.all([
        companyService.get(companyId),
        advocateService.list(),
        invoiceService.list({ companyId, sort: 'newest' }),
      ])
      setCompany(co)
      setAdvocates(advocateList)
      setInvoices(invoiceList)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [companyId])

  useEffect(() => {
    void load()
  }, [load, navigation.dataVersion])

  async function confirmToggle() {
    if (!company) return
    setToggling(true)
    try {
      const next = await companyService.toggleStatus(company.id)
      toast.success(`${next.shortName} is now ${next.status}.`)
      setToggleOpen(false)
      navigation.bumpDataVersion()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setToggling(false)
    }
  }

  if (loading && !company) return <LoadingState label="Loading company profile…" />
  if (error && !company) return <ErrorState message={error} onRetry={() => void load()} />
  if (!company) return null

  const received = invoices
    .filter((invoice) => invoice.documentStatus !== 'cancelled')
    .reduce((sum, invoice) => sum + invoice.amountReceived, 0)
  const pending = invoices
    .filter((invoice) => invoice.documentStatus !== 'cancelled')
    .reduce((sum, invoice) => sum + Math.max(0, invoice.totalAmount - invoice.amountReceived), 0)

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
            Edit Company
          </Button>
          <Button variant="secondary" onClick={() => setToggleOpen(true)} icon={<Power size={15} />}>
            {company.status === 'active' ? 'Deactivate' : 'Activate'}
          </Button>
          <Button onClick={() => navigation.openInvoiceGenerator({ companyId: company.id })} icon={<Plus size={16} />}>
            Create Invoice
          </Button>
        </div>
      </div>

      {company.status === 'inactive' && (
        <InlineNotice tone="warning" title="This company is inactive">
          Inactive companies are hidden from new invoice creation. Reactivate it to bill new invoices.
        </InlineNotice>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
            <Building2 size={30} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900">{company.shortName}</h1>
              <EntityStatusBadge status={company.status} />
              {company.category && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  {company.category}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600">{company.name}</p>
            <div className="mt-4 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
              <InfoLine icon={<MapPin size={15} />} label="Billing Address" value={company.address || 'Not provided'} />
              <InfoLine icon={<Phone size={15} />} label="Contact Details" value={company.contactDetails || 'Not provided'} />
              <InfoLine icon={<FileText size={15} />} label="GSTIN / Registration No." value={company.gstin || 'Not provided'} />
              <InfoLine
                icon={<Mail size={15} />}
                label="Advocates"
                value={company.advocates.map((advocate) => advocate.name).join(', ') || 'No advocate assigned'}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Total invoices" value={String(company.invoiceCount)} icon={<FileText size={18} />} tone="blue" />
        <StatTile label="Total billed" value={formatCurrency(company.totalBilled)} icon={<Layers size={18} />} tone="violet" />
        <StatTile label="Amount received" value={formatCurrency(received)} icon={<FileText size={18} />} tone="emerald" />
        <StatTile label="Pending amount" value={formatCurrency(pending)} icon={<FileText size={18} />} tone="orange" />
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Layers size={18} className="text-blue-700" />
            <h2 className="font-bold text-slate-900">Invoice Templates</h2>
          </div>
          <div className="space-y-3">
            {company.templates.map((template) => {
              const config = template.templateConfiguration
              return (
                <div key={template.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900">{template.templateName}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        documentTypeForTemplate(config) === 'reimbursement'
                          ? 'bg-violet-50 text-violet-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {documentTypeLabel(documentTypeForTemplate(config))}
                    </span>
                    {template.isDefault && (
                      <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700">
                        Default
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{config.description}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600">
                      Title: {config.title}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600">
                      Amount = {config.format === 'home-credit' ? 'Cases × Payout + Expenses' : config.format === 'indusind' ? 'Cases × Fee + Stamp Duty' : 'Qty × Rate'}
                    </span>
                    {config.requiresBillingPeriod && (
                      <span className="rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-700">Billing period required</span>
                    )}
                    {config.identityConflict && (
                      <span className="rounded-md bg-rose-50 px-2 py-1 font-medium text-rose-700">Identity confirmation required</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Users size={18} className="text-violet-700" />
            <h2 className="font-bold text-slate-900">Associated Advocates</h2>
          </div>
          {company.advocates.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
              No advocates are linked to this company. Edit the company to assign advocates.
            </p>
          ) : (
            <div className="space-y-3">
              {company.advocates.map((advocate) => (
                <button
                  key={advocate.id}
                  type="button"
                  onClick={() => navigation.openAdvocate(advocate.id)}
                  className="flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3.5 text-left transition hover:border-slate-300 hover:bg-slate-50"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-50 font-bold text-violet-700">
                    {initials(advocate.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">{advocate.name}</p>
                    <p className="truncate text-xs text-slate-500">{advocate.qualification}</p>
                  </div>
                  <ArrowUpRight size={15} className="shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          )}
          <p className="mt-4 text-xs leading-relaxed text-slate-400">
            Only active advocates associated with this company appear in the invoice generator when this company is selected.
          </p>
        </section>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div>
            <h2 className="font-bold text-slate-900">Invoice History</h2>
            <p className="mt-1 text-xs text-slate-500">All invoices raised for {company.shortName}.</p>
          </div>
          <button
            type="button"
            onClick={() => navigation.navigate({ name: 'invoices', invoiceFilters: { companyId: company.id } })}
            className="inline-flex items-center gap-1 text-sm font-semibold text-blue-700 hover:text-blue-900"
          >
            Open in Invoices <ArrowUpRight size={15} />
          </button>
        </div>
        {invoices.length === 0 ? (
          <EmptyState
            icon={<FileText size={32} />}
            title="No invoices yet"
            message="Create the first invoice for this company."
            action={
              <Button size="sm" onClick={() => navigation.openInvoiceGenerator({ companyId: company.id })} icon={<Plus size={14} />}>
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
                  <th className="px-5 py-3.5 font-semibold">Advocate</th>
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
                    <td className="px-5 py-3.5 text-sm text-slate-600">{invoice.advocateName}</td>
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

      <CompanyFormModal
        open={editOpen}
        company={company}
        advocates={advocates}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => {
          toast.success(`${saved.shortName} updated.`)
          setEditOpen(false)
          navigation.bumpDataVersion()
        }}
      />

      <ConfirmDialog
        open={toggleOpen}
        title={company.status === 'active' ? 'Deactivate company?' : 'Activate company?'}
        message={
          company.status === 'active'
            ? `${company.shortName} will be marked inactive and hidden from new invoice creation. Existing invoices are not changed.`
            : `${company.shortName} will be marked active and available again for new invoices.`
        }
        confirmLabel={company.status === 'active' ? 'Deactivate' : 'Activate'}
        tone={company.status === 'active' ? 'danger' : 'primary'}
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
