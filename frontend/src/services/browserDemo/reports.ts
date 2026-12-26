import type {
  PaymentStatus,
  ReportColumn,
  ReportFilters,
  ReportResult,
  ReportType,
} from '@advocatedesk/shared'
import { clone, type BrowserDemoState, type StoredInvoice } from './state'
import { isIsoDate, optId, round2 } from './validation'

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

function inr(value: number): string {
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(value))}`
}

function monthLabel(month: string): string {
  const [year, m] = month.split('-').map(Number)
  const date = new Date(year, (m || 1) - 1, 1)
  return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
}

function sanitizeFilters(rawFilters: unknown): ReportFilters {
  const data =
    rawFilters && typeof rawFilters === 'object' && !Array.isArray(rawFilters)
      ? (rawFilters as Record<string, unknown>)
      : {}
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

interface InvoiceConditions {
  finalizedOnly?: boolean
  paymentMode?: 'paid' | 'pending'
}

function matchesInvoiceConditions(invoice: StoredInvoice, filters: ReportFilters, options?: InvoiceConditions): boolean {
  if (invoice.documentStatus === 'cancelled') return false
  if (options?.finalizedOnly && invoice.documentStatus !== 'finalized') return false
  if (filters.startDate && invoice.invoiceDate < filters.startDate) return false
  if (filters.endDate && invoice.invoiceDate > filters.endDate) return false
  if (filters.advocateId && invoice.advocateId !== filters.advocateId) return false
  if (filters.companyId && invoice.companyId !== filters.companyId) return false
  if (filters.paymentStatus && filters.paymentStatus !== 'all' && invoice.paymentStatus !== filters.paymentStatus) {
    return false
  }
  if (options?.paymentMode === 'paid' && invoice.paymentStatus !== 'paid') return false
  if (options?.paymentMode === 'pending' && !['unpaid', 'partially_paid'].includes(invoice.paymentStatus)) return false
  return true
}

function baseNotes(rowCount: number, sampleCount: number, extra?: string): string[] {
  const notes = [
    `Based on ${rowCount} record${rowCount === 1 ? '' : 's'} from this browser's local demo storage (localStorage on this device). Cancelled invoices are excluded from billing and revenue totals.`,
  ]
  if (sampleCount > 0) {
    notes.push(
      `Includes ${sampleCount} clearly marked sample invoice record${sampleCount === 1 ? '' : 's'}. These are not actual payment records.`,
    )
  }
  if (extra) notes.push(extra)
  return notes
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
  state: BrowserDemoState,
  type: ReportType,
  filters: ReportFilters,
  group: 'advocate' | 'company' | 'month' | 'year',
): ReportResult {
  const invoices = state.invoices.filter((invoice) => matchesInvoiceConditions(invoice, filters))
  const grouped = new Map<
    string,
    { key: string; invoice_count: number; billed: number; received: number; outstanding: number }
  >()
  for (const invoice of invoices) {
    const key =
      group === 'advocate'
        ? state.advocates.find((advocate) => advocate.id === invoice.advocateId)?.name ?? ''
        : group === 'company'
          ? state.companies.find((company) => company.id === invoice.companyId)?.name ?? ''
          : group === 'month'
            ? invoice.invoiceDate.slice(0, 7)
            : invoice.invoiceDate.slice(0, 4)
    const current = grouped.get(key) ?? {
      key,
      invoice_count: 0,
      billed: 0,
      received: 0,
      outstanding: 0,
    }
    current.invoice_count += 1
    current.billed += invoice.totalAmount
    current.received += invoice.amountReceived
    current.outstanding += invoice.totalAmount - invoice.amountReceived
    grouped.set(key, current)
  }

  const groupedRows = [...grouped.values()]
  if (group === 'month' || group === 'year') {
    groupedRows.sort((a, b) => a.key.localeCompare(b.key))
  } else {
    groupedRows.sort((a, b) => b.billed - a.billed)
  }

  const keyLabel = group === 'advocate' ? 'advocate' : group === 'company' ? 'company' : group === 'month' ? 'month' : 'year'
  const labelTitle = group === 'advocate' ? 'Advocate' : group === 'company' ? 'Company / Bank' : group === 'month' ? 'Month' : 'Year'
  const columns: ReportColumn[] = [
    { key: 'label', label: labelTitle, align: 'left' },
    { key: 'invoice_count', label: 'Invoices', align: 'right', format: 'number' },
    { key: 'billed', label: 'Billed Amount', align: 'right', format: 'currency' },
    { key: 'received', label: 'Amount Received', align: 'right', format: 'currency' },
    { key: 'outstanding', label: 'Outstanding', align: 'right', format: 'currency' },
  ]
  const rows: Record<string, string | number>[] = groupedRows.map((row) => {
    const label = group === 'month' ? monthLabel(row.key) : row.key
    return {
      label,
      [keyLabel]: label,
      invoice_count: row.invoice_count,
      billed: round2(row.billed),
      received: round2(row.received),
      outstanding: round2(row.outstanding),
    }
  })
  const totals = {
    invoice_count: groupedRows.reduce((sum, row) => sum + row.invoice_count, 0),
    billed: round2(groupedRows.reduce((sum, row) => sum + row.billed, 0)),
    received: round2(groupedRows.reduce((sum, row) => sum + row.received, 0)),
    outstanding: round2(groupedRows.reduce((sum, row) => sum + row.outstanding, 0)),
  }
  const summary: ReportResult['summary'] = [
    { label: 'Total Billed', value: inr(totals.billed) },
    { label: 'Amount Received', value: inr(totals.received), tone: 'positive' },
    { label: 'Outstanding', value: inr(totals.outstanding), tone: 'warning' },
    { label: 'Invoices', value: String(totals.invoice_count) },
  ]
  const sampleCount = invoices.filter((invoice) => invoice.isSample).length
  const notes = baseNotes(
    totals.invoice_count,
    sampleCount,
    group === 'month' || group === 'year' ? 'Grouped by invoice date.' : undefined,
  )
  return buildResult(type, filters, summary, columns, rows, totals, notes)
}

