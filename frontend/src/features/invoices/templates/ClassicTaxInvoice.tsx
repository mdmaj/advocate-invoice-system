import type { ReactNode } from 'react'
import type { InvoiceItem } from '@advocatedesk/shared'
import type { InvoiceView } from '../invoiceView'
import { formatCurrency, formatCurrencyPdf, formatDateIN } from '../../../utils/format'

export function SampleNotice({ view }: { view: InvoiceView }) {
  if (!view.isSample) return null
  return (
    <div className="doc-sample">
      SAMPLE RECORD — Seeded from a supplied reference document for demonstration only. Not an actual invoice or
      payment record.
    </div>
  )
}

function formatQty(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value)
}

function taxPercent(value: number): string {
  return `${Number(value.toFixed(2))}%`
}

export interface ClassicTaxInvoiceProps {
  view: InvoiceView
  renderDescription: (item: InvoiceItem, index: number) => ReactNode
  descriptionHeading?: string
  quantityHeading?: string
  feeHeading?: string
  amountHeading?: string
  taxRowsAsNa?: boolean
}

export function ClassicTaxInvoice({
  view,
  renderDescription,
  descriptionHeading = 'Description',
  quantityHeading = 'Quantity',
  feeHeading = 'Fees',
  amountHeading = 'Total',
  taxRowsAsNa = true,
}: ClassicTaxInvoiceProps) {
  const advocate = view.advocate
  const company = view.company
  const bank = view.bank
  const taxMode = view.metadata.taxMode ?? view.template.defaultTaxMode ?? 'none'
  const taxRate = Number(view.metadata.taxRate ?? 0)
  const showNa = taxRowsAsNa && taxMode === 'none'
  const taxHalf = Number((taxRate / 2).toFixed(2))

  return (
    <div className="invoice-paper">
      <div className="doc-sheet">
        <SampleNotice view={view} />

        <div className="classic-letterhead">
          <div className="classic-adv-name">ADV. {advocate.name.toUpperCase()}</div>
          {advocate.qualification && <div className="classic-adv-qual">{advocate.qualification} / ADVOCATE</div>}
          <div className="classic-contact">
            {advocate.phone && <>Mobile Number:- {advocate.phone}</>}
            {advocate.phone && advocate.email && <> &nbsp;|&nbsp; </>}
            {advocate.email && <>E Mail:- {advocate.email}</>}
          </div>
          {advocate.address && <div className="classic-contact">Office Address:- {advocate.address}</div>}
        </div>

        <h1 className="doc-title">{view.template.title || 'TAX INVOICE'}</h1>

        <table className="classic-parties">
          <colgroup>
            <col style={{ width: '56%' }} />
            <col style={{ width: '44%' }} />
          </colgroup>
          <tbody>
            <tr>
              <td>
                <div>
                  <span className="party-label">FROM BILL / NAME.:-</span> Adv. {advocate.name}
                </div>
                <div>
                  <span className="party-label">OFFICE ADD:-</span> {advocate.address || '—'}
                </div>
                {advocate.panNumber && (
                  <div>
                    <span className="party-label">PAN NUMBER:-</span> {advocate.panNumber}
                  </div>
                )}
              </td>
              <td>
                <div className="party-label">BILL TO,</div>
                <div style={{ fontWeight: 700 }}>{company.name}</div>
                {company.address && <div>{company.address}</div>}
                {company.contactDetails && <div>{company.contactDetails}</div>}
                {company.gstin && (
                  <div>
                    <span className="party-label">Reg. No. / GSTIN:-</span> {company.gstin}
                  </div>
                )}
              </td>
            </tr>
            <tr>
              <td>
                <div>
                  <span className="party-label">INVOICE NO.:-</span> {view.invoiceNumber}
                </div>
                <div>
                  <span className="party-label">INVOICE DATE:-</span> {formatDateIN(view.invoiceDate)}
                </div>
                {view.referenceNumber && (
                  <div>
                    <span className="party-label">REFERENCE:-</span> {view.referenceNumber}
                  </div>
                )}
                {view.billingPeriod && (
                  <div>
                    <span className="party-label">BILLING PERIOD:-</span> {view.billingPeriod}
                  </div>
                )}
              </td>
              <td>
                {advocate.panNumber && (
                  <div>
                    <span className="party-label">PAN NUMBER:-</span> {advocate.panNumber}
                  </div>
                )}
                {advocate.phone && (
                  <div>
                    <span className="party-label">MOB. NO:-</span> {advocate.phone}
                  </div>
                )}
                {advocate.email && (
                  <div>
                    <span className="party-label">Mail ID:-</span> {advocate.email}
                  </div>
                )}
              </td>
            </tr>
          </tbody>
        </table>

        <table className="classic-items">
          <colgroup>
            <col style={{ width: '56%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '18%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>{descriptionHeading}</th>
              <th className="num">{quantityHeading}</th>
              <th className="num">{feeHeading}</th>
              <th className="num">{amountHeading}</th>
            </tr>
          </thead>
          <tbody>
            {view.items.map((item, index) => (
              <tr key={item.id ?? index}>
                <td>{renderDescription(item, index)}</td>
                <td className="num">{formatQty(item.quantity)}</td>
                <td className="num">{formatCurrency(item.rate, { decimals: !Number.isInteger(item.rate) })}</td>
                <td className="num">{formatCurrency(item.amount, { decimals: !Number.isInteger(item.amount) })}</td>
              </tr>
            ))}
            {view.items.length === 0 && (
              <tr>
                <td colSpan={4} className="center">
                  No invoice entries.
                </td>
              </tr>
            )}

            {showNa ? (
              <>
                <tr className="tax-row">
                  <td colSpan={2} style={{ fontWeight: 700 }}>
                    SGST (If Any)
                  </td>
                  <td colSpan={2} style={{ paddingLeft: 14 }}>
                    NA
                  </td>
                </tr>
                <tr className="tax-row">
                  <td colSpan={2} style={{ fontWeight: 700 }}>
                    CGST (If Any)
                  </td>
                  <td colSpan={2} style={{ paddingLeft: 14 }}>
                    NA
                  </td>
                </tr>
                <tr className="grand-total">
                  <td colSpan={2}>TOTAL</td>
                  <td colSpan={2} className="num">
                    {formatCurrencyPdf(view.totalAmount)}
                  </td>
                </tr>
              </>
            ) : (
              <>
                <tr className="tax-row">
                  <td colSpan={2} style={{ fontWeight: 700 }}>
                    Sub Total
                  </td>
                  <td colSpan={2} className="num">
                    {formatCurrency(view.subtotal, { decimals: true })}
                  </td>
                </tr>
                {taxMode === 'cgst_sgst' && (
                  <>
                    <tr className="tax-row">
                      <td colSpan={2} style={{ fontWeight: 700 }}>
                        CGST @ {taxPercent(taxHalf)}
                      </td>
                      <td colSpan={2} className="num">
                        {formatCurrency(view.taxAmount / 2, { decimals: true })}
                      </td>
                    </tr>
                    <tr className="tax-row">
                      <td colSpan={2} style={{ fontWeight: 700 }}>
                        SGST @ {taxPercent(taxHalf)}
                      </td>
                      <td colSpan={2} className="num">
                        {formatCurrency(view.taxAmount / 2, { decimals: true })}
                      </td>
                    </tr>
                  </>
                )}
                {taxMode === 'igst' && (
                  <tr className="tax-row">
                    <td colSpan={2} style={{ fontWeight: 700 }}>
                      IGST @ {taxPercent(taxRate)}
                    </td>
                    <td colSpan={2} className="num">
                      {formatCurrency(view.taxAmount, { decimals: true })}
                    </td>
                  </tr>
                )}
                <tr className="grand-total">
                  <td colSpan={2}>TOTAL</td>
                  <td colSpan={2} className="num">
                    {formatCurrencyPdf(view.totalAmount)}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>

        <table className="classic-bank">
          <tbody>
            <tr>
              <td colSpan={2} className="bank-heading">
                Remit payment to / Bank Details
              </td>
            </tr>
            <tr>
              <td className="bank-label">Beneficiary Name</td>
              <td>{bank.accountHolder || '—'}</td>
            </tr>
            <tr>
              <td className="bank-label">Account Number</td>
              <td>{bank.accountNumber ? `A/c ${bank.accountNumber}` : '—'}</td>
            </tr>
            <tr>
              <td className="bank-label">Bank Name</td>
              <td>
                {bank.bankName || '—'}
                {bank.branch ? ` (${bank.branch})` : ''}
              </td>
            </tr>
            <tr>
              <td className="bank-label">IFSC Code</td>
              <td>{bank.ifsc || '—'}</td>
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
            <div className="doc-sign-for">For {advocate.name}</div>
            <div className="doc-sign-space" />
            <div className="doc-sign-line">Advocate</div>
            <div className="doc-sign-sub">Advocate Sign with Seal</div>
          </div>
        </div>

        {view.footer && <div className="doc-footer">{view.footer}</div>}
      </div>
    </div>
  )
}
