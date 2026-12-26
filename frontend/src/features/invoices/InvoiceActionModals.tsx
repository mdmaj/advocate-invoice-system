import { useEffect, useState, type FormEvent } from 'react'
import type { Invoice } from '@advocatedesk/shared'
import { invoiceService } from '../../services/invoiceService'
import { errorMessage } from '../../services/api'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { FormField, InlineNotice } from '../../components/ui/Feedback'
import { formatCurrency, formatDateIN } from '../../utils/format'

export function RecordPaymentModal({
  invoice,
  onClose,
  onDone,
}: {
  invoice: Invoice | null
  onClose: () => void
  onDone: (invoice: Invoice, message: string) => void
}) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const outstanding = invoice ? Math.max(0, Math.round((invoice.totalAmount - invoice.amountReceived) * 100) / 100) : 0

  useEffect(() => {
    if (invoice) {
      setAmount(String(outstanding))
      setNote('')
      setError(null)
    }
  }, [invoice, outstanding])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!invoice) return
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter a payment amount greater than zero.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const updated = await invoiceService.recordPayment(invoice.id, { amount: value, note: note.trim() || undefined })
      onDone(updated, `${formatCurrency(value, { decimals: value % 1 !== 0 })} recorded against ${updated.invoiceNumber}.`)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={Boolean(invoice)}
      onClose={saving ? () => undefined : onClose}
      title="Record Payment"
      subtitle={invoice ? `${invoice.invoiceNumber} · ${invoice.companyName}` : undefined}
      size="sm"
      footer={null}
    >
      {invoice && (
        <form onSubmit={submit} className="space-y-4">
          {error && <InlineNotice tone="danger">{error}</InlineNotice>}

          <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-4 text-center">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Total</p>
              <p className="mt-1 text-sm font-bold text-slate-900">{formatCurrency(invoice.totalAmount, { decimals: true })}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Received</p>
              <p className="mt-1 text-sm font-bold text-emerald-700">{formatCurrency(invoice.amountReceived, { decimals: true })}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Outstanding</p>
              <p className="mt-1 text-sm font-bold text-amber-700">{formatCurrency(outstanding, { decimals: true })}</p>
            </div>
          </div>

          <FormField label="Payment Amount (₹)" required hint="Partial payments are supported. The balance stays outstanding until fully paid.">
            <input
              type="number"
              min="0.01"
              step="0.01"
              max={outstanding}
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="form-input"
              autoFocus
            />
          </FormField>

          <FormField label="Payment Note / Reference" hint="Optional. Stored in the invoice audit history.">
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. NEFT UTR 123456 dated 20/12/2026"
              className="form-input"
            />
          </FormField>

          <p className="text-xs leading-relaxed text-slate-500">
            Invoice date {formatDateIN(invoice.invoiceDate)}. Recording a payment updates payment status only; the invoice
            document stays {invoice.documentStatus === 'finalized' ? 'finalized' : invoice.documentStatus}.
          </p>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Record Payment
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

export function CancelInvoiceModal({
  invoice,
  onClose,
  onDone,
}: {
  invoice: Invoice | null
  onClose: () => void
  onDone: (invoice: Invoice) => void
}) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (invoice) {
      setReason('')
      setError(null)
    }
  }, [invoice])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!invoice) return
    setSaving(true)
    setError(null)
    try {
      const updated = await invoiceService.cancel(invoice.id, reason.trim() || undefined)
      onDone(updated)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={Boolean(invoice)}
      onClose={saving ? () => undefined : onClose}
      title="Cancel Invoice"
      subtitle={invoice ? `${invoice.invoiceNumber} · ${formatCurrency(invoice.totalAmount)}` : undefined}
      size="sm"
      footer={null}
    >
      {invoice && (
        <form onSubmit={submit} className="space-y-4">
          {error && <InlineNotice tone="danger">{error}</InlineNotice>}

          <InlineNotice tone="warning" title="This keeps the invoice number for audit purposes">
            A cancelled invoice is retained in the register with a <strong>Cancelled</strong> document status, is excluded
            from billing totals and reports, and cannot be edited or receive payments. If this invoice was recorded as paid,
            its received amount will no longer count towards collections.
          </InlineNotice>

          <FormField label="Cancellation Reason" hint="Optional. Recorded in the invoice audit history.">
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              placeholder="e.g. Issued with incorrect details; replaced by new invoice"
              className="form-input resize-none"
            />
          </FormField>

          <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Keep Invoice
            </Button>
            <Button type="submit" variant="danger" loading={saving}>
              Cancel Invoice
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
