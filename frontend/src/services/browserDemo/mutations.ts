import type {
  Advocate,
  AdvocatePayload,
  AppSettings,
  BankSettings,
  Company,
  CompanyPayload,
  Expense,
  ExpensePayload,
  GeneralSettings,
  InvoiceSettings,
  InvoiceTemplate,
  NumberingSettings,
} from '@advocatedesk/shared'
import {
  TEMPLATE_CONFIGS,
  reimbursementTemplateConfigForCompany,
  templateConfigForCompany,
} from '@advocatedesk/shared'
import { getAdvocate, getCompany, getExpense, listTemplates } from './queries'
import {
  BROWSER_DEMO_SCHEMA,
  BROWSER_DEMO_VERSION,
  clone,
  isBrowserDemoState,
  type BrowserDemoState,
  type StoredAdvocate,
  type StoredCompany,
} from './state'
import { asRecord, optEmail, optId, optString, reqId, reqIsoDate, reqNumber, reqString } from './validation'

// ---------- Advocates ----------

export function validateAdvocate(payload: unknown): AdvocatePayload {
  const data = asRecord(payload, 'Advocate details')
  return {
    name: reqString(data.name, 'Advocate name', 160),
    qualification: reqString(data.qualification, 'Qualification', 200),
    address: optString(data.address, 'Office address', 600),
    phone: optString(data.phone, 'Phone number', 80),
    email: optEmail(data.email, 'Email address'),
    panNumber: optString(data.panNumber, 'PAN number', 20).toUpperCase(),
  }
}

export function createAdvocate(state: BrowserDemoState, payload: AdvocatePayload): Advocate {
  const data = validateAdvocate(payload)
  if (state.advocates.some((advocate) => advocate.name.toLowerCase() === data.name.toLowerCase())) {
    throw new Error('An advocate with this name already exists.')
  }
  const now = new Date().toISOString()
  const stored: StoredAdvocate = {
    id: state.nextIds.advocate++,
    ...data,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  }
  state.advocates.push(stored)
  return getAdvocate(state, stored.id) as Advocate
}

export function updateAdvocate(state: BrowserDemoState, id: number, payload: AdvocatePayload): Advocate {
  const existing = getAdvocate(state, id)
  if (!existing) throw new Error('Advocate not found.')
  const data = validateAdvocate(payload)
  if (
    state.advocates.some((advocate) => advocate.id !== id && advocate.name.toLowerCase() === data.name.toLowerCase())
  ) {
    throw new Error('An advocate with this name already exists.')
  }
  const stored = state.advocates.find((advocate) => advocate.id === id) as StoredAdvocate
  Object.assign(stored, data, { updatedAt: new Date().toISOString() })
  return getAdvocate(state, id) as Advocate
}

export function toggleAdvocateStatus(state: BrowserDemoState, id: number): Advocate {
  const stored = state.advocates.find((advocate) => advocate.id === id)
  if (!stored) throw new Error('Advocate not found.')
  stored.status = stored.status === 'active' ? 'inactive' : 'active'
  stored.updatedAt = new Date().toISOString()
  return getAdvocate(state, id) as Advocate
}

// ---------- Companies ----------

export interface ValidatedCompany extends CompanyPayload {
  advocateIds: number[]
  templateKey: string
}

export function validateCompany(state: BrowserDemoState, payload: unknown): ValidatedCompany {
  const data = asRecord(payload, 'Company details')
  const rawIds = Array.isArray(data.advocateIds) ? data.advocateIds : []
  const advocateIds = Array.from(new Set(rawIds.map((id) => reqId(id, 'Advocate'))))
  for (const advocateId of advocateIds) {
    if (!state.advocates.some((advocate) => advocate.id === advocateId)) {
      throw new Error('One of the selected advocates no longer exists.')
    }
  }
  const templateKey = optString(data.templateKey, 'Template', 60) || 'standard'
  if (!TEMPLATE_CONFIGS[templateKey]) throw new Error('Selected invoice template is invalid.')
  return {
    name: reqString(data.name, 'Company name', 200),
    shortName: reqString(data.shortName, 'Short name', 60),
    category: optString(data.category, 'Category', 100),
    address: optString(data.address, 'Address', 800),
    contactDetails: optString(data.contactDetails, 'Contact details', 400),
    gstin: optString(data.gstin, 'GSTIN / Registration number', 40).toUpperCase(),
    advocateIds,
    templateKey,
  }
}

