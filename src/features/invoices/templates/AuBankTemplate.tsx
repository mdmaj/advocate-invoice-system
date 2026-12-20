import type { InvoiceItem } from '../../../types'
import { formatDateIN } from '../../../utils/format'
import { getExtraString } from '../../../shared/invoiceTemplates'
import type { InvoiceView } from '../invoiceView'
import { ClassicTaxInvoice } from './ClassicTaxInvoice'

function renderDescription(item: InvoiceItem) {
  const dateType = getExtraString(item, 'dateType') === 'Withdrawn' ? 'WITHDRAWN' : 'Order'
  return (
    <>
      <div className="item-desc-main">{item.borrowerName || item.description}</div>
      {item.borrowerName && item.description && <div className="item-desc-line">{item.description}</div>}
      {item.loanNumber && <div className="item-desc-line">Lan No. {item.loanNumber}</div>}
      {item.orderDate && (
        <div className="item-desc-line">
          {dateType} Dated: {formatDateIN(item.orderDate)}
        </div>
      )}
      {item.caseNumber && <div className="item-desc-line">Case No. {item.caseNumber}</div>}
      {item.location && <div className="item-desc-line">Location:- {item.location}</div>}
    </>
  )
}

/** AU Small Finance Bank – Sec. 14 / withdrawal tax invoice, modelled on AU BANK.docx. */
export function AuBankTemplate({ view }: { view: InvoiceView }) {
  return (
    <ClassicTaxInvoice
      view={view}
      renderDescription={renderDescription}
      descriptionHeading="Description"
      quantityHeading="Quantity"
      feeHeading="Fees"
      amountHeading="Total"
    />
  )
}
