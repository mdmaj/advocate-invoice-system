import { getExtraNumber, getExtraString } from '../../../shared/invoiceTemplates'
import { formatCurrency, formatDateIN, numberToWordsINR } from '../../../utils/format'
import type { InvoiceView } from '../invoiceView'
import { SampleNotice } from './ClassicTaxInvoice'

/**
 * IndusInd Bank – corporate vendor invoice modelled on INDUSIND BANK.docx.
 * Item amount = No. of Cases × Fee Per Case + Stamp Duty / Court Fees.
 */
export function IndusIndTemplate({ view }: { view: InvoiceView }) {
  const advocate = view.advocate
  const company = view.company
  const bank = view.bank
  const meta = view.metadata
  const period = view.billingPeriod || ''
  const items = view.items
  const paddingRows = Math.max(0, 4 - items.length)
  const taxMode = meta.taxMode ?? view.template.defaultTaxMode ?? 'none'
  const taxRate = Number(meta.taxRate ?? 0)
  const halfRate = Number((taxRate / 2).toFixed(2))
  const cgst = taxMode === 'cgst_sgst' ? view.taxAmount / 2 : taxMode === 'igst' ? 0 : 0
  const sgst = taxMode === 'cgst_sgst' ? view.taxAmount / 2 : 0
  const igst = taxMode === 'igst' ? view.taxAmount : 0
  const serviceTaxNo = meta.serviceTaxNo?.trim() || 'NA'
  const sacCode = meta.sacCode?.trim() || 'NA'
  const vendorGst = meta.gstNumber?.trim() || 'NA'
  const reverseCharge = meta.reverseCharge?.trim()
  const reTitle = `Re - Legal Bill Claim${period ? ` for ${period}` : ''}`
  const intro = `Please find the legal bill details${period ? ` for the month of ${period}` : ''}.`

  const totals = items.reduce(
    (acc, item) => {
      acc.cases += Number(item.quantity) || 0
      acc.stamp += getExtraNumber(item, 'stampDuty')
      acc.amount += Number(item.amount) || 0
      return acc
    },
    { cases: 0, stamp: 0, amount: 0 },
  )

  return (
    <div className="invoice-paper">
      <div className="doc-sheet">
        <SampleNotice view={view} />

        <table className="ii-top">
          <colgroup>
            <col style={{ width: '52%' }} />
            <col style={{ width: '48%' }} />
          </colgroup>
          <tbody>
            <tr>
              <td>
                <div className="ii-invoice-label">Invoice No : {view.invoiceNumber}</div>
                <div style={{ fontWeight: 700, marginTop: 2 }}>Dated : {formatDateIN(view.invoiceDate)}</div>
                {view.referenceNumber && <div style={{ marginTop: 2 }}>Ref. : {view.referenceNumber}</div>}
              </td>
              <td>
                <div className="ii-muted">Vendor&apos;s Name</div>
                <div className="ii-vendor-name">{advocate.name.toUpperCase()}</div>
                {advocate.address && <div>Office: {advocate.address}</div>}
                {advocate.email && <div>Email: {advocate.email}</div>}
                {advocate.phone && <div>Mobile: {advocate.phone}</div>}
              </td>
            </tr>
            <tr>
              <td>
                <div>The Head,</div>
                <div>Debt Management,</div>
                <div style={{ fontWeight: 700 }}>{company.name}</div>
                {company.address && <div>{company.address}</div>}
                {company.contactDetails && <div>{company.contactDetails}</div>}
                <div style={{ marginTop: 2 }}>GST No: {company.gstin || 'NA'}</div>
              </td>
              <td>
                <div>PAN No : {advocate.panNumber || 'NA'}</div>
                <div>GST No : {vendorGst}</div>
                <div>SAC Code : {sacCode}</div>
                <div>Service Tax No : {serviceTaxNo}</div>
                {reverseCharge && <div>Reverse Charge : {reverseCharge}</div>}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="ii-re">{reTitle}</div>
        <p className="ii-body">{intro}</p>

        <table className="ii-table">
          <colgroup>
            <col style={{ width: '5%' }} />
            <col style={{ width: '40%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '22%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Sr. No.</th>
              <th>Particulars</th>
              <th>Stamp Duty / Court Fees</th>
              <th>Fee Per Case</th>
              <th>No. of Cases</th>
              <th>Payout Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const product = getExtraString(item, 'product')
              const serviceType = getExtraString(item, 'serviceType') || item.description
              const stamp = getExtraNumber(item, 'stampDuty')
              const extraDescription =
                item.description && item.description !== serviceType && item.description !== product ? item.description : ''
              return (
                <tr key={item.id ?? index}>
                  <td className="center">{index + 1}</td>
                  <td>
                    {product && <div className="ii-product">{product}</div>}
                    <div>{serviceType}</div>
                    {extraDescription && <div>{extraDescription}</div>}
                    {(item.borrowerName || item.loanNumber || item.caseNumber) && (
                      <div style={{ fontSize: 8.6 }}>
                        {[item.borrowerName, item.loanNumber, item.caseNumber].filter(Boolean).join(' / ')}
                      </div>
                    )}
                  </td>
                  <td className="num">{stamp > 0 ? formatCurrency(stamp, { decimals: !Number.isInteger(stamp) }) : '—'}</td>
                  <td className="num">{formatCurrency(item.rate, { decimals: !Number.isInteger(item.rate) })}</td>
                  <td className="center">{item.quantity}</td>
                  <td className="num">{formatCurrency(item.amount, { decimals: true })}</td>
                </tr>
              )
            })}
            {Array.from({ length: paddingRows }).map((_, index) => (
              <tr key={`blank-${index}`}>
                <td className="center">{items.length + index + 1}</td>
                <td>&nbsp;</td>
                <td />
                <td />
                <td />
                <td />
              </tr>
            ))}
            <tr style={{ fontWeight: 700, background: '#f1f3f5' }}>
              <td colSpan={2} style={{ textAlign: 'right' }}>
                Total
              </td>
              <td className="num">{totals.stamp > 0 ? formatCurrency(totals.stamp, { decimals: true }) : '—'}</td>
              <td />
              <td className="center">{totals.cases}</td>
              <td className="num">{formatCurrency(totals.amount, { decimals: true })}</td>
            </tr>
          </tbody>
        </table>

        <table className="ii-totals">
          <tbody>
            <tr>
              <td>Bill before Tax</td>
              <td>{formatCurrency(view.subtotal, { decimals: true })}</td>
            </tr>
            <tr>
              <td>CGST @ {taxMode === 'cgst_sgst' ? `${halfRate}%` : '0.0%'}</td>
              <td>{formatCurrency(cgst, { decimals: true })}</td>
            </tr>
            <tr>
              <td>SGST @ {taxMode === 'cgst_sgst' ? `${halfRate}%` : '0.0%'}</td>
              <td>{formatCurrency(sgst, { decimals: true })}</td>
            </tr>
            <tr>
              <td>IGST @ {taxMode === 'igst' ? `${Number(taxRate.toFixed(2))}%` : '0.0%'}</td>
              <td>{formatCurrency(igst, { decimals: true })}</td>
            </tr>
            <tr className="ii-grand">
              <td>Grand Total</td>
              <td>{formatCurrency(view.totalAmount, { decimals: true })}</td>
            </tr>
          </tbody>
        </table>

        <div className="ii-words">{numberToWordsINR(view.totalAmount)}</div>
        <p className="ii-body" style={{ marginTop: 8 }}>
          Please credit / issue DD in the name of <strong>{advocate.name.toUpperCase()}</strong> for the bill payable
          {period ? ` for the month of ${period}` : ''}.
        </p>

        <table className="ii-bank">
          <tbody>
            <tr>
              <td className="ii-bank-label">Beneficiary Name</td>
              <td>{bank.accountHolder || '—'}</td>
            </tr>
            <tr>
              <td className="ii-bank-label">Beneficiary Bank Name</td>
              <td>
                {bank.bankName || '—'}
                {bank.branch ? ` (${bank.branch})` : ''}
              </td>
            </tr>
            <tr>
              <td className="ii-bank-label">Beneficiary Account No.</td>
              <td>{bank.accountNumber || '—'}</td>
            </tr>
            <tr>
              <td className="ii-bank-label">Beneficiary Bank IFSC code</td>
              <td>{bank.ifsc || '—'}</td>
            </tr>
            <tr>
              <td className="ii-bank-label">Service Tax No</td>
              <td>{serviceTaxNo}</td>
            </tr>
            <tr>
              <td className="ii-bank-label">PAN No</td>
              <td>{advocate.panNumber || 'NA'}</td>
            </tr>
          </tbody>
        </table>

        <div className="doc-sign">
          <div className="doc-sign-note">
            {view.notes && (
              <p style={{ marginBottom: 5 }}>
                <strong>Notes:</strong> {view.notes}
              </p>
            )}
            {view.paymentTerms && <p>{view.paymentTerms}</p>}
          </div>
          <div className="doc-sign-box">
            <div className="doc-sign-for">For {advocate.name.toUpperCase()}</div>
            <div className="doc-sign-space" />
            <div className="doc-sign-line">Authorised Signatory</div>
            <div className="doc-sign-sub">Seal &amp; Signature</div>
          </div>
        </div>

        {view.footer && <div className="doc-footer">{view.footer}</div>}
      </div>
    </div>
  )
}