function ensureUniqueCompany(state: BrowserDemoState, name: string, shortName: string, excludeId = 0): void {
  if (
    state.companies.some((company) => company.id !== excludeId && company.name.toLowerCase() === name.toLowerCase())
  ) {
    throw new Error('A company with this name already exists.')
  }
  if (
    state.companies.some(
      (company) => company.id !== excludeId && company.shortName.toLowerCase() === shortName.toLowerCase(),
    )
  ) {
    throw new Error('A company with this short name already exists.')
  }
}

function hasReimbursementTemplate(state: BrowserDemoState, companyId: number): boolean {
  return state.templates
    .filter((template) => template.companyId === companyId)
    .some(
      (template) =>
        template.templateConfiguration.documentType === 'reimbursement' ||
        /reimburs/i.test(String(template.templateConfiguration.title ?? '')),
    )
}

function addTemplate(
  state: BrowserDemoState,
  companyId: number,
  config: InvoiceTemplate['templateConfiguration'],
  isDefault: boolean,
  now: string,
): void {
  state.templates.push({
    id: state.nextIds.template++,
    companyId,
    templateName: config.label,
    templateConfiguration: clone(config),
    isDefault,
    createdAt: now,
    updatedAt: now,
  })
}

function ensureCompanionReimbursementTemplate(state: BrowserDemoState, companyId: number, templateKey: string, now: string): void {
  if (hasReimbursementTemplate(state, companyId)) return
  addTemplate(state, companyId, reimbursementTemplateConfigForCompany(templateKey), false, now)
}

export function createCompany(state: BrowserDemoState, payload: CompanyPayload): Company {
  const data = validateCompany(state, payload)
  ensureUniqueCompany(state, data.name, data.shortName)
  const now = new Date().toISOString()
  const stored: StoredCompany = {
    id: state.nextIds.company++,
    name: data.name,
    shortName: data.shortName,
    category: data.category,
    address: data.address,
    contactDetails: data.contactDetails,
    gstin: data.gstin,
    templateKey: data.templateKey,
    status: 'active',
    advocateIds: data.advocateIds,
    createdAt: now,
    updatedAt: now,
  }
  state.companies.push(stored)
  addTemplate(state, stored.id, templateConfigForCompany(data.templateKey), true, now)
  ensureCompanionReimbursementTemplate(state, stored.id, data.templateKey, now)
  return getCompany(state, stored.id) as Company
}

export function updateCompany(state: BrowserDemoState, id: number, payload: CompanyPayload): Company {
  const existing = getCompany(state, id)
  if (!existing) throw new Error('Company not found.')
  const data = validateCompany(state, payload)
  ensureUniqueCompany(state, data.name, data.shortName, id)
  const stored = state.companies.find((company) => company.id === id) as StoredCompany
  const previousTemplateKey = stored.templateKey
  const now = new Date().toISOString()
  Object.assign(stored, {
    name: data.name,
    shortName: data.shortName,
    category: data.category,
    address: data.address,
    contactDetails: data.contactDetails,
    gstin: data.gstin,
    templateKey: data.templateKey,
    advocateIds: data.advocateIds,
    updatedAt: now,
  })
  if (previousTemplateKey !== data.templateKey) {
    const usage = state.invoices.filter((invoice) => invoice.companyId === id).length
    if (usage === 0) {
      state.templates = state.templates.filter((template) => template.companyId !== id)
    } else {
      for (const template of state.templates) {
        if (template.companyId === id) template.isDefault = false
      }
    }
    addTemplate(state, id, templateConfigForCompany(data.templateKey), true, now)
    ensureCompanionReimbursementTemplate(state, id, data.templateKey, now)
  }
  return getCompany(state, id) as Company
}

export function toggleCompanyStatus(state: BrowserDemoState, id: number): Company {
  const stored = state.companies.find((company) => company.id === id)
  if (!stored) throw new Error('Company not found.')
  stored.status = stored.status === 'active' ? 'inactive' : 'active'
  stored.updatedAt = new Date().toISOString()
  return getCompany(state, id) as Company
}

export function listCompanyTemplates(state: BrowserDemoState, companyId: number): InvoiceTemplate[] {
  const templates = listTemplates(state, companyId)
  if (!templates) throw new Error('Company not found.')
  return templates
}

// ---------- Expenses ----------

