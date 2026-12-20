import type { InvoiceItem } from '../../../types'
import { formatDateIN } from '../../../utils/format'
import type { InvoiceView } from '../invoiceView'
import { ClassicTaxInvoice } from './ClassicTaxInvoice'
import { getExtraString } from '../../../shared/invoiceTemplates'

function renderDescription(item: InvoiceItem) {
  const party = [item.borrowerName, item.loanNumber].filter(Boolean).join(' / ')
  const extras = [item.caseNumber ? `CASE NO. ${item.caseNumber}` : '', item.location ? `LOCATION:- ${item.location}` : '']
    .filter(Boolean)
    .join(' / ')
  const serviceType = getExtraString(item, 'serviceType')
  return (
    <>
      <div className="item-desc-main">{item.description}</div>
      {(party || item.orderDate) && (
        <div className="item-desc-line">
          {party}
          {party && item.orderDate ? ' / ' : ''}
          {item.orderDate ? `DATED ${formatDateIN(item.orderDate)}` : ''}
        </div>
      )}
      {serviceType && serviceType !== item.description && <div className="item-desc-line">{serviceType}</div>}
      {extras && <div className="item-desc-line">{extras}</div>}
    </>
  )
}

/**
 * Aditya Birla Capital – service-based tax invoice modelled on ADITYA BIRLA.docx.
 * The advocate identity printed here is the invoicing advocate confirmed when the
 * invoice was created (the source stationery/header conflict is handled in the generator).
 */
export function AdityaBirlaTemplate({ view }: { view: InvoiceView }) {
  return (
    <ClassicTaxInvoice
      view={view}
      renderDescription={renderDescription}
      descriptionHeading="Description"
      quantityHeading="STSL"
      feeHeading="Fees"
      amountHeading="Total"
    />
  )
}
