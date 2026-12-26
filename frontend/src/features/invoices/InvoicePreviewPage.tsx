import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Copy,
  FileDown,
  History,
  Pencil,
  Printer,
  RotateCcw,
  Wallet,
} from 'lucide-react'
import type { Invoice, InvoiceAuditLog, InvoicePdfArtifact } from '@advocatedesk/shared'
import { invoiceService } from '../../services/invoiceService'
import { errorMessage, isCloudWorkspaceMode } from '../../services/api'
import { downloadCloudPdfArtifact } from '../../services/cloudApi'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/Modal'
import { ErrorState, InlineNotice, LoadingState } from '../../components/ui/Feedback'
import { DocumentStatusBadge, PaymentStatusBadge, SampleBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/ui/Toast'
import { formatCurrency, formatDateIN, formatDateLong, formatDateTime, humanize } from '../../utils/format'
import { documentTypeForTemplate, documentTypeLabel } from '@advocatedesk/shared'
import { invoiceViewFromInvoice } from './invoiceView'
import { InvoiceDocument } from './templates/InvoiceDocument'
import { CancelInvoiceModal, RecordPaymentModal } from './InvoiceActionModals'
import { exportInvoicePdf, printInvoice } from './invoiceFileActions'

type ConfirmKind = 'finalize' | 'markPaid' | 'markUnpaid' | null

function auditDetail(log: InvoiceAuditLog): string {
  const next = log.newValue ?? {}
  const prev = log.previousValue ?? {}
  switch (log.action) {
    case 'created':
      return `Draft created with ${String(next.itemCount ?? 0)} entries for ${formatCurrency(Number(next.totalAmount ?? 0))}.`
    case 'updated':
      return `Draft revised. Total ${formatCurrency(Number(prev.totalAmount ?? 0))} → ${formatCurrency(Number(next.totalAmount ?? 0))}; entries ${String(prev.itemCount ?? '?')} → ${String(next.itemCount ?? '?')}.`
    case 'revised':
      return `Finalized invoice revised. Total ${formatCurrency(Number(prev.totalAmount ?? 0))} → ${formatCurrency(Number(next.totalAmount ?? 0))}; entries ${String(prev.itemCount ?? '?')} → ${String(next.itemCount ?? '?')}.`
    case 'finalized':
      return `Document finalized. Total ${formatCurrency(Number(next.totalAmount ?? 0))}.`
    case 'cancelled':
      return `Document cancelled. Reason: ${String(next.reason ?? 'Not provided')}`
    case 'payment_recorded':
      return `Payment of ${formatCurrency(Number(next.paymentAmount ?? 0), { decimals: true })} recorded. Received ${formatCurrency(Number(prev.amountReceived ?? 0))} → ${formatCurrency(Number(next.amountReceived ?? 0))}.${next.note ? ` Note: ${String(next.note)}` : ''}`
    case 'marked_paid':
      return `Marked as fully paid. Received ${formatCurrency(Number(prev.amountReceived ?? 0))} → ${formatCurrency(Number(next.amountReceived ?? 0))}.`
    case 'marked_unpaid':
      return `Payment records reset. Received ${formatCurrency(Number(prev.amountReceived ?? 0))} → ${formatCurrency(Number(next.amountReceived ?? 0))}.`
    case 'pdf_exported':
      return `PDF exported to ${String(next.path ?? '')}`
    case 'duplicated':
      return `Duplicated from invoice #${String(prev.sourceInvoiceNumber ?? prev.invoiceId ?? '')} as a new draft.`
    default:
      return ''
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function fileNameFromPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export default function InvoicePreviewPage({ invoiceId }: { invoiceId: number }) {
  const navigation = useNavigation()
  const toast = useToast()
  const cloudMode = isCloudWorkspaceMode()
  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [artifactBusy, setArtifactBusy] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<ConfirmKind>(null)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setInvoice(await invoiceService.get(invoiceId))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [invoiceId])

  useEffect(() => {
    void load()
  }, [load])

  async function runConfirm() {
    if (!invoice || !confirm) return
    setBusy(confirm)
    try {
      let updated: Invoice
      if (confirm === 'finalize') {
        updated = await invoiceService.finalize(invoice.id)
        toast.success(`Invoice ${updated.invoiceNumber} finalized.`)
      } else if (confirm === 'markPaid') {
        updated = await invoiceService.markPaid(invoice.id)
        toast.success(`Invoice ${updated.invoiceNumber} marked as paid.`)
      } else {
        updated = await invoiceService.markUnpaid(invoice.id)
        toast.success(`Invoice ${updated.invoiceNumber} marked as unpaid.`)
      }
      setInvoice(updated)
      setConfirm(null)
      navigation.bumpDataVersion()
    } catch (err) {
      toast.error(errorMessage(err))
      setConfirm(null)
    } finally {
      setBusy(null)
    }
  }

  async function handleDuplicate() {
    if (!invoice) return
    setBusy('duplicate')
    try {
      const copy = await invoiceService.duplicate(invoice.id)
      toast.success(`Created draft ${copy.invoiceNumber} from ${invoice.invoiceNumber}.`)
      navigation.bumpDataVersion()
      navigation.navigate({ name: 'invoice-preview', invoiceId: copy.id })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function handleExport() {
    if (!invoice) return
    setBusy('pdf')
    try {
      const ok = await exportInvoicePdf(invoice, toast)
      if (ok) {
        navigation.bumpDataVersion()
        setInvoice(await invoiceService.get(invoice.id))
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function handlePrint() {
    if (!invoice) return
    setBusy('print')
    await printInvoice(invoice, toast)
    setBusy(null)
  }

  async function handleArtifactDownload(artifact: InvoicePdfArtifact) {
    setArtifactBusy(artifact.id)
    try {
      const fileName = await downloadCloudPdfArtifact(artifact)
      toast.success(`Downloaded ${fileName} from private cloud storage.`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setArtifactBusy(null)
    }
  }

  if (loading && !invoice) return <LoadingState label="Loading invoice…" />
  if (error && !invoice) return <ErrorState message={error} onRetry={() => void load()} />
  if (!invoice) return null

  const view = invoiceViewFromInvoice(invoice)
  const outstanding = Math.max(0, Math.round((invoice.totalAmount - invoice.amountReceived) * 100) / 100)
  const isDraft = invoice.documentStatus === 'draft'
  const isFinalized = invoice.documentStatus === 'finalized'
  const isCancelled = invoice.documentStatus === 'cancelled'
  const logs = [...invoice.auditLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const artifacts = invoice.pdfArtifacts ?? []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigation.goBack()}
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft size={16} /> Back
          </button>
          <span className="text-slate-300">/</span>
          <div>
            <h1 className="text-lg font-bold text-slate-900">{invoice.invoiceNumber}</h1>
            <p className="text-xs text-slate-500">{invoice.companyName}</p>
          </div>
          <DocumentStatusBadge status={invoice.documentStatus} />
          <PaymentStatusBadge status={invoice.paymentStatus} />
          {invoice.isSample && <SampleBadge label="Sample record" />}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isCancelled && (
            <Button variant="secondary" onClick={() => navigation.openInvoiceGenerator({ invoiceId: invoice.id })} icon={<Pencil size={15} />}>
              {isDraft ? 'Edit Draft' : 'Edit Invoice'}
            </Button>
          )}
          {isDraft && (
            <Button onClick={() => setConfirm('finalize')} icon={<CheckCircle2 size={16} />}>
              Finalize Invoice
            </Button>
          )}
          {isFinalized && invoice.paymentStatus !== 'paid' && (
            <>
              <Button variant="secondary" onClick={() => setPaymentOpen(true)} icon={<Wallet size={15} />}>
                Record Payment
              </Button>
              <Button onClick={() => setConfirm('markPaid')} icon={<CheckCircle2 size={16} />}>
                Mark as Paid
              </Button>
            </>
          )}
          {isFinalized && invoice.amountReceived > 0 && (
            <Button variant="secondary" onClick={() => setConfirm('markUnpaid')} icon={<RotateCcw size={15} />}>
              Mark as Unpaid
            </Button>
          )}
          <Button variant="secondary" loading={busy === 'pdf'} onClick={() => void handleExport()} icon={<FileDown size={15} />}>
            Export PDF
          </Button>
          <Button variant="secondary" loading={busy === 'print'} onClick={() => void handlePrint()} icon={<Printer size={15} />}>
            Print
          </Button>
          <Button variant="secondary" loading={busy === 'duplicate'} onClick={() => void handleDuplicate()} icon={<Copy size={15} />}>
            Duplicate
          </Button>
          {!isCancelled && (
            <Button variant="dangerOutline" onClick={() => setCancelOpen(true)} icon={<Ban size={15} />}>
              Cancel Invoice
            </Button>
          )}
        </div>
      </div>

      {invoice.isSample && (
        <InlineNotice tone="warning" title="Sample demonstration record">
          This invoice was seeded from a supplied reference document for demonstration only. Its payment status is
          recorded as unpaid because no payment evidence was provided. Use <strong>Duplicate</strong> to create a new
          editable draft, or record a payment if this reflects a real receipt.
        </InlineNotice>
      )}

      {isDraft && (
        <InlineNotice tone="info" title="Draft invoice">
          Drafts can be edited freely and do not count as finalized documents. Finalize the invoice to mark it as issued
          and enable payment tracking.
        </InlineNotice>
      )}

      {isFinalized && (
        <InlineNotice tone="info" title="Finalized invoice">
          This invoice is finalized. You can still revise it with <strong>Edit Invoice</strong>, record or reset
          payments, duplicate it or cancel it. Revisions are tracked in the audit history below.
        </InlineNotice>
      )}

      {isCancelled && (
        <InlineNotice tone="danger" title="Cancelled invoice">
          This invoice is retained for audit purposes only. It is excluded from billing totals and reports, and its
          document and payment details can no longer be changed. You can duplicate it to create a fresh draft.
        </InlineNotice>
      )}

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <div className="invoice-stage">
            <InvoiceDocument view={view} />
          </div>
        </div>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-bold text-slate-900">Payment Summary</h2>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Subtotal</dt>
                <dd className="font-medium text-slate-800">{formatCurrency(invoice.subtotal, { decimals: true })}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Tax</dt>
                <dd className="font-medium text-slate-800">{formatCurrency(invoice.taxAmount, { decimals: true })}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-slate-100 pt-2.5">
                <dt className="font-semibold text-slate-700">Total</dt>
                <dd className="text-base font-bold text-slate-900">{formatCurrency(invoice.totalAmount, { decimals: true })}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Amount received</dt>
                <dd className="font-medium text-emerald-700">{formatCurrency(invoice.amountReceived, { decimals: true })}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Outstanding</dt>
                <dd className="font-semibold text-amber-700">{formatCurrency(outstanding, { decimals: true })}</dd>
              </div>
            </dl>

            {isDraft && (
              <p className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
                <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-500" />
                Payments can only be recorded after the invoice is finalized.
              </p>
            )}

            {isFinalized && invoice.paymentStatus !== 'paid' && (
              <div className="mt-4 grid gap-2">
                <Button size="sm" onClick={() => setPaymentOpen(true)} icon={<Wallet size={14} />}>
                  Record Payment
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setConfirm('markPaid')} icon={<CheckCircle2 size={14} />}>
                  Mark as Fully Paid
                </Button>
              </div>
            )}
            {isFinalized && invoice.amountReceived > 0 && (
              <Button
                size="sm"
                variant="secondary"
                className="mt-2 w-full"
                onClick={() => setConfirm('markUnpaid')}
                icon={<RotateCcw size={14} />}
              >
                Mark as Unpaid
              </Button>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-bold text-slate-900">Invoice Details</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <Detail
                label="Document type"
                value={documentTypeLabel(documentTypeForTemplate(view.template))}
              />
              <Detail label="Advocate" value={invoice.advocateName} />
              <Detail label="Company" value={invoice.companyName} />
              <Detail label="Template" value={invoice.templateName} />
              <Detail label="Invoice date" value={`${formatDateLong(invoice.invoiceDate)} (${formatDateIN(invoice.invoiceDate)})`} />
              {invoice.billingPeriod && <Detail label="Billing period" value={invoice.billingPeriod} />}
              {invoice.referenceNumber && <Detail label="Reference" value={invoice.referenceNumber} />}
              <Detail label="Entries" value={`${invoice.items.length} line item${invoice.items.length === 1 ? '' : 's'}`} />
              <Detail label="Created" value={formatDateTime(invoice.createdAt)} />
              <Detail label="Last updated" value={formatDateTime(invoice.updatedAt)} />
              {invoice.lastPdfPath && <Detail label="Last PDF export" value={invoice.lastPdfPath} />}
            </dl>
            {invoice.notes && (
              <div className="mt-4 rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Notes</p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{invoice.notes}</p>
              </div>
            )}
          </section>

          {artifacts.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2">
                <FileDown size={17} className="text-blue-700" />
                <h2 className="font-bold text-slate-900">PDF Exports</h2>
                <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                  {artifacts.length}
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                Stored privately in the shared cloud workspace. Historical exports are kept separate from PDFs
                generated from the current invoice.
              </p>
              <ul className="mt-3 max-h-[360px] space-y-3 overflow-y-auto pr-1">
                {artifacts.map((artifact) => (
                  <li key={artifact.id} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-800" title={artifact.storagePath}>
                          {fileNameFromPath(artifact.storagePath)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {artifact.kind === 'historical_export' ? 'Historical export' : 'Current generated'}
                        </p>
                      </div>
                      {cloudMode && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={artifactBusy === artifact.id}
                          onClick={() => void handleArtifactDownload(artifact)}
                          icon={<FileDown size={13} />}
                        >
                          Download
                        </Button>
                      )}
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <div>
                        <dt className="inline text-slate-400">Created </dt>
                        <dd className="inline">{artifact.createdAt ? formatDateTime(artifact.createdAt) : '—'}</dd>
                      </div>
                      <div>
                        <dt className="inline text-slate-400">Size </dt>
                        <dd className="inline">{formatBytes(artifact.sizeBytes)}</dd>
                      </div>
                      <div>
                        <dt className="inline text-slate-400">Pages </dt>
                        <dd className="inline">{artifact.pageCount ?? '—'}</dd>
                      </div>
                      <div>
                        <dt className="inline text-slate-400">Source </dt>
                        <dd className="inline">
                          {artifact.source === 'legacy_migration' ? 'Legacy import' : 'App export'}
                        </dd>
                      </div>
                    </dl>
                    <p className="mt-1.5 truncate font-mono text-[10px] text-slate-400" title={artifact.sha256}>
                      SHA-256 {artifact.sha256.slice(0, 16)}…
                    </p>
                    <p className="mt-0.5 break-all font-mono text-[10px] text-slate-400">
                      {artifact.bucketId}/{artifact.storagePath}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <History size={17} className="text-blue-700" />
              <h2 className="font-bold text-slate-900">Audit History</h2>
              <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                {logs.length}
              </span>
            </div>
            <ol className="mt-4 max-h-[420px] space-y-4 overflow-y-auto pr-1">
              {logs.map((log) => (
                <li key={log.id} className="relative border-l-2 border-slate-100 pl-4">
                  <span className="absolute -left-[5px] top-1 h-2 w-2 rounded-full bg-blue-500" />
                  <p className="text-sm font-semibold text-slate-800">{humanize(log.action)}</p>
                  <p className="text-[11px] text-slate-400">{formatDateTime(log.createdAt)}</p>
                  {auditDetail(log) && <p className="mt-1 text-xs leading-relaxed text-slate-500">{auditDetail(log)}</p>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={
          confirm === 'finalize'
            ? 'Finalize this invoice?'
            : confirm === 'markPaid'
              ? 'Mark invoice as fully paid?'
              : 'Mark invoice as unpaid?'
        }
        message={
          confirm === 'finalize' ? (
            <>
              Finalizing marks the invoice as issued and enables payment tracking. You can still revise it later or
              cancel it, and every revision is recorded in the audit history. The document is stamped with the current
              date and time in the audit history.
            </>
          ) : confirm === 'markPaid' ? (
            <>
              This will record the full outstanding balance of{' '}
              <strong>{formatCurrency(outstanding, { decimals: true })}</strong> as received and mark the payment status
              as Paid. The action is recorded in the audit history.
            </>
          ) : (
            <>
              This will reset the recorded receipts (<strong>{formatCurrency(invoice.amountReceived, { decimals: true })}</strong>)
              to zero and mark the payment status as Unpaid. The change is recorded in the audit history.
            </>
          )
        }
        confirmLabel={confirm === 'finalize' ? 'Finalize Invoice' : confirm === 'markPaid' ? 'Mark as Paid' : 'Mark as Unpaid'}
        tone={confirm === 'markUnpaid' ? 'danger' : 'primary'}
        busy={busy === confirm && confirm !== null}
        onConfirm={() => void runConfirm()}
        onCancel={() => setConfirm(null)}
      />

      <RecordPaymentModal
        invoice={paymentOpen ? invoice : null}
        onClose={() => setPaymentOpen(false)}
        onDone={(updated, message) => {
          setPaymentOpen(false)
          setInvoice(updated)
          toast.success(message)
          navigation.bumpDataVersion()
        }}
      />

      <CancelInvoiceModal
        invoice={cancelOpen ? invoice : null}
        onClose={() => setCancelOpen(false)}
        onDone={(updated) => {
          setCancelOpen(false)
          setInvoice(updated)
          toast.success(`Invoice ${updated.invoiceNumber} cancelled.`)
          navigation.bumpDataVersion()
        }}
      />
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="break-words text-right font-medium text-slate-800">{value}</dd>
    </div>
  )
}
