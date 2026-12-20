import type { ReactNode } from 'react'
import type { InvoiceItem } from '../../../types'
import { formatDateIN } from '../../../utils/format'
import { getExtraNumber, getExtraString } from '../../../shared/invoiceTemplates'
import type { InvoiceView } from '../invoiceView'
import { ClassicTaxInvoice, SampleNotice } from './ClassicTaxInvoice'

function detail(label: string, value: string, key: string) {
  if (!value) return null
  return (
    <div key={key} className="item-desc-line">
      <strong>{label}:</strong> {value}
    </div>
  )
}

function renderGenericDescription(view: InvoiceView, item: InvoiceItem) {
  const fields = view.template.itemFields
  const has = (field: string) => fields.includes(field as never)
  const lines: ReactNode[] = []

  if (item.borrowerName) {
    lines.push(
      <div key="borrower" className="item-desc-line">
        <strong>{item.borrowerName}</strong>
      </div>,
    )
  }
  if (item.loanNumber && has('loanNumber')) lines.push(detail('Loan / LAN No.', item.loanNumber, 'loan'))
  if (item.caseNumber) lines.push(detail('Case No.', item.caseNumber, 'case'))
  if (item.orderDate) lines.push(detail('Order Date', formatDateIN(item.orderDate), 'orderDate'))
  if (item.location) lines.push(detail('Location', item.location, 'location'))
  if (has('region')) lines.push(detail('Region', getExtraString(item, 'region'), 'region'))
  if (has('branch')) lines.push(detail('Branch', getExtraString(item, 'branch'), 'branch'))
  if (has('product')) lines.push(detail('Product', getExtraString(item, 'product'), 'product'))
  if (has('serviceType')) lines.push(detail('Type of Service', getExtraString(item, 'serviceType'), 'serviceType'))
  if (has('dateType')) lines.push(detail('Date Type', getExtraString(item, 'dateType'), 'dateType'))
  const extraLabels: Record<string, string> = {
    stampDuty: 'Stamp Duty',
    payoutGrid: 'Payout Grid',
    campCharges: 'LA Camp Charges',
    miscExpenses: 'Misc. Expenses',
    courtFee: 'Court Fee',
  }
  const extras = ['stampDuty', 'payoutGrid', 'campCharges', 'miscExpenses', 'courtFee'] as const
  for (const key of extras) {
    if (!has(key)) continue
    const value = getExtraNumber(item, key)
    if (value > 0) lines.push(detail(extraLabels[key] ?? key, String(value), key))
  }

  return (
    <>
      <div className="item-desc-main">{item.description}</div>
      {lines}
    </>
  )
}

/**
 * Generic classic tax invoice used for all other panel companies (Authum, Federal,
 * Grihum, ISARC, Mahindra, Chola, Sitaara, South Indian Bank, Varthana, Vastu,
 * Vastu reimbursement, and newly added companies). Columns adapt to the template fields.
 */
export function StandardTemplate({ view }: { view: InvoiceView }) {
  return (
    <ClassicTaxInvoice
      view={view}
      renderDescription={(item) => renderGenericDescription(view, item)}
      descriptionHeading={view.template.descriptionLabel || 'Description'}
      quantityHeading={view.template.quantityLabel || 'Quantity'}
      feeHeading={view.template.rateLabel || 'Fees'}
      amountHeading="Total"
    />
  )
}

/** Placeholder export to keep SampleNotice reachable for custom template composers. */
export { SampleNotice }
