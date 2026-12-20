import { queryAll, queryOne } from '../connection'
import { listInvoices } from './invoiceRepository'
import type {
  AdvocateSummary,
  DashboardData,
  DashboardStats,
  MonthlyBilling,
} from '../../../src/types'
import { initialsFromName } from '../../../src/shared/invoiceTemplates'

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
}

export function getDashboardData(): DashboardData {
  const advocateCounts = queryOne<{ total: number; active: number }>(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active FROM advocates",
  )
  const companyCounts = queryOne<{ total: number; active: number }>(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active FROM companies",
  )
  const invoiceStats = queryOne<{
    total: number
    billed: number
    received: number
    pending: number
    drafts: number
    finalized: number
    paid: number
    partial: number
    unpaid: number
  }>(
    `SELECT
      COUNT(*) AS total,
      COALESCE(SUM(total_amount), 0) AS billed,
      COALESCE(SUM(amount_received), 0) AS received,
      COALESCE(SUM(total_amount - amount_received), 0) AS pending,
      COALESCE(SUM(CASE WHEN document_status = 'draft' THEN 1 ELSE 0 END), 0) AS drafts,
      COALESCE(SUM(CASE WHEN document_status = 'finalized' THEN 1 ELSE 0 END), 0) AS finalized,
      COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN 1 ELSE 0 END), 0) AS paid,
      COALESCE(SUM(CASE WHEN payment_status = 'partially_paid' THEN 1 ELSE 0 END), 0) AS partial,
      COALESCE(SUM(CASE WHEN payment_status = 'unpaid' THEN 1 ELSE 0 END), 0) AS unpaid
     FROM invoices WHERE document_status != 'cancelled'`,
  )

  const stats: DashboardStats = {
    totalAdvocates: Number(advocateCounts?.total ?? 0),
    activeAdvocates: Number(advocateCounts?.active ?? 0),
    totalCompanies: Number(companyCounts?.total ?? 0),
    activeCompanies: Number(companyCounts?.active ?? 0),
    totalInvoices: Number(invoiceStats?.total ?? 0),
    totalBilled: Number(invoiceStats?.billed ?? 0),
    amountReceived: Number(invoiceStats?.received ?? 0),
    pendingAmount: Number(invoiceStats?.pending ?? 0),
    draftInvoices: Number(invoiceStats?.drafts ?? 0),
    finalizedInvoices: Number(invoiceStats?.finalized ?? 0),
    paidInvoices: Number(invoiceStats?.paid ?? 0),
    partialInvoices: Number(invoiceStats?.partial ?? 0),
    unpaidInvoices: Number(invoiceStats?.unpaid ?? 0),
  }

  const advocateSummaries: AdvocateSummary[] = queryAll<{
    id: number
    name: string
    qualification: string
    invoice_count: number
    total_billed: number
    amount_received: number
    pending_amount: number
  }>(
    `SELECT a.id, a.name, a.qualification,
      COALESCE((SELECT COUNT(*) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS invoice_count,
      COALESCE((SELECT SUM(i.total_amount) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS total_billed,
      COALESCE((SELECT SUM(i.amount_received) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS amount_received,
      COALESCE((SELECT SUM(i.total_amount - i.amount_received) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS pending_amount
     FROM advocates a WHERE a.status = 'active' ORDER BY a.id ASC`,
  ).map((row) => ({
    id: row.id,
    name: row.name,
    qualification: row.qualification,
    initials: initialsFromName(row.name),
    invoiceCount: Number(row.invoice_count),
    totalBilled: Number(row.total_billed),
    amountReceived: Number(row.amount_received),
    pendingAmount: Number(row.pending_amount),
  }))

  const companySummaries = queryAll<{ id: number; name: string; short_name: string; invoice_count: number; total_billed: number }>(
    `SELECT c.id, c.name, c.short_name,
      COALESCE((SELECT COUNT(*) FROM invoices i WHERE i.company_id = c.id AND i.document_status != 'cancelled'), 0) AS invoice_count,
      COALESCE((SELECT SUM(i.total_amount) FROM invoices i WHERE i.company_id = c.id AND i.document_status != 'cancelled'), 0) AS total_billed
     FROM companies c ORDER BY total_billed DESC, c.short_name COLLATE NOCASE ASC LIMIT 6`,
  ).map((row) => ({
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    invoiceCount: Number(row.invoice_count),
    totalBilled: Number(row.total_billed),
  }))

  const now = new Date()
  const months: { key: string; start: string }[] = []
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1)
    months.push({ key: monthKey(date), start: `${monthKey(date)}-01` })
  }
  const firstMonth = months[0]?.start ?? `${monthKey(now)}-01`
  const rows = queryAll<{ month: string; count: number; billed: number; received: number }>(
    `SELECT substr(invoice_date, 1, 7) AS month, COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS billed, COALESCE(SUM(amount_received), 0) AS received
     FROM invoices WHERE document_status != 'cancelled' AND invoice_date >= ? GROUP BY substr(invoice_date, 1, 7)`,
    [firstMonth],
  )
  const byMonth = new Map(rows.map((row) => [row.month, row]))
  const monthlyBilling: MonthlyBilling[] = months.map((month) => {
    const row = byMonth.get(month.key)
    return {
      month: month.key,
      label: monthLabel(month.key),
      count: Number(row?.count ?? 0),
      billed: Number(row?.billed ?? 0),
      received: Number(row?.received ?? 0),
    }
  })

  return {
    stats,
    recentInvoices: listInvoices({ sort: 'newest' }).slice(0, 6),
    advocateSummaries,
    companySummaries,
    monthlyBilling,
  }
}
