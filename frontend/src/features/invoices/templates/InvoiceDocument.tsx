import type { InvoiceView } from '../invoiceView'
import { AcreTemplate } from './AcreTemplate'
import { AdityaBirlaTemplate } from './AdityaBirlaTemplate'
import { AuBankTemplate } from './AuBankTemplate'
import { HomeCreditTemplate } from './HomeCreditTemplate'
import { IndusIndTemplate } from './IndusIndTemplate'
import { StandardTemplate } from './StandardTemplate'
import './print.css'

/** Dispatches to the company-specific template recorded in the invoice snapshot. */
export function InvoiceDocument({ view }: { view: InvoiceView }) {
  if (view.template.format === 'home-credit') return <HomeCreditTemplate view={view} />
  if (view.template.format === 'indusind') return <IndusIndTemplate view={view} />
  switch (view.template.variant) {
    case 'acre':
      return <AcreTemplate view={view} />
    case 'aditya-birla':
      return <AdityaBirlaTemplate view={view} />
    case 'au-bank':
      return <AuBankTemplate view={view} />
    default:
      return <StandardTemplate view={view} />
  }
}
