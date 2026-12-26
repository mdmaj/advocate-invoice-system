import { queryAll, queryOne, type DbParam } from '../connection.js'
import { isIsoDate, optId } from '../../validation/validate.js'
import { round2 } from '../../validation/validate.js'
import type {
  PaymentStatus,
  ReportColumn,
  ReportFilters,
  ReportResult,
  ReportType,
} from '@advocatedesk/shared'

export const REPORT_TITLES: Record<ReportType, string> = {
  'advocate-billing': 'Advocate-wise Billing Report',
  'company-billing': 'Company-wise Billing Report',
  monthly: 'Monthly Invoice Report',
  yearly: 'Yearly Invoice Report',
  'paid-invoices': 'Paid Invoices Report',
  'pending-invoices': 'Pending Invoices Report',
  expenses: 'Expense Report',
  'total-revenue': 'Total Revenue Report',
}

export function isReportType(value: unknown): value is ReportType {
  return typeof value === 'string' && value in REPORT_TITLES
}

function inr(value: number): string {
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(value))}`
}

function monthLabel(month: string): string {
  const [year, m] = month.split('-').map(Number)
  const date = new Date(year, (m || 1) - 1, 1)
  return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
}

function sanitizeFilters(filters: unknown): ReportFilters {
  const data = filters && typeof filters === 'object' ? (filters as Record<string, unknown>) : {}
  const paymentStatus = ['unpaid', 'partially_paid', 'paid'].includes(String(data.paymentStatus))
    ? (data.paymentStatus as PaymentStatus)
    : 'all'
  return {
    startDate: isIsoDate(data.startDate) ? data.startDate : undefined,
    endDate: isIsoDate(data.endDate) ? data.endDate : undefined,
    advocateId: optId(data.advocateId, 'Advocate'),
    companyId: optId(data.companyId, 'Company'),
    paymentStatus,
  }
}

function invoiceConditions(filters: ReportFilters, options?: { finalizedOnly?: boolean; paymentMode?: 'paid' | 'pending' }): { sql: string; params: DbParam[] } {
  const clauses = ["i.document_status != 'cancelled'"]
  const params: DbParam[] = []
  if (options?.finalizedOnly) clauses.push("i.document_status = 'finalized'")
  if (filters.startDate) {
    clauses.push('i.invoice_date >= ?')
    params.push(filters.startDate)
  }
  if (filters.endDate) {
    clauses.push('i.invoice_date <= ?')
    params.push(filters.endDate)
  }
  if (filters.advocateId) {
    clauses.push('i.advocate_id = ?')
    params.push(filters.advocateId)
  }
  if (filters.companyId) {
    clauses.push('i.company_id = ?')
    params.push(filters.companyId)
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    clauses.push('i.payment_status = ?')
    params.push(filters.paymentStatus)
  }
  if (options?.paymentMode === 'paid') clauses.push("i.payment_status = 'paid'")
  if (options?.paymentMode === 'pending') clauses.push("i.payment_status IN ('unpaid', 'partially_paid')")
  return { sql: clauses.join(' AND '), params }
}

function baseNotes(rowCount: number, sampleCount: number, extra?: string): string[] {
  const notes = [`Based on ${rowCount} record${rowCount === 1 ? '' : 's'} from the local database. Cancelled invoices are excluded from billing and revenue totals.`]
  if (sampleCount > 0) notes.push(`Includes ${sampleCount} clearly marked sample invoice record${sampleCount === 1 ? '' : 's'} seeded from the supplied reference documents. These are not actual payment records.`)
  if (extra) notes.push(extra)
  return notes
}

function sampleInvoiceCount(whereSql: string, params: DbParam[]): number {
  const row = queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM invoices i WHERE ${whereSql} AND i.is_sample = 1`, params)
  return Number(row?.count ?? 0)
}

function buildResult(
  type: ReportType,
  filters: ReportFilters,
  summary: ReportResult['summary'],
  columns: ReportColumn[],
  rows: Record<string, string | number>[],
  totals: Record<string, number>,
  notes: string[],
): ReportResult {
  return {
    type,
    title: REPORT_TITLES[type],
    generatedAt: new Date().toISOString(),
    filters,
    summary,
    columns,
    rows,
    totals,
    notes,
  }
}