export function validateExpense(state: BrowserDemoState, payload: unknown): ExpensePayload {
  const data = asRecord(payload, 'Expense details')
  const advocateId = optId(data.advocateId, 'Advocate')
  if (advocateId && !state.advocates.some((advocate) => advocate.id === advocateId)) {
    throw new Error('Selected advocate was not found.')
  }
  return {
    title: reqString(data.title, 'Expense title', 200),
    category: reqString(data.category, 'Category', 100),
    expenseDate: reqIsoDate(data.expenseDate, 'Expense date'),
    amount: reqNumber(data.amount, 'Amount', { min: 0.01, max: 1000000000000 }),
    paymentMethod: optString(data.paymentMethod, 'Payment method', 80),
    description: optString(data.description, 'Description', 2000),
    advocateId,
  }
}

export function createExpense(state: BrowserDemoState, payload: ExpensePayload): Expense {
  const data = validateExpense(state, payload)
  const now = new Date().toISOString()
  const id = state.nextIds.expense++
  state.expenses.push({
    id,
    ...data,
    advocateName: '',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  })
  return getExpense(state, id) as Expense
}

export function updateExpense(state: BrowserDemoState, id: number, payload: ExpensePayload): Expense {
  const existing = state.expenses.find((expense) => expense.id === id)
  if (!existing) throw new Error('Expense not found.')
  if (existing.status === 'cancelled') throw new Error('Cancelled expenses cannot be edited. Restore the expense first.')
  const data = validateExpense(state, payload)
  Object.assign(existing, data, { updatedAt: new Date().toISOString() })
  return getExpense(state, id) as Expense
}

export function cancelExpense(state: BrowserDemoState, id: number): Expense {
  const existing = state.expenses.find((expense) => expense.id === id)
  if (!existing) throw new Error('Expense not found.')
  if (existing.status === 'cancelled') return getExpense(state, id) as Expense
  existing.status = 'cancelled'
  existing.updatedAt = new Date().toISOString()
  return getExpense(state, id) as Expense
}

export function restoreExpense(state: BrowserDemoState, id: number): Expense {
  const existing = state.expenses.find((expense) => expense.id === id)
  if (!existing) throw new Error('Expense not found.')
  if (existing.status === 'active') return getExpense(state, id) as Expense
  existing.status = 'active'
  existing.updatedAt = new Date().toISOString()
  return getExpense(state, id) as Expense
}

// ---------- Settings ----------

