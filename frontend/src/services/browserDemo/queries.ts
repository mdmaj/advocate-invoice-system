import type {
  Advocate,
  AdvocateSummary,
  Company,
  DashboardData,
  DashboardStats,
  Expense,
  ExpenseFilters,
  ExpenseListResult,
  ExpenseSummary,
  Invoice,
  InvoiceFilters,
  InvoiceTemplate,
  LinkedAdvocate,
  LinkedCompany,
  MonthlyBilling,
} from '@advocatedesk/shared'
import { initialsFromName, roundMoney } from '@advocatedesk/shared'
import { clone, type BrowserDemoState, type StoredAdvocate, type StoredCompany, type StoredInvoice } from './state'

const byShortName = (a: { shortName: string; id: number }, b: { shortName: string; id: number }): number =>
  a.shortName.localeCompare(b.shortName, 'en', { sensitivity: 'base' }) || a.id - b.id

function nonCancelledInvoices(state: BrowserDemoState): StoredInvoice[] {
  return state.invoices.filter((invoice) => invoice.documentStatus !== 'cancelled')
}

function buildAdvocate(state: BrowserDemoState, stored: StoredAdvocate): Advocate {
  const companies: LinkedCompany[] = state.companies
    .filter((company) => company.advocateIds.includes(stored.id))
    .sort(byShortName)
    .map((company) => ({
      id: company.id,
      name: company.name,
      shortName: company.shortName,
      category: company.category,
    }))
  const invoices = nonCancelledInvoices(state).filter((invoice) => invoice.advocateId === stored.id)
  return {
    ...clone(stored),
    invoiceCount: invoices.length,
    totalBilled: roundMoney(invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
    pendingAmount: roundMoney(invoices.reduce((sum, invoice) => sum + (invoice.totalAmount - invoice.amountReceived), 0)),
    amountReceived: roundMoney(invoices.reduce((sum, invoice) => sum + invoice.amountReceived, 0)),
    companies,
  }
}

export function listAdvocates(state: BrowserDemoState): Advocate[] {
  return state.advocates
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((advocate) => buildAdvocate(state, advocate))
}

export function getAdvocate(state: BrowserDemoState, id: number): Advocate | null {
  const stored = state.advocates.find((item) => item.id === id)
  return stored ? buildAdvocate(state, stored) : null
}

function templatesForCompany(state: BrowserDemoState, companyId: number): InvoiceTemplate[] {
  return state.templates
    .filter((template) => template.companyId === companyId)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.id - b.id)
    .map((template) => clone(template))
}

function linkedAdvocates(state: BrowserDemoState, company: StoredCompany): LinkedAdvocate[] {
  return company.advocateIds
    .slice()
    .sort((a, b) => a - b)
    .flatMap((id) => {
      const advocate = state.advocates.find((item) => item.id === id)
      return advocate ? [{ id: advocate.id, name: advocate.name, qualification: advocate.qualification }] : []
    })
}