function groupedInvoiceReport(
  type: ReportType,
  filters: ReportFilters,
  group: 'advocate' | 'company' | 'month' | 'year',
): ReportResult {
  const cond = invoiceConditions(filters)
  const groupExpr = group === 'advocate' ? 'a.name' : group === 'company' ? 'c.name' : group === 'month' ? 'substr(i.invoice_date, 1, 7)' : 'substr(i.invoice_date, 1, 4)'
  const groupJoin = group === 'advocate' ? 'INNER JOIN advocates a ON a.id = i.advocate_id' : group === 'company' ? 'INNER JOIN companies c ON c.id = i.company_id' : ''
  const rawRows = queryAll<{ group_key: string; invoice_count: number; billed: number; received: number; outstanding: number }>(
    `SELECT ${groupExpr} AS group_key, COUNT(i.id) AS invoice_count, COALESCE(SUM(i.total_amount), 0) AS billed,
      COALESCE(SUM(i.amount_received), 0) AS received, COALESCE(SUM(i.total_amount - i.amount_received), 0) AS outstanding
     FROM invoices i ${groupJoin} WHERE ${cond.sql} GROUP BY ${groupExpr} ORDER BY ${group === 'month' || group === 'year' ? 'group_key ASC' : 'billed DESC'}`,
    cond.params,
  )

  const keyLabel = group === 'advocate' ? 'advocate' : group === 'company' ? 'company' : group === 'month' ? 'month' : 'year'
  const labelTitle = group === 'advocate' ? 'Advocate' : group === 'company' ? 'Company / Bank' : group === 'month' ? 'Month' : 'Year'
  const columns: ReportColumn[] = [
    { key: 'label', label: labelTitle, align: 'left' },
    { key: 'invoice_count', label: 'Invoices', align: 'right', format: 'number' },
    { key: 'billed', label: 'Billed Amount', align: 'right', format: 'currency' },
    { key: 'received', label: 'Amount Received', align: 'right', format: 'currency' },
    { key: 'outstanding', label: 'Outstanding', align: 'right', format: 'currency' },
  ]
  const rows = rawRows.map((row) => {
    const label = group === 'month' ? monthLabel(String(row.group_key)) : String(row.group_key)
    return {
      label,
      [keyLabel]: label,
      invoice_count: Number(row.invoice_count),
      billed: round2(Number(row.billed)),
      received: round2(Number(row.received)),
      outstanding: round2(Number(row.outstanding)),
    }
  })
  const totals = {
    invoice_count: rawRows.reduce((sum, row) => sum + Number(row.invoice_count), 0),
    billed: round2(rawRows.reduce((sum, row) => sum + Number(row.billed), 0)),
    received: round2(rawRows.reduce((sum, row) => sum + Number(row.received), 0)),
    outstanding: round2(rawRows.reduce((sum, row) => sum + Number(row.outstanding), 0)),
  }
  const summary: ReportResult['summary'] = [
    { label: 'Total Billed', value: inr(totals.billed) },
    { label: 'Amount Received', value: inr(totals.received), tone: 'positive' },
    { label: 'Outstanding', value: inr(totals.outstanding), tone: 'warning' },
    { label: 'Invoices', value: String(totals.invoice_count) },
  ]
  const sampleCount = sampleInvoiceCount(cond.sql, cond.params)
  const notes = baseNotes(totals.invoice_count, sampleCount, group === 'month' || group === 'year' ? 'Grouped by invoice date.' : undefined)
  return buildResult(type, filters, summary, columns, rows, totals, notes)
}

function invoiceListReport(type: ReportType, filters: ReportFilters, mode: 'paid' | 'pending'): ReportResult {
  const cond = invoiceConditions(filters, { finalizedOnly: true, paymentMode: mode })
  const rawRows = queryAll<{
    invoice_number: string
    invoice_date: string
    advocate_name: string
    company_name: string
    total_amount: number
    amount_received: number
    balance: number
    payment_status: string
  }>(
    `SELECT i.invoice_number, i.invoice_date, a.name AS advocate_name, c.name AS company_name, i.total_amount, i.amount_received,
      (i.total_amount - i.amount_received) AS balance, i.payment_status
     FROM invoices i INNER JOIN advocates a ON a.id = i.advocate_id INNER JOIN companies c ON c.id = i.company_id
     WHERE ${cond.sql} ORDER BY i.invoice_date DESC, i.id DESC`,
    cond.params,
  )
  const rows = rawRows.map((row) => ({
    invoice_number: row.invoice_number,
    invoice_date: row.invoice_date,
    advocate: row.advocate_name,
    company: row.company_name,
    total_amount: round2(Number(row.total_amount)),
    amount_received: round2(Number(row.amount_received)),
    balance: round2(Math.max(0, Number(row.balance))),
    payment_status: String(row.payment_status).replace('_', ' '),
  }))
  const columns: ReportColumn[] = mode === 'paid'
    ? [
        { key: 'invoice_number', label: 'Invoice No.', align: 'left' },
        { key: 'invoice_date', label: 'Invoice Date', align: 'left', format: 'date' },
        { key: 'advocate', label: 'Advocate', align: 'left' },
        { key: 'company', label: 'Company / Bank', align: 'left' },
        { key: 'total_amount', label: 'Invoice Total', align: 'right', format: 'currency' },
        { key: 'amount_received', label: 'Amount Received', align: 'right', format: 'currency' },
        { key: 'payment_status', label: 'Payment Status', align: 'left' },
      ]
    : [
        { key: 'invoice_number', label: 'Invoice No.', align: 'left' },
        { key: 'invoice_date', label: 'Invoice Date', align: 'left', format: 'date' },
        { key: 'advocate', label: 'Advocate', align: 'left' },
        { key: 'company', label: 'Company / Bank', align: 'left' },
        { key: 'total_amount', label: 'Invoice Total', align: 'right', format: 'currency' },
        { key: 'amount_received', label: 'Received', align: 'right', format: 'currency' },
        { key: 'balance', label: 'Balance Due', align: 'right', format: 'currency' },
        { key: 'payment_status', label: 'Payment Status', align: 'left' },
      ]
  const totals = {
    total_amount: round2(rows.reduce((sum, row) => sum + Number(row.total_amount), 0)),
    amount_received: round2(rows.reduce((sum, row) => sum + Number(row.amount_received), 0)),
    balance: round2(rows.reduce((sum, row) => sum + Number(row.balance), 0)),
    count: rows.length,
  }
  const summary: ReportResult['summary'] = mode === 'paid'
    ? [
        { label: 'Paid Invoices', value: String(rows.length), tone: 'positive' },
        { label: 'Total Billed', value: inr(totals.total_amount) },
        { label: 'Amount Received', value: inr(totals.amount_received), tone: 'positive' },
      ]
    : [
        { label: 'Pending Invoices', value: String(rows.length), tone: 'warning' },
        { label: 'Pending Balance', value: inr(totals.balance), tone: 'warning' },
        { label: 'Partially Received', value: inr(totals.amount_received) },
      ]
  const notes = baseNotes(rows.length, sampleInvoiceCount(cond.sql, cond.params), 'Only finalized invoices are included in the paid/pending invoice report.')
  return buildResult(type, filters, summary, columns, rows, totals, notes)
}