function invoiceListReport(
  state: BrowserDemoState,
  type: ReportType,
  filters: ReportFilters,
  mode: 'paid' | 'pending',
): ReportResult {
  const options: InvoiceConditions = { finalizedOnly: true, paymentMode: mode }
  const invoices = state.invoices
    .filter((invoice) => matchesInvoiceConditions(invoice, filters, options))
    .slice()
    .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate) || b.id - a.id)

  const rows: Record<string, string | number>[] = invoices.map((invoice) => ({
    invoice_number: invoice.invoiceNumber,
    invoice_date: invoice.invoiceDate,
    advocate: state.advocates.find((advocate) => advocate.id === invoice.advocateId)?.name ?? '',
    company: state.companies.find((company) => company.id === invoice.companyId)?.name ?? '',
    total_amount: round2(invoice.totalAmount),
    amount_received: round2(invoice.amountReceived),
    balance: round2(Math.max(0, invoice.totalAmount - invoice.amountReceived)),
    payment_status: invoice.paymentStatus.replace('_', ' '),
  }))

  const columns: ReportColumn[] =
    mode === 'paid'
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
  const summary: ReportResult['summary'] =
    mode === 'paid'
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
  const sampleCount = invoices.filter((invoice) => invoice.isSample).length
  const notes = baseNotes(
    rows.length,
    sampleCount,
    'Only finalized invoices are included in the paid/pending invoice report.',
  )
  return buildResult(type, filters, summary, columns, rows, totals, notes)
}

function expenseReport(state: BrowserDemoState, filters: ReportFilters): ReportResult {
  const expenses = state.expenses
    .filter((expense) => {
      if (expense.status !== 'active') return false
      if (filters.startDate && expense.expenseDate < filters.startDate) return false
      if (filters.endDate && expense.expenseDate > filters.endDate) return false
      if (filters.advocateId && expense.advocateId !== filters.advocateId) return false
      return true
    })
    .slice()
    .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id)

  const rows: Record<string, string | number>[] = expenses.map((expense) => ({
    expense_date: expense.expenseDate,
    title: expense.title,
    category: expense.category,
    advocate: expense.advocateId
      ? state.advocates.find((advocate) => advocate.id === expense.advocateId)?.name ?? '—'
      : '—',
    payment_method: expense.paymentMethod || '—',
    amount: round2(expense.amount),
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
  const notes = [
    `Based on ${rows.length} active expense record${rows.length === 1 ? '' : 's'} from this browser's local demo storage. Cancelled expenses are excluded. Company and payment-status filters do not apply to expenses.`,
  ]
  return buildResult('expenses', filters, summary, columns, rows, { amount: total, count: rows.length }, notes)
}

export function buildReport(state: BrowserDemoState, type: ReportType, rawFilters?: ReportFilters): ReportResult {
  if (!(type in REPORT_TITLES)) throw new Error('Unknown report type.')
  const filters = sanitizeFilters(rawFilters)
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    throw new Error('Start date cannot be after end date.')
  }
  switch (type) {
    case 'advocate-billing':
      return groupedInvoiceReport(state, type, filters, 'advocate')
    case 'company-billing':
      return groupedInvoiceReport(state, type, filters, 'company')
    case 'monthly':
      return groupedInvoiceReport(state, type, filters, 'month')
    case 'yearly':
      return groupedInvoiceReport(state, type, filters, 'year')
    case 'paid-invoices':
      return invoiceListReport(state, type, filters, 'paid')
    case 'pending-invoices':
      return invoiceListReport(state, type, filters, 'pending')
    case 'expenses':
      return expenseReport(state, filters)
    case 'total-revenue':
      return groupedInvoiceReport(state, type, filters, 'month')
    default:
      throw new Error('Unknown report type.')
  }
}

export function sanitizedReportFilters(rawFilters?: ReportFilters): ReportFilters {
  return clone(sanitizeFilters(rawFilters))
}