function buildCompany(state: BrowserDemoState, stored: StoredCompany): Company {
  const invoices = nonCancelledInvoices(state).filter((invoice) => invoice.companyId === stored.id)
  const { advocateIds: _advocateIds, ...base } = stored
  void _advocateIds
  return {
    ...clone(base),
    invoiceCount: invoices.length,
    totalBilled: roundMoney(invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
    advocates: linkedAdvocates(state, stored),
    templates: templatesForCompany(state, stored.id),
  }
}

export function listCompanies(state: BrowserDemoState): Company[] {
  return state.companies.slice().sort(byShortName).map((company) => buildCompany(state, company))
}

export function listCompaniesByAdvocate(state: BrowserDemoState, advocateId: number): Company[] {
  return state.companies
    .filter((company) => company.advocateIds.includes(advocateId) && company.status === 'active')
    .sort(byShortName)
    .map((company) => buildCompany(state, company))
}

export function getCompany(state: BrowserDemoState, id: number): Company | null {
  const stored = state.companies.find((item) => item.id === id)
  return stored ? buildCompany(state, stored) : null
}

export function listTemplates(state: BrowserDemoState, companyId: number): InvoiceTemplate[] | null {
  if (!state.companies.some((company) => company.id === companyId)) return null
  return templatesForCompany(state, companyId)
}

function templateConfigForInvoice(state: BrowserDemoState, templateId: number) {
  return state.templates.find((template) => template.id === templateId)
}

function mapInvoiceBase(state: BrowserDemoState, stored: StoredInvoice): Invoice {
  const advocate = state.advocates.find((item) => item.id === stored.advocateId)
  const company = state.companies.find((item) => item.id === stored.companyId)
  const template = templateConfigForInvoice(state, stored.templateId)
  return {
    ...clone(stored),
    items: [],
    auditLogs: [],
    itemCount: stored.items.length,
    advocateName: advocate?.name ?? '',
    advocateQualification: advocate?.qualification ?? '',
    companyName: company?.name ?? '',
    companyShortName: company?.shortName ?? '',
    templateName: template?.templateName ?? '',
    templateConfiguration: clone(template?.templateConfiguration ?? stored.snapshot.template),
  }
}

export function getInvoice(state: BrowserDemoState, id: number): Invoice | null {
  const stored = state.invoices.find((item) => item.id === id)
  if (!stored) return null
  const invoice = mapInvoiceBase(state, stored)
  invoice.items = stored.items
    .slice()
    .sort((a, b) => a.position - b.position || (a.id ?? 0) - (b.id ?? 0))
    .map((item) => clone(item))
  invoice.auditLogs = stored.auditLogs
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
    .map((log) => clone(log))
  return invoice
}

function invoiceMatchesSearch(state: BrowserDemoState, invoice: StoredInvoice, term: string): boolean {
  const advocate = state.advocates.find((item) => item.id === invoice.advocateId)
  const company = state.companies.find((item) => item.id === invoice.companyId)
  const haystack = [
    invoice.invoiceNumber,
    advocate?.name ?? '',
    company?.name ?? '',
    company?.shortName ?? '',
    ...invoice.items.flatMap((item) => [item.borrowerName, item.loanNumber, item.caseNumber, item.description]),
  ]
    .join('\n')
    .toLowerCase()
  return haystack.includes(term)
}

export function listInvoices(state: BrowserDemoState, filters: InvoiceFilters = {}): Invoice[] {
  const search = (filters.search ?? '').trim().toLowerCase()
  let invoices = state.invoices.filter((invoice) => {
    if (search && !invoiceMatchesSearch(state, invoice, search)) return false
    if (filters.advocateId && invoice.advocateId !== filters.advocateId) return false
    if (filters.companyId && invoice.companyId !== filters.companyId) return false
    if (filters.documentStatus && filters.documentStatus !== 'all' && invoice.documentStatus !== filters.documentStatus) {
      return false
    }
    if (filters.paymentStatus && filters.paymentStatus !== 'all' && invoice.paymentStatus !== filters.paymentStatus) {
      return false
    }
    if (filters.startDate && invoice.invoiceDate < filters.startDate) return false
    if (filters.endDate && invoice.invoiceDate > filters.endDate) return false
    return true
  })

  switch (filters.sort ?? 'newest') {
    case 'oldest':
      invoices = invoices.slice().sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate) || a.id - b.id)
      break
    case 'amount_desc':
      invoices = invoices.slice().sort((a, b) => b.totalAmount - a.totalAmount || b.id - a.id)
      break
    case 'amount_asc':
      invoices = invoices.slice().sort((a, b) => a.totalAmount - b.totalAmount || a.id - b.id)
      break
    case 'newest':
    default:
      invoices = invoices.slice().sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate) || b.id - a.id)
      break
  }
  return invoices.map((invoice) => mapInvoiceBase(state, invoice))
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, (month || 1) - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
}