function expenseReport(filters: ReportFilters): ReportResult {
  const clauses = ["e.status = 'active'"]
  const params: DbParam[] = []
  if (filters.startDate) {
    clauses.push('e.expense_date >= ?')
    params.push(filters.startDate)
  }
  if (filters.endDate) {
    clauses.push('e.expense_date <= ?')
    params.push(filters.endDate)
  }
  if (filters.advocateId) {
    clauses.push('e.advocate_id = ?')
    params.push(filters.advocateId)
  }
  const rawRows = queryAll<{
    expense_date: string
    title: string
    category: string
    advocate_name: string | null
    payment_method: string
    amount: number
  }>(
    `SELECT e.expense_date, e.title, e.category, a.name AS advocate_name, e.payment_method, e.amount
     FROM expenses e LEFT JOIN advocates a ON a.id = e.advocate_id
     WHERE ${clauses.join(' AND ')} ORDER BY e.expense_date DESC, e.id DESC`,
    params,
  )
  const rows = rawRows.map((row) => ({
    expense_date: row.expense_date,
    title: row.title,
    category: row.category,
    advocate: row.advocate_name ?? '—',
    payment_method: row.payment_method || '—',
    amount: round2(Number(row.amount)),
  }))
  const total = round2(rows.reduce((sum, row) => sum + Number(row.amount), 0))
  const columns: ReportColumn[] = [
    { key: 'expense_date', label: 'Date', align: 'left', format: 'date' },
    { key: 'title', label: 'Expense Title', align: 'left' },
    { key: 'category', label: 'Category', align: 'left' },
    { key: 'advocate', label: 'Advocate', align: 'left' },
    { key: 'payment_method', label: 'Payment Method', align: 'left' },
    { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
  ]
  const summary: ReportResult['summary'] = [
    { label: 'Total Expenses', value: inr(total), tone: 'danger' },
    { label: 'Expense Entries', value: String(rows.length) },
    { label: 'Average Expense', value: inr(rows.length ? total / rows.length : 0) },
  ]
  const notes = [`Based on ${rows.length} active expense record${rows.length === 1 ? '' : 's'}. Cancelled expenses are excluded. Company and payment-status filters do not apply to expenses.`]
  return buildResult('expenses', filters, summary, columns, rows, { amount: total, count: rows.length }, notes)
}

export function getReport(type: ReportType, rawFilters: unknown): ReportResult {
  if (!isReportType(type)) throw new Error('Unknown report type.')
  const filters = sanitizeFilters(rawFilters)
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    throw new Error('Start date cannot be after end date.')
  }
  switch (type) {
    case 'advocate-billing':
      return groupedInvoiceReport(type, filters, 'advocate')
    case 'company-billing':
      return groupedInvoiceReport(type, filters, 'company')
    case 'monthly':
      return groupedInvoiceReport(type, filters, 'month')
    case 'yearly':
      return groupedInvoiceReport(type, filters, 'year')
    case 'paid-invoices':
      return invoiceListReport(type, filters, 'paid')
    case 'pending-invoices':
      return invoiceListReport(type, filters, 'pending')
    case 'expenses':
      return expenseReport(filters)
    case 'total-revenue':
      return groupedInvoiceReport(type, filters, 'month')
    default:
      throw new Error('Unknown report type.')
  }
}
