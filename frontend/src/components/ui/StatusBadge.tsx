import type { DocumentStatus, EntityStatus, PaymentStatus } from '@advocatedesk/shared'

const base = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold'

const documentStyles: Record<DocumentStatus, string> = {
  draft: 'bg-slate-100 text-slate-600',
  finalized: 'bg-blue-50 text-blue-700',
  cancelled: 'bg-rose-50 text-rose-700',
}

const documentLabels: Record<DocumentStatus, string> = {
  draft: 'Draft',
  finalized: 'Finalized',
  cancelled: 'Cancelled',
}

const paymentStyles: Record<PaymentStatus, string> = {
  unpaid: 'bg-amber-50 text-amber-700',
  partially_paid: 'bg-violet-50 text-violet-700',
  paid: 'bg-emerald-50 text-emerald-700',
}

const paymentLabels: Record<PaymentStatus, string> = {
  unpaid: 'Unpaid',
  partially_paid: 'Partially Paid',
  paid: 'Paid',
}

export function DocumentStatusBadge({ status }: { status: DocumentStatus }) {
  return <span className={`${base} ${documentStyles[status]}`}>{documentLabels[status]}</span>
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <span className={`${base} ${paymentStyles[status]}`}>{paymentLabels[status]}</span>
}

export function EntityStatusBadge({ status }: { status: EntityStatus }) {
  return (
    <span
      className={`${base} ${
        status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
      }`}
    >
      {status === 'active' ? 'Active' : 'Inactive'}
    </span>
  )
}

export function SampleBadge({ label = 'Sample' }: { label?: string }) {
  return (
    <span className={`${base} border border-amber-200 bg-amber-50 text-amber-800`}>
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      {label}
    </span>
  )
}