export function getDashboardData(state: BrowserDemoState): DashboardData {
  const activeInvoices = nonCancelledInvoices(state)
  const stats: DashboardStats = {
    totalAdvocates: state.advocates.length,
    activeAdvocates: state.advocates.filter((advocate) => advocate.status === 'active').length,
    totalCompanies: state.companies.length,
    activeCompanies: state.companies.filter((company) => company.status === 'active').length,
    totalInvoices: activeInvoices.length,
    totalBilled: roundMoney(activeInvoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
    amountReceived: roundMoney(activeInvoices.reduce((sum, invoice) => sum + invoice.amountReceived, 0)),
    pendingAmount: roundMoney(
      activeInvoices.reduce((sum, invoice) => sum + (invoice.totalAmount - invoice.amountReceived), 0),
    ),
    draftInvoices: activeInvoices.filter((invoice) => invoice.documentStatus === 'draft').length,
    finalizedInvoices: activeInvoices.filter((invoice) => invoice.documentStatus === 'finalized').length,
    paidInvoices: activeInvoices.filter((invoice) => invoice.paymentStatus === 'paid').length,
    partialInvoices: activeInvoices.filter((invoice) => invoice.paymentStatus === 'partially_paid').length,
    unpaidInvoices: activeInvoices.filter((invoice) => invoice.paymentStatus === 'unpaid').length,
  }

  const advocateSummaries: AdvocateSummary[] = state.advocates
    .filter((advocate) => advocate.status === 'active')
    .slice()
    .sort((a, b) => a.id - b.id)
    .map((advocate) => {
      const invoices = activeInvoices.filter((invoice) => invoice.advocateId === advocate.id)
      return {
        id: advocate.id,
        name: advocate.name,
        qualification: advocate.qualification,
        initials: initialsFromName(advocate.name),
        invoiceCount: invoices.length,
        totalBilled: roundMoney(invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
        amountReceived: roundMoney(invoices.reduce((sum, invoice) => sum + invoice.amountReceived, 0)),
        pendingAmount: roundMoney(
          invoices.reduce((sum, invoice) => sum + (invoice.totalAmount - invoice.amountReceived), 0),
        ),
      }
    })

  const companySummaries = state.companies
    .map((company) => {
      const invoices = activeInvoices.filter((invoice) => invoice.companyId === company.id)
      return {
        id: company.id,
        name: company.name,
        shortName: company.shortName,
        invoiceCount: invoices.length,
        totalBilled: roundMoney(invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
      }
    })
    .sort((a, b) => b.totalBilled - a.totalBilled || a.shortName.localeCompare(b.shortName, 'en', { sensitivity: 'base' }))
    .slice(0, 6)

  const now = new Date()
  const monthlyBilling: MonthlyBilling[] = []
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1)
    const key = monthKey(date)
    const monthInvoices = activeInvoices.filter((invoice) => invoice.invoiceDate.slice(0, 7) === key)
    monthlyBilling.push({
      month: key,
      label: monthLabel(key),
      billed: roundMoney(monthInvoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
      received: roundMoney(monthInvoices.reduce((sum, invoice) => sum + invoice.amountReceived, 0)),
      count: monthInvoices.length,
    })
  }

  return {
    stats,
    recentInvoices: listInvoices(state, { sort: 'newest' }).slice(0, 6),
    advocateSummaries,
    companySummaries,
    monthlyBilling,
  }
}

export function mapExpense(state: BrowserDemoState, stored: Expense): Expense {
  const advocate = stored.advocateId
    ? state.advocates.find((item) => item.id === stored.advocateId)
    : undefined
  return { ...clone(stored), advocateName: advocate?.name ?? '' }
}

export function getExpense(state: BrowserDemoState, id: number): Expense | null {
  const stored = state.expenses.find((expense) => expense.id === id)
  return stored ? mapExpense(state, stored) : null
}

export function getExpenseSummary(state: BrowserDemoState): ExpenseSummary {
  const active = state.expenses.filter((expense) => expense.status === 'active').map((expense) => mapExpense(state, expense))
  const now = new Date()
  const localMonth = monthKey(now)
  const categories = new Map<string, { category: string; amount: number; count: number }>()
  for (const expense of active) {
    const current = categories.get(expense.category) ?? { category: expense.category, amount: 0, count: 0 }
    current.amount = roundMoney(current.amount + expense.amount)
    current.count += 1
    categories.set(expense.category, current)
  }
  return {
    total: roundMoney(active.reduce((sum, expense) => sum + expense.amount, 0)),
    thisMonth: roundMoney(
      active
        .filter((expense) => expense.expenseDate.slice(0, 7) === localMonth)
        .reduce((sum, expense) => sum + expense.amount, 0),
    ),
    count: active.length,
    byCategory: [...categories.values()].sort((a, b) => b.amount - a.amount),
  }
}

export function listExpenses(state: BrowserDemoState, filters: ExpenseFilters = {}): ExpenseListResult {
  const search = (filters.search ?? '').trim().toLowerCase()
  const expenses = state.expenses
    .map((expense) => mapExpense(state, expense))
    .filter((expense) => {
      if (
        search &&
        ![expense.title, expense.description, expense.category, expense.advocateName]
          .join('\n')
          .toLowerCase()
          .includes(search)
      ) {
        return false
      }
      if (filters.category && filters.category !== 'all' && expense.category !== filters.category) return false
      if (filters.advocateId && expense.advocateId !== filters.advocateId) return false
      if (filters.startDate && expense.expenseDate < filters.startDate) return false
      if (filters.endDate && expense.expenseDate > filters.endDate) return false
      if (filters.status && filters.status !== 'all' && expense.status !== filters.status) return false
      return true
    })
    .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id)

  return { expenses, summary: getExpenseSummary(state) }
}

export function activeInvoicesForReports(state: BrowserDemoState): StoredInvoice[] {
  return nonCancelledInvoices(state)
}