function cleanString(value: unknown, field: string, maxLength = 500): string {
  if (typeof value !== 'string') throw new Error(`${field} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw new Error(`${field} is too long.`)
  return trimmed
}

function cleanNumber(value: unknown, field: string): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) throw new Error(`${field} must be a valid number.`)
  return num
}

export function updateSettings(state: BrowserDemoState, rawUpdate: unknown): AppSettings {
  const data = asRecord(rawUpdate, 'Settings')
  const current = state.settings
  let general: GeneralSettings = current.general
  let numbering: NumberingSettings = current.numbering
  let invoice: InvoiceSettings = current.invoice
  let bank: BankSettings = current.bank

  if (data.general !== undefined) {
    const update = asRecord(data.general, 'General settings') as Partial<GeneralSettings>
    const next = { ...current.general, ...update }
    next.applicationName = cleanString(next.applicationName, 'Application name', 80) || 'AdvocateDesk'
    next.businessName = cleanString(next.businessName, 'Business name', 160)
    next.tagline = cleanString(next.tagline, 'Tagline', 120)
    next.currency = 'INR'
    next.dateFormat = cleanString(next.dateFormat || 'DD/MM/YYYY', 'Date format', 20)
    general = next
  }

  if (data.numbering !== undefined) {
    const update = asRecord(data.numbering, 'Numbering settings') as Partial<NumberingSettings>
    const next = { ...current.numbering, ...update }
    next.pattern = cleanString(next.pattern, 'Invoice numbering pattern', 120)
    if (!next.pattern || !/\{seq(?::\d+)?\}/i.test(next.pattern)) {
      throw new Error('Invoice numbering pattern must include a sequence token such as {seq:2}.')
    }
    if (!next.pattern.includes('{advocate}') && !next.pattern.includes('{company}')) {
      throw new Error('Invoice numbering pattern must include {advocate} or {company}.')
    }
    next.manualEntryEnabled = Boolean(next.manualEntryEnabled)
    next.sequenceStart = Math.max(1, Math.floor(cleanNumber(next.sequenceStart, 'Sequence start')))
    numbering = next
  }

  if (data.invoice !== undefined) {
    const update = asRecord(data.invoice, 'Invoice settings') as Partial<InvoiceSettings>
    const next = { ...current.invoice, ...update }
    if (!['none', 'cgst_sgst', 'igst'].includes(next.defaultTaxMode)) throw new Error('Invalid default tax mode.')
    next.defaultTaxRate = Math.min(100, Math.max(0, cleanNumber(next.defaultTaxRate, 'Default tax rate')))
    next.defaultPaymentTerms = cleanString(next.defaultPaymentTerms, 'Payment terms', 1000)
    next.defaultFooter = cleanString(next.defaultFooter, 'Footer', 1000)
    next.defaultNotes = cleanString(next.defaultNotes, 'Default notes', 2000)
    invoice = next
  }

  if (data.bank !== undefined) {
    const update = asRecord(data.bank, 'Bank settings') as Partial<BankSettings>
    const next = { ...current.bank, ...update }
    next.accountHolder = cleanString(next.accountHolder, 'Account holder', 160)
    next.accountNumber = cleanString(next.accountNumber, 'Account number', 60)
    next.bankName = cleanString(next.bankName, 'Bank name', 160)
    next.ifsc = cleanString(next.ifsc, 'IFSC code', 20).toUpperCase()
    next.branch = cleanString(next.branch, 'Branch', 160)
    bank = next
  }

  state.settings = { ...current, general, numbering, invoice, bank, security: { lockEnabled: false, hasPin: false } }
  return clone(state.settings)
}

// ---------- Backup / export payloads ----------

export interface BrowserDemoBackup {
  application: 'AdvocateDesk'
  kind: 'browser-demo-backup'
  version: number
  exportedAt: string
  state: BrowserDemoState
}

export function buildBackupPayload(state: BrowserDemoState): BrowserDemoBackup {
  return {
    application: 'AdvocateDesk',
    kind: 'browser-demo-backup',
    version: BROWSER_DEMO_VERSION,
    exportedAt: new Date().toISOString(),
    state: clone(state),
  }
}

export function parseBackupPayload(text: string): BrowserDemoState {
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    throw new Error('This file is not valid JSON and cannot be restored.')
  }
  let candidate: unknown = parsed
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>
    if (record.kind === 'browser-demo-backup' || record.application === 'AdvocateDesk') {
      candidate = record.state
    }
  }
  if (!isBrowserDemoState(candidate) || candidate.schema !== BROWSER_DEMO_SCHEMA) {
    throw new Error('This file is not a valid AdvocateDesk browser demo backup.')
  }
  return clone(candidate)
}

export function buildDataExportPayload(state: BrowserDemoState, appVersion: string): Record<string, unknown> {
  return {
    application: 'AdvocateDesk',
    kind: 'browser-demo-export',
    version: appVersion,
    exportedAt: new Date().toISOString(),
    storage: 'localStorage (this browser only)',
    tables: {
      advocates: clone(state.advocates),
      companies: clone(state.companies),
      advocate_companies: state.companies.flatMap((company) =>
        company.advocateIds.map((advocateId) => ({ advocate_id: advocateId, company_id: company.id })),
      ),
      invoice_templates: clone(state.templates),
      invoices: state.invoices.map((invoice) => {
        const row = clone(invoice) as Partial<typeof invoice>
        delete row.items
        delete row.auditLogs
        return row
      }),
      invoice_items: state.invoices.flatMap((invoice) =>
        invoice.items.map((item) => ({ ...clone(item), invoice_id: invoice.id })),
      ),
      invoice_sequences: Object.entries(state.sequences).map(([key, currentSequence]) => ({
        key,
        current_sequence: currentSequence,
      })),
      expenses: clone(state.expenses),
      invoice_audit_logs: state.invoices.flatMap((invoice) => clone(invoice.auditLogs)),
      settings: [
        { key: 'general', value: JSON.stringify(state.settings.general) },
        { key: 'numbering', value: JSON.stringify(state.settings.numbering) },
        { key: 'invoice', value: JSON.stringify(state.settings.invoice) },
        { key: 'bank', value: JSON.stringify(state.settings.bank) },
        { key: 'security', value: JSON.stringify({ lockEnabled: false }) },
      ],
    },
  }
}
