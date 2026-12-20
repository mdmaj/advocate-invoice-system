import type { InvoiceItem } from '../../../types'
import { getExtraNumber } from '../../../shared/invoiceTemplates'
import { formatCurrency, formatCurrencyPdf, formatDateIN, numberToWordsINR } from '../../../utils/format'
import type { InvoiceView } from '../invoiceView'
import { SampleNotice } from './ClassicTaxInvoice'

function isBlankAmount(value: number): boolean {
  return !Number.isFinite(value) || value <= 0
}

function AnnexureRow({ item, index }: { item: InvoiceItem; index: number }) {
  const cases = Number(item.quantity) || 0
  const grid = item.extraFields?.payoutGrid !== undefined ? getExtraNumber(item, 'payoutGrid') : Number(item.rate) || 0
  const noticesCost = Math.round(cases * grid * 100) / 100
  const camp = getExtraNumber(item, 'campCharges')
  const misc = getExtraNumber(item, 'miscExpenses')
  const court = getExtraNumber(item, 'courtFee')
  return (
    <tr>
      <td className="center">{index + 1}</td>
      <td>{item.description}</td>
      <td className="num">{cases}</td>
      <td className="num">{formatCurrency(grid, { decimals: !Number.isInteger(grid) })}</td>
      <td className="num">{formatCurrency(noticesCost, { decimals: !Number.isInteger(noticesCost) })}</td>
      <td className="num">{isBlankAmount(camp) ? 'NA' : formatCurrency(camp, { decimals: !Number.isInteger(camp) })}</td>
      <td className="num">{isBlankAmount(misc) ? 'NA' : formatCurrency(misc, { decimals: !Number.isInteger(misc) })}</td>
      <td className="num">{isBlankAmount(court) ? 'NA' : formatCurrency(court, { decimals: !Number.isInteger(court) })}</td>
      <td className="num">{formatCurrency(item.amount, { decimals: !Number.isInteger(item.amount) })}</td>
    </tr>
  )
}

/**
 * Home Credit India – letter-style legal bill with Annexure A payout grid,
 * modelled on the supplied HOME CREDIT.docx document.
 */
