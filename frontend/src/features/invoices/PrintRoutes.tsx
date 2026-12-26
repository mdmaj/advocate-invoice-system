import { useEffect, useState } from 'react'
import type { Invoice, ReportFilters, ReportResult, ReportType } from '@advocatedesk/shared'
import { invoiceService } from '../../services/invoiceService'
import { reportService } from '../../services/reportService'
import { errorMessage } from '../../services/api'
import { invoiceViewFromInvoice } from './invoiceView'
import { InvoiceDocument } from './templates/InvoiceDocument'
import './reports/reportPrint.css'

function notifyPrintReady() {
  try {
    window.advocateDesk?.print.ready()
  } catch {
    // Running outside Electron (browser demo) — nothing to notify.
  }
}

function useBrowserAutoPrint(ready: boolean, suggestedTitle?: string) {
  useEffect(() => {
    if (!ready || typeof window === 'undefined' || window.advocateDesk) return
    const previousTitle = document.title
    if (suggestedTitle) document.title = suggestedTitle
    const timer = window.setTimeout(() => window.print(), 350)
    return () => {
      window.clearTimeout(timer)
      if (suggestedTitle) document.title = previousTitle
    }
  }, [ready, suggestedTitle])
}

export function PrintInvoiceRoute({ invoiceId }: { invoiceId: number }) {
  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    invoiceService
      .get(invoiceId)
      .then((data) => {
        if (!cancelled) setInvoice(data)
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [invoiceId])

  useEffect(() => {
    if (invoice || error) notifyPrintReady()
  }, [invoice, error])

  useBrowserAutoPrint(Boolean(invoice), invoice ? `Invoice ${invoice.invoiceNumber}` : undefined)

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: 'Arial, sans-serif', fontSize: 13, color: '#b91c1c' }}>
        Unable to prepare invoice for printing: {error}
      </div>
    )
  }
  if (!invoice) return null

  return (
    <div className="print-document-root">
      <InvoiceDocument view={invoiceViewFromInvoice(invoice)} />
    </div>
  )
}

export function PrintReportRoute({ type, filters }: { type: ReportType; filters: ReportFilters }) {
  const [report, setReport] = useState<ReportResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    reportService
      .get(type, filters)
      .then((data) => {
        if (!cancelled) setReport(data)
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [type, filters])

  useEffect(() => {
    if (report || error) notifyPrintReady()
  }, [report, error])

  useBrowserAutoPrint(Boolean(report), report ? report.title : undefined)

  if (error) {
    return (
      <div style={{ padding: 24, fontFamily: 'Arial, sans-serif', fontSize: 13, color: '#b91c1c' }}>
        Unable to prepare report for printing: {error}
      </div>
    )
  }
  if (!report) return null

  return <ReportPrintDocument report={report} />
}

function formatCell(value: string | number | undefined, format?: string): string {
  if (value === undefined || value === null || value === '') return '—'
  if (format === 'currency') {
    const amount = Number(value)
    return `₹${new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: amount % 1 !== 0 ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(amount)}`
  }
  if (format === 'number') return Number(value).toLocaleString('en-IN')
  if (format === 'date') {
    const text = String(value)
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text)
    return match ? `${match[3]}/${match[2]}/${match[1]}` : text
  }
  return String(value)
}

function formatGenerated(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function ReportPrintDocument({ report }: { report: ReportResult }) {
  const totalKeys = report.columns.filter(
    (column) => report.totals && report.totals[column.key] !== undefined,
  )

  return (
    <div className="report-print">
      <header className="report-print-header">
        <div>
          <p className="report-print-app">AdvocateDesk · Advocate Invoice Management</p>
          <h1>{report.title}</h1>
        </div>
        <div className="report-print-meta">
          <p>Generated: {formatGenerated(report.generatedAt)}</p>
          <p>Records: {report.rows.length}</p>
        </div>
      </header>

      {report.summary.length > 0 && (
        <section className="report-print-summary">
          {report.summary.map((item) => (
            <div key={item.label} className={`report-print-stat report-print-stat-${item.tone ?? 'default'}`}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ))}
        </section>
      )}

      {report.rows.length === 0 ? (
        <p className="report-print-empty">No records match the selected filters.</p>
      ) : (
        <table className="report-print-table">
          <thead>
            <tr>
              {report.columns.map((column) => (
                <th key={column.key} className={`align-${column.align ?? 'left'}`}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row, index) => (
              <tr key={index}>
                {report.columns.map((column) => {
                  const text = formatCell(row[column.key], column.format)
                  const nowrap = !/\s/.test(text) && text.length <= 24 ? ' nowrap' : ''
                  return (
                    <td key={column.key} className={`align-${column.align ?? 'left'}${nowrap}`}>
                      {text}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          {totalKeys.length > 0 && (
            <tfoot>
              <tr>
                {report.columns.map((column, index) => (
                  <td key={column.key} className={`align-${column.align ?? 'left'}`}>
                    {index === 0
                      ? 'Total'
                      : report.totals[column.key] !== undefined
                        ? formatCell(report.totals[column.key], column.format)
                        : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      )}

      {report.notes.length > 0 && (
        <section className="report-print-notes">
          <h2>Notes</h2>
          <ul>
            {report.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      )}

      <footer className="report-print-footer">
        Computer-generated report · AdvocateDesk · {formatGenerated(report.generatedAt)}
      </footer>
    </div>
  )
}
