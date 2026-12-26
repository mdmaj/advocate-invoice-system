import type { InvoiceItem } from '@advocatedesk/shared'
import { formatDateIN } from '../../../utils/format'
import type { InvoiceView } from '../invoiceView'
import { ClassicTaxInvoice } from './ClassicTaxInvoice'

function renderDescription(item: InvoiceItem, index: number) {
  const party = [item.borrowerName, item.loanNumber ? `LOAN NO. ${item.loanNumber}` : ''].filter(Boolean)
  return (
    <>
      <div className="item-desc-main">
        {item.description}
        {item.orderDate ? ` DATED ${formatDateIN(item.orderDate)}` : ''}
      </div>
      {party.length > 0 && (
        <div className="item-desc-line">
          {index + 1}). {party.join(' / ')}
        </div>
      )}
      {(item.caseNumber || item.location) && (
        <div className="item-desc-line">
          {[item.caseNumber ? `CASE NO. ${item.caseNumber}` : '', item.location ? `LOCATION:- ${item.location}` : '']
            .filter(Boolean)
            .join(' / ')}
        </div>
      )}
    </>
  )
}

/** ACRE – Sec. 14 Orders tax invoice, modelled on the supplied ACRE.docx layout. */
export function AcreTemplate({ view }: { view: InvoiceView }) {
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