export function HomeCreditTemplate({ view }: { view: InvoiceView }) {
  const advocate = view.advocate
  const company = view.company
  const bank = view.bank
  const meta = view.metadata
  const period = view.billingPeriod || ''
  const subject = (typeof meta.subject === 'string' && meta.subject.trim()) || `Legal bill claiming for the period ${period || '—'}`
  const defaultBody = `The legal bill claiming for the professional services rendered during the period ${period || '—'} as per the details furnished in Annexure A attached herewith.`
  const body = (typeof meta.body === 'string' && meta.body.trim()) || defaultBody
  const taxMode = meta.taxMode ?? view.template.defaultTaxMode ?? 'none'
  const taxRate = Number(meta.taxRate ?? 0)
  const rcmStatus = meta.rcmStatus?.trim() || 'NA'
  const serviceTaxNo = meta.serviceTaxNo?.trim() || 'NA'
  const gstNumber = meta.gstNumber?.trim() || company.gstin || 'NA'
  const sacCode = meta.sacCode?.trim()

  const items = view.items
  const paddingRows = Math.max(0, 5 - items.length)
  const totals = items.reduce(
    (acc, item) => {
      const cases = Number(item.quantity) || 0
      const grid = item.extraFields?.payoutGrid !== undefined ? getExtraNumber(item, 'payoutGrid') : Number(item.rate) || 0
      acc.cases += cases
      acc.notices += cases * grid
      acc.camp += getExtraNumber(item, 'campCharges')
      acc.misc += getExtraNumber(item, 'miscExpenses')
      acc.court += getExtraNumber(item, 'courtFee')
      acc.total += Number(item.amount) || 0
      return acc
    },
    { cases: 0, notices: 0, camp: 0, misc: 0, court: 0, total: 0 },
  )

  return (
    <div className="invoice-paper">
      <div className="doc-sheet">
        <SampleNotice view={view} />

        <div className="hc-letterhead">
          <div>
            <div className="hc-adv-name">ADV. {advocate.name.toUpperCase()}</div>
            {advocate.qualification && <div style={{ fontWeight: 700, fontSize: 10.5 }}>{advocate.qualification} / ADVOCATE</div>}
            {advocate.phone && <div style={{ fontSize: 10 }}>Mobile Number:- {advocate.phone}</div>}
            {advocate.email && <div style={{ fontSize: 10 }}>E Mail:- {advocate.email}</div>}
            {advocate.address && <div style={{ fontSize: 10 }}>Office Address:- {advocate.address}</div>}
          </div>
          <div className="hc-date">Date: - {formatDateIN(view.invoiceDate)}</div>
        </div>

        <div className="hc-to">
          <div>To,</div>
          <div>The Manager,</div>
          <div style={{ fontWeight: 700 }}>{company.name}</div>
          {company.address && <div style={{ maxWidth: '88%' }}>{company.address}</div>}
          {gstNumber !== 'NA' && <div>GSTIN: {gstNumber}</div>}
        </div>

        <div className="hc-meta">
          <div>
            <strong>Bill Invoice number:</strong> {view.invoiceNumber}
          </div>
          <div>
            <strong>RCM Status:</strong> {rcmStatus}
          </div>
          <div>
            <strong>Service Tax No.:</strong> {serviceTaxNo}
          </div>
          <div>
            <strong>Pan Card No.:</strong> {advocate.panNumber || 'NA'}
          </div>
          <div>
            <strong>Bank Account No.:</strong> {bank.accountNumber || 'NA'}
          </div>
          <div>
            <strong>Bank IFSC Code:</strong> {bank.ifsc || 'NA'}
          </div>
          {sacCode && (
            <div>
              <strong>SAC Code:</strong> {sacCode}
            </div>
          )}
          {view.referenceNumber && (
            <div>
              <strong>Reference:</strong> {view.referenceNumber}
            </div>
          )}
        </div>

        <div className="hc-subject">Sub: {subject}</div>

        <div className="hc-body">
          <p>Dear Sir / Madam,</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{body}</p>
        </div>

        <table className="hc-amount-box">
          <tbody>
            <tr>
              <td>Amount</td>
              <td>{formatCurrency(view.subtotal, { decimals: true })}</td>
            </tr>
            <tr>
              <td>
                {taxMode === 'none'
                  ? 'Service Tax'
                  : taxMode === 'igst'
                    ? `IGST @ ${Number(taxRate.toFixed(2))}%`
                    : `GST (CGST + SGST @ ${Number(taxRate.toFixed(2))}%)`}
              </td>
              <td>{view.taxAmount > 0 ? formatCurrency(view.taxAmount, { decimals: true }) : 'N.A'}</td>
            </tr>
            <tr className="hc-total">
              <td>Total Bill Amount</td>
              <td>{formatCurrency(view.totalAmount, { decimals: true })}</td>
            </tr>
          </tbody>
        </table>

        <div style={{ fontSize: 10.5 }}>
          <strong>Amount in words:</strong> {numberToWordsINR(view.totalAmount)}
        </div>

        <div className="hc-sign">
          <div>Yours truly,</div>
          <div style={{ fontWeight: 700, marginTop: 18 }}>For {advocate.name}</div>
          <div>Advocate</div>
        </div>

        {view.footer && <div className="doc-footer">{view.footer}</div>}
      </div>

      <div className="doc-sheet doc-page-break">
        <h2 className="hc-annex-title">Annexure – A</h2>
        {view.isSample && (
          <div className="doc-sample">SAMPLE RECORD — Annexure seeded from the supplied reference document. Not an actual payment record.</div>
        )}
        <div className="hc-annex-meta">
          <span>
            <strong>Invoice No.:</strong> {view.invoiceNumber} &nbsp;|&nbsp; <strong>Date:</strong> {formatDateIN(view.invoiceDate)}
          </span>
          <span>
            <strong>Billing period:</strong> {period || '—'}
          </span>
        </div>
        <div className="hc-annex-meta" style={{ marginTop: -3 }}>
          <span>
            <strong>Advocate:</strong> Adv. {advocate.name}
          </span>
          <span>
            <strong>Client:</strong> {company.name}
          </span>
        </div>

        <table className="hc-annex-table">
          <colgroup>
            <col style={{ width: '4.5%' }} />
            <col style={{ width: '21%' }} />
            <col style={{ width: '7%' }} />
            <col style={{ width: '10.5%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '11.5%' }} />
            <col style={{ width: '8.5%' }} />
            <col style={{ width: '15%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>S. NO</th>
              <th>Particulars</th>
              <th>No of cases</th>
              <th>Payout Grid @ per Notice</th>
              <th>Total Cost of Notices</th>
              <th>LA Camp Charges</th>
              <th>Misc. Expenses (With proof)</th>
              <th>Court Fee</th>
              <th>Total Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <AnnexureRow key={item.id ?? index} item={item} index={index} />
            ))}
            {Array.from({ length: paddingRows }).map((_, index) => (
              <tr key={`blank-${index}`}>
                <td className="center">{items.length + index + 1}</td>
                <td>&nbsp;</td>
                <td />
                <td />
                <td />
                <td />
                <td />
                <td />
                <td />
              </tr>
            ))}
            <tr className="hc-annex-total">
              <td colSpan={2} style={{ textAlign: 'right' }}>
                Grand Total
              </td>
              <td className="num">{totals.cases}</td>
              <td />
              <td className="num">{formatCurrency(totals.notices, { decimals: true })}</td>
              <td className="num">{formatCurrency(totals.camp, { decimals: true })}</td>
              <td className="num">{formatCurrency(totals.misc, { decimals: true })}</td>
              <td className="num">{formatCurrency(totals.court, { decimals: true })}</td>
              <td className="num">{formatCurrency(totals.total, { decimals: true })}</td>
            </tr>
          </tbody>
        </table>

        <div className="hc-annex-note">
          <strong>Total bill amount (in figures):</strong> {formatCurrencyPdf(view.totalAmount)}
          {view.taxAmount > 0 ? ` (including taxes of ${formatCurrency(view.taxAmount, { decimals: true })})` : ''}
        </div>
        {view.notes && (
          <div className="hc-annex-note">
            <strong>Notes:</strong> {view.notes}
          </div>
        )}

        <div className="doc-sign">
          <div className="doc-sign-note">{view.paymentTerms && <p>{view.paymentTerms}</p>}</div>
          <div className="doc-sign-box">
            <div className="doc-sign-for">For {advocate.name}</div>
            <div className="doc-sign-space" />
            <div className="doc-sign-line">Advocate</div>
            <div className="doc-sign-sub">Signature &amp; Seal</div>
          </div>
        </div>

        {view.footer && <div className="doc-footer">{view.footer}</div>}
      </div>
    </div>
  )
}
