import {
  execute,
  persistDatabase,
  queryAll,
  queryOne,
  transaction,
  type DbParam,
} from '../connection'
import {
  asRecord,
  enumValue,
  optString,
  reqId,
  reqIsoDate,
  reqNumber,
  reqString,
  round2,
} from '../../ipc/validate'
import { getSettings, readRawSection } from './settingsRepository'
import { requireAdminUnlocked } from './authRepository'
import { buildInvoiceSnapshot } from '../../../src/shared/invoiceSnapshot'
import {
  buildInvoiceNumber,
  computeInvoiceTotals,
  getTemplateConfig,
  initialsFromName,
} from '../../../src/shared/invoiceTemplates'
import type {
  Advocate,
  BankSettings,
  Company,
  DocumentStatus,
  Invoice,
  InvoiceAuditLog,
  InvoiceFilters,
  InvoiceItem,
  InvoiceMetadata,
  InvoicePayload,
  InvoiceSnapshot,
  InvoiceTemplate,
  PaymentPayload,
  PaymentStatus,
  TemplateConfig,
} from '../../../src/types'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const ALLOWED_ITEM_EXTRA_KEYS = new Set([
  'dateType',
  'product',
  'serviceType',
  'stampDuty',
  'payoutGrid',
  'campCharges',
  'miscExpenses',
  'courtFee',
  'region',
  'branch',
  'remarks',
])
const ALLOWED_METADATA_KEYS = new Set([
  'taxMode',
  'taxRate',
  'subject',
  'body',
  'rcmStatus',
  'serviceTaxNo',
  'sacCode',
  'gstNumber',
  'reverseCharge',
  'identityConflictConfirmed',
  'invoiceTitle',
  'sample',
])

interface InvoiceRow {
  id: number
  invoice_number: string
  advocate_id: number
  company_id: number
  template_id: number
  invoice_date: string
  billing_period: string
  reference_number: string
  subtotal: number
  tax_amount: number
  total_amount: number
  amount_received: number
  document_status: DocumentStatus
  payment_status: PaymentStatus
  notes: string
  metadata: string
  snapshot_json: string
  is_sample: number
  last_pdf_path: string
  created_at: string
  updated_at: string
  advocate_name: string
  advocate_qualification: string
  company_name: string
  company_short_name: string
  template_name: string
  template_configuration: string
  item_count: number
}

interface ItemRow {
  id: number
  invoice_id: number
  position: number
  serial_number: number
  borrower_name: string
  loan_number: string
  case_number: string
  order_date: string
  location: string
  description: string
  quantity: number
  rate: number
  amount: number
  extra_fields: string
}

interface AuditRow {
  id: number
  invoice_id: number
  action: string
  previous_value: string | null
  new_value: string | null
  created_at: string
}

interface SequenceRow {
  id: number
  current_sequence: number
}

const INVOICE_SELECT = `
  SELECT i.*, a.name AS advocate_name, a.qualification AS advocate_qualification,
    c.name AS company_name, c.short_name AS company_short_name,
    t.template_name, t.template_configuration,
    (SELECT COUNT(*) FROM invoice_items ii WHERE ii.invoice_id = i.id) AS item_count
  FROM invoices i
  INNER JOIN advocates a ON a.id = i.advocate_id
  INNER JOIN companies c ON c.id = i.company_id
  INNER JOIN invoice_templates t ON t.id = i.template_id
`

function safeJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function parseTemplateConfig(value: string): TemplateConfig {
  try {
    return JSON.parse(value) as TemplateConfig
  } catch {
    return getTemplateConfig('standard')
  }
}

function mapInvoiceRow(row: InvoiceRow): Invoice {
  const config = parseTemplateConfig(row.template_configuration)
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    advocateId: row.advocate_id,
    companyId: row.company_id,
    templateId: row.template_id,
    invoiceDate: row.invoice_date,
    billingPeriod: row.billing_period,
    referenceNumber: row.reference_number,
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    totalAmount: Number(row.total_amount),
    amountReceived: Number(row.amount_received),
    documentStatus: row.document_status,
    paymentStatus: row.payment_status,
    notes: row.notes,
    metadata: safeJson<InvoiceMetadata>(row.metadata, {}),
    snapshot: safeJson<InvoiceSnapshot>(row.snapshot_json, {} as InvoiceSnapshot),
    isSample: Boolean(row.is_sample),
    lastPdfPath: row.last_pdf_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    advocateName: row.advocate_name,
    advocateQualification: row.advocate_qualification,
    companyName: row.company_name,
    companyShortName: row.company_short_name,
    templateName: row.template_name,
    templateConfiguration: config,
    itemCount: Number(row.item_count),
    items: [],
    auditLogs: [],
  }
}

function mapItem(row: ItemRow): InvoiceItem {
  return {
    id: row.id,
    position: row.position,
    serialNumber: row.serial_number,
    borrowerName: row.borrower_name,
    loanNumber: row.loan_number,
    caseNumber: row.case_number,
    orderDate: row.order_date,
    location: row.location,
    description: row.description,
    quantity: Number(row.quantity),
    rate: Number(row.rate),
    amount: Number(row.amount),
    extraFields: safeJson<Record<string, string | number>>(row.extra_fields, {}),
  }
}

function mapAudit(row: AuditRow): InvoiceAuditLog {
  return {
    id: row.id,
    invoiceId: row.invoice_id,
    action: row.action,
    previousValue: safeJson<Record<string, unknown> | null>(row.previous_value, null),
    newValue: safeJson<Record<string, unknown> | null>(row.new_value, null),
    createdAt: row.created_at,
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

export function listInvoices(filters: InvoiceFilters = {}): Invoice[] {
  const clauses: string[] = []
  const params: DbParam[] = []
  const search = (filters.search ?? '').trim()
  if (search) {
    const like = `%${escapeLike(search)}%`
    clauses.push(`(
      i.invoice_number LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.short_name LIKE ? ESCAPE '\\'
      OR EXISTS (
        SELECT 1 FROM invoice_items s WHERE s.invoice_id = i.id AND (
          s.borrower_name LIKE ? ESCAPE '\\' OR s.loan_number LIKE ? ESCAPE '\\' OR s.case_number LIKE ? ESCAPE '\\' OR s.description LIKE ? ESCAPE '\\'
        )
      )
    )`)
    params.push(like, like, like, like, like, like, like, like)
  }
  if (filters.advocateId) {
    clauses.push('i.advocate_id = ?')
    params.push(filters.advocateId)
  }
  if (filters.companyId) {
    clauses.push('i.company_id = ?')
    params.push(filters.companyId)
  }
  if (filters.documentStatus && filters.documentStatus !== 'all') {
    clauses.push('i.document_status = ?')
    params.push(filters.documentStatus)
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    clauses.push('i.payment_status = ?')
    params.push(filters.paymentStatus)
  }
  if (filters.startDate) {
    clauses.push('i.invoice_date >= ?')
    params.push(filters.startDate)
  }
  if (filters.endDate) {
    clauses.push('i.invoice_date <= ?')
    params.push(filters.endDate)
  }
  const sortMap: Record<string, string> = {
    newest: 'i.invoice_date DESC, i.id DESC',
    oldest: 'i.invoice_date ASC, i.id ASC',
    amount_desc: 'i.total_amount DESC, i.id DESC',
    amount_asc: 'i.total_amount ASC, i.id ASC',
  }
  const orderBy = sortMap[filters.sort ?? 'newest'] ?? sortMap.newest
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  return queryAll<InvoiceRow>(`${INVOICE_SELECT} ${where} ORDER BY ${orderBy}`, params).map(mapInvoiceRow)
}

export function getInvoice(id: number): Invoice | null {
  const row = queryOne<InvoiceRow>(`${INVOICE_SELECT} WHERE i.id = ?`, [id])
  if (!row) return null
  const invoice = mapInvoiceRow(row)
  invoice.items = queryAll<ItemRow>('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY position ASC, id ASC', [id]).map(mapItem)
  invoice.auditLogs = queryAll<AuditRow>('SELECT * FROM invoice_audit_logs WHERE invoice_id = ? ORDER BY created_at DESC, id DESC', [id]).map(mapAudit)
  return invoice
}

export function invoiceExistsWithNumber(invoiceNumber: string, excludeId = 0): boolean {
  return Boolean(
    queryOne<{ id: number }>('SELECT id FROM invoices WHERE lower(invoice_number) = lower(?) AND id != ?', [invoiceNumber.trim(), excludeId]),
  )
}

function dateParts(isoDate: string): { year: number; month: string } {
  const date = new Date(`${isoDate}T00:00:00Z`)
  return { year: date.getUTCFullYear(), month: MONTHS[date.getUTCMonth()] }
}

function sequenceParts(advocateId: number, companyId: number, isoDate: string) {
  const advocate = queryOne<{ name: string }>('SELECT name FROM advocates WHERE id = ?', [advocateId])
  const company = queryOne<{ short_name: string }>('SELECT short_name FROM companies WHERE id = ?', [companyId])
  if (!advocate) throw new Error('Selected advocate was not found.')
  if (!company) throw new Error('Selected company was not found.')
  const settings = getSettings()
  const { year, month } = dateParts(isoDate)
  const initials = initialsFromName(advocate.name)
  return {
    pattern: settings.numbering.pattern,
    start: settings.numbering.sequenceStart,
    initials,
    companyCode: company.short_name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || initials,
    year,
    month,
    prefix: `${initials}/${month}`,
  }
}

function findNextNumber(advocateId: number, companyId: number, isoDate: string, excludeId = 0): { invoiceNumber: string; sequence: number; prefix: string; year: number; month: string } {
  const parts = sequenceParts(advocateId, companyId, isoDate)
  const existing = queryOne<SequenceRow>(
    'SELECT id, current_sequence FROM invoice_sequences WHERE advocate_id = ? AND company_id = ? AND year = ? AND month = ? AND prefix = ?',
    [advocateId, companyId, parts.year, parts.month, parts.prefix],
  )
  let sequence = existing ? Number(existing.current_sequence) : parts.start - 1
  let candidate = ''
  let guard = 0
  do {
    sequence += 1
    candidate = buildInvoiceNumber(parts.pattern, {
      advocateInitials: parts.initials,
      month: parts.month,
      year: parts.year,
      sequence,
      companyCode: parts.companyCode,
    })
    guard += 1
  } while (invoiceExistsWithNumber(candidate, excludeId) && guard < 10000)
  if (guard >= 10000) throw new Error('Unable to allocate a unique invoice number. Check the numbering pattern.')
  return { invoiceNumber: candidate, sequence, prefix: parts.prefix, year: parts.year, month: parts.month }
}

export function previewNextNumber(advocateId: number, companyId: number, isoDate: string): { invoiceNumber: string; previewOnly: boolean } {
  const id = reqId(advocateId, 'Advocate')
  const cid = reqId(companyId, 'Company')
  const date = reqIsoDate(isoDate, 'Invoice date')
  return { invoiceNumber: findNextNumber(id, cid, date).invoiceNumber, previewOnly: true }
}

function allocateNextNumber(advocateId: number, companyId: number, isoDate: string): string {
  const next = findNextNumber(advocateId, companyId, isoDate)
  const existing = queryOne<SequenceRow>(
    'SELECT id, current_sequence FROM invoice_sequences WHERE advocate_id = ? AND company_id = ? AND year = ? AND month = ? AND prefix = ?',
    [advocateId, companyId, next.year, next.month, next.prefix],
  )
  if (existing) {
    execute('UPDATE invoice_sequences SET current_sequence = ? WHERE id = ?', [next.sequence, existing.id])
  } else {
    execute(
      'INSERT INTO invoice_sequences (advocate_id, company_id, year, month, prefix, current_sequence) VALUES (?, ?, ?, ?, ?, ?)',
      [advocateId, companyId, next.year, next.month, next.prefix, next.sequence],
    )
  }
  return next.invoiceNumber
}

interface ValidatedItem extends InvoiceItem {
  amount: number
}

interface ValidatedInvoice {
  advocateId: number
  companyId: number
  templateId: number
  invoiceDate: string
  billingPeriod: string
  referenceNumber: string
  notes: string
  metadata: InvoiceMetadata
  items: ValidatedItem[]
  config: TemplateConfig
  template: InvoiceTemplate
  advocate: Advocate
  company: Company
  totals: { subtotal: number; taxAmount: number; totalAmount: number }
}

function validateMetadata(raw: unknown): InvoiceMetadata {
  if (raw === undefined || raw === null) return {}
  const data = asRecord(raw, 'Invoice metadata')
  const metadata: InvoiceMetadata = {}
  for (const [key, value] of Object.entries(data)) {
    if (!ALLOWED_METADATA_KEYS.has(key) || value === undefined || value === null) continue
    if (key === 'taxMode') {
      metadata.taxMode = enumValue(value, ['none', 'cgst_sgst', 'igst'] as const, 'Tax mode')
    } else if (key === 'taxRate') {
      metadata.taxRate = reqNumber(value, 'Tax rate', { min: 0, max: 100 })
    } else if (key === 'identityConflictConfirmed' || key === 'sample') {
      metadata[key] = Boolean(value)
    } else {
      metadata[key] = optString(value, key, key === 'body' ? 4000 : 300)
    }
  }
  return metadata
}

function validateExtraFields(raw: unknown): Record<string, string | number> {
  if (raw === undefined || raw === null) return {}
  const data = asRecord(raw, 'Item extra fields')
  const clean: Record<string, string | number> = {}
  for (const [key, value] of Object.entries(data)) {
    if (!ALLOWED_ITEM_EXTRA_KEYS.has(key) || value === undefined || value === null) continue
    if (['stampDuty', 'payoutGrid', 'campCharges', 'miscExpenses', 'courtFee'].includes(key)) {
      clean[key] = reqNumber(value === '' ? 0 : value, key, { min: 0 })
    } else {
      clean[key] = optString(value, key, 120)
    }
  }
  return clean
}

function validateItems(rawItems: unknown, config: TemplateConfig): ValidatedItem[] {
  if (!Array.isArray(rawItems)) throw new Error('Invoice entries are required.')
  if (rawItems.length === 0) throw new Error('Add at least one invoice entry.')
  if (rawItems.length > 500) throw new Error('An invoice cannot contain more than 500 entries.')
  return rawItems.map((raw, index) => {
    const row = asRecord(raw, `Entry ${index + 1}`)
    const extraFields = validateExtraFields(row.extraFields)
    if (config.format === 'home-credit' && extraFields.payoutGrid === undefined) {
      extraFields.payoutGrid = reqNumber(row.rate ?? 0, `Entry ${index + 1} payout grid`, { min: 0 })
    }
    const quantity = reqNumber(row.quantity ?? 1, `Entry ${index + 1} quantity`, { min: 0, max: 100000000 })
    const rate = reqNumber(row.rate ?? 0, `Entry ${index + 1} rate`, { min: 0, max: 1000000000000 })
    const itemBase = {
      position: index + 1,
      serialNumber: index + 1,
      borrowerName: optString(row.borrowerName, `Entry ${index + 1} borrower name`, 500),
      loanNumber: optString(row.loanNumber, `Entry ${index + 1} loan number`, 1000),
      caseNumber: optString(row.caseNumber, `Entry ${index + 1} case number`, 500),
      orderDate: optString(row.orderDate, `Entry ${index + 1} order date`, 80),
      location: optString(row.location, `Entry ${index + 1} location`, 300),
      description: reqString(row.description, `Entry ${index + 1} description`, 3000),
      quantity,
      rate,
      extraFields,
    }
    return { ...itemBase, amount: 0 }
  })
}

function validateInvoicePayload(payload: unknown): ValidatedInvoice {
  const data = asRecord(payload, 'Invoice')
  const advocateId = reqId(data.advocateId, 'Advocate')
  const companyId = reqId(data.companyId, 'Company')
  const templateId = reqId(data.templateId, 'Invoice template')
  const invoiceDate = reqIsoDate(data.invoiceDate, 'Invoice date')

  const advocate = queryOne<Advocate & { pan_number: string; created_at: string; updated_at: string }>(
    `SELECT id, name, qualification, address, phone, email, pan_number, status, created_at, updated_at FROM advocates WHERE id = ?`,
    [advocateId],
  )
  if (!advocate) throw new Error('Selected advocate was not found.')
  const companyRow = queryOne<Record<string, unknown>>('SELECT * FROM companies WHERE id = ?', [companyId])
  if (!companyRow) throw new Error('Selected company was not found.')
  const templateRow = queryOne<{ id: number; company_id: number; template_name: string; template_configuration: string; is_default: number; created_at: string; updated_at: string }>(
    'SELECT * FROM invoice_templates WHERE id = ?',
    [templateId],
  )
  if (!templateRow) throw new Error('Selected invoice template was not found.')
  if (templateRow.company_id !== companyId) throw new Error('The selected template does not belong to the selected company.')
  const config = parseTemplateConfig(templateRow.template_configuration)
  const template: InvoiceTemplate = {
    id: templateRow.id,
    companyId: templateRow.company_id,
    templateName: templateRow.template_name,
    templateConfiguration: config,
    isDefault: Boolean(templateRow.is_default),
    createdAt: templateRow.created_at,
    updatedAt: templateRow.updated_at,
  }
  const company: Company = {
    id: Number(companyRow.id),
    name: String(companyRow.name ?? ''),
    shortName: String(companyRow.short_name ?? ''),
    category: String(companyRow.category ?? ''),
    address: String(companyRow.address ?? ''),
    contactDetails: String(companyRow.contact_details ?? ''),
    gstin: String(companyRow.gstin ?? ''),
    templateKey: String(companyRow.template_key ?? 'standard'),
    status: (companyRow.status === 'inactive' ? 'inactive' : 'active'),
    invoiceCount: 0,
    totalBilled: 0,
    advocates: [],
    templates: [],
    createdAt: String(companyRow.created_at ?? ''),
    updatedAt: String(companyRow.updated_at ?? ''),
  }
  const mappedAdvocate: Advocate = {
    id: advocate.id,
    name: advocate.name,
    qualification: advocate.qualification,
    address: advocate.address,
    phone: advocate.phone,
    email: advocate.email,
    panNumber: advocate.pan_number,
    status: advocate.status,
    invoiceCount: 0,
    totalBilled: 0,
    pendingAmount: 0,
    amountReceived: 0,
    companies: [],
    createdAt: advocate.created_at,
    updatedAt: advocate.updated_at,
  }

  const billingPeriod = config.requiresBillingPeriod
    ? reqString(data.billingPeriod, 'Billing period', 80)
    : optString(data.billingPeriod, 'Billing period', 80)
  const metadata = validateMetadata(data.metadata)
  if (config.requiresBillingPeriod && !billingPeriod) throw new Error('Billing period is required for this invoice template.')
  if (config.identityConflict && !metadata.identityConflictConfirmed) {
    throw new Error('Confirm the advocate identity conflict notice before saving this invoice.')
  }
  const items = validateItems(data.items, config)
  const totals = computeInvoiceTotals(config, items, metadata)
  items.forEach((item, index) => {
    item.amount = totals.amounts[index]
  })

  return {
    advocateId,
    companyId,
    templateId,
    invoiceDate,
    billingPeriod,
    referenceNumber: optString(data.referenceNumber, 'Reference number', 160),
    notes: optString(data.notes, 'Notes', 4000),
    metadata: {
      ...metadata,
      taxMode: totals.taxMode,
      taxRate: totals.taxRate,
    },
    items,
    config,
    template,
    advocate: mappedAdvocate,
    company,
    totals: { subtotal: totals.subtotal, taxAmount: totals.taxAmount, totalAmount: totals.totalAmount },
  }
}

function buildSnapshot(data: ValidatedInvoice): InvoiceSnapshot {
  const settings = getSettings()
  const meta = data.metadata
  const config: TemplateConfig = {
    ...data.config,
    ...(typeof meta.invoiceTitle === 'string' && meta.invoiceTitle.trim() ? { title: meta.invoiceTitle.trim() } : {}),
  }
  const storedBank = readRawSection<BankSettings>('bank', settings.bank)
  return buildInvoiceSnapshot({
    advocate: data.advocate,
    company: data.company,
    template: config,
    bank: storedBank,
    paymentTerms: settings.invoice.defaultPaymentTerms,
    footer: settings.invoice.defaultFooter,
    generatedAt: new Date().toISOString(),
  })
}

function requireManualPermission(): void {
  requireAdminUnlocked()
  const settings = getSettings()
  if (!settings.numbering.manualEntryEnabled) {
    throw new Error('Manual invoice number entry is disabled in Settings → Invoice Numbering.')
  }
}

function validateManualNumber(raw: unknown, excludeId = 0): string {
  requireManualPermission()
  const number = reqString(raw, 'Invoice number', 60)
  if (!/^[A-Za-z0-9][A-Za-z0-9/\-_. ]*$/.test(number)) {
    throw new Error('Invoice number may only contain letters, numbers, spaces, /, -, _ and .')
  }
  if (invoiceExistsWithNumber(number, excludeId)) throw new Error('This invoice number is already in use. Invoice numbers must be unique.')
  return number
}

function saveItems(invoiceId: number, items: ValidatedItem[]): void {
  execute('DELETE FROM invoice_items WHERE invoice_id = ?', [invoiceId])
  for (const item of items) {
    execute(
      `INSERT INTO invoice_items (
        invoice_id, position, serial_number, borrower_name, loan_number, case_number, order_date, location,
        description, quantity, rate, amount, extra_fields
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoiceId,
        item.position,
        item.serialNumber,
        item.borrowerName,
        item.loanNumber,
        item.caseNumber,
        item.orderDate,
        item.location,
        item.description,
        item.quantity,
        item.rate,
        item.amount,
        JSON.stringify(item.extraFields),
      ],
    )
  }
}

function logAudit(invoiceId: number, action: string, previousValue: Record<string, unknown> | null, newValue: Record<string, unknown> | null, createdAt?: string): void {
  execute(
    'INSERT INTO invoice_audit_logs (invoice_id, action, previous_value, new_value, created_at) VALUES (?, ?, ?, ?, ?)',
    [invoiceId, action, previousValue ? JSON.stringify(previousValue) : null, newValue ? JSON.stringify(newValue) : null, createdAt ?? new Date().toISOString()],
  )
}

export function createInvoice(payload: InvoicePayload): Invoice {
  const data = reqPayload(payload)
  const id = transaction(() => {
    const autoNumber = Boolean(data.autoNumber)
    const invoiceNumber = autoNumber
      ? allocateNextNumber(data.advocateId, data.companyId, data.invoiceDate)
      : validateManualNumber(data.invoiceNumber)
    const snapshot = buildSnapshot(data)
    const now = new Date().toISOString()
    const result = execute(
      `INSERT INTO invoices (
        invoice_number, advocate_id, company_id, template_id, invoice_date, billing_period, reference_number,
        subtotal, tax_amount, total_amount, amount_received, document_status, payment_status, notes,
        metadata, snapshot_json, is_sample, last_pdf_path, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'draft', 'unpaid', ?, ?, ?, 0, '', ?, ?)`,
      [
        invoiceNumber,
        data.advocateId,
        data.companyId,
        data.templateId,
        data.invoiceDate,
        data.billingPeriod,
        data.referenceNumber,
        data.totals.subtotal,
        data.totals.taxAmount,
        data.totals.totalAmount,
        data.notes,
        JSON.stringify(data.metadata),
        JSON.stringify(snapshot),
        now,
        now,
      ],
    )
    const invoiceId = result.lastInsertId
    saveItems(invoiceId, data.items)
    logAudit(invoiceId, 'created', null, {
      invoiceNumber,
      documentStatus: 'draft',
      totalAmount: data.totals.totalAmount,
      itemCount: data.items.length,
    })
    return invoiceId
  })
  const created = getInvoice(id)
  if (!created) throw new Error('Unable to load the newly created invoice.')
  return created
}

function reqPayload(payload: unknown): ValidatedInvoice & { invoiceNumber: string; autoNumber: boolean } {
  const validated = validateInvoicePayload(payload)
  const data = asRecord(payload, 'Invoice')
  return {
    ...validated,
    invoiceNumber: typeof data.invoiceNumber === 'string' ? data.invoiceNumber : '',
    autoNumber: Boolean(data.autoNumber),
  }
}

export function updateInvoice(id: number, payload: InvoicePayload): Invoice {
  const existing = getInvoice(id)
  if (!existing) throw new Error('Invoice not found.')
  if (existing.documentStatus === 'cancelled') {
    throw new Error('Cancelled invoices cannot be edited. Duplicate the invoice to create a new draft instead.')
  }
  const data = reqPayload(payload)
  const wasFinalized = existing.documentStatus === 'finalized'
  if (existing.amountReceived > 0.005 && data.totals.totalAmount + 0.005 < existing.amountReceived) {
    throw new Error(
      `The revised total cannot be less than the amount already received (₹${existing.amountReceived.toLocaleString('en-IN')}). Mark the invoice unpaid or adjust the receipt first.`,
    )
  }

  transaction(() => {
    let invoiceNumber = existing.invoiceNumber
    if (!data.autoNumber) {
      invoiceNumber = validateManualNumber(data.invoiceNumber, id)
    }
    const snapshot = buildSnapshot(data)
    const now = new Date().toISOString()
    const paymentStatus: PaymentStatus =
      existing.amountReceived <= 0
        ? 'unpaid'
        : existing.amountReceived + 0.005 >= data.totals.totalAmount
          ? 'paid'
          : 'partially_paid'
    execute(
      `UPDATE invoices SET invoice_number = ?, advocate_id = ?, company_id = ?, template_id = ?, invoice_date = ?,
        billing_period = ?, reference_number = ?, subtotal = ?, tax_amount = ?, total_amount = ?, notes = ?,
        payment_status = ?, metadata = ?, snapshot_json = ?, updated_at = ? WHERE id = ?`,
      [
        invoiceNumber,
        data.advocateId,
        data.companyId,
        data.templateId,
        data.invoiceDate,
        data.billingPeriod,
        data.referenceNumber,
        data.totals.subtotal,
        data.totals.taxAmount,
        data.totals.totalAmount,
        data.notes,
        paymentStatus,
        JSON.stringify(data.metadata),
        JSON.stringify(snapshot),
        now,
        id,
      ],
    )
    saveItems(id, data.items)
    logAudit(
      id,
      wasFinalized ? 'revised' : 'updated',
      {
        invoiceNumber: existing.invoiceNumber,
        advocateId: existing.advocateId,
        companyId: existing.companyId,
        totalAmount: existing.totalAmount,
        itemCount: existing.items.length,
        documentStatus: existing.documentStatus,
        amountReceived: existing.amountReceived,
        paymentStatus: existing.paymentStatus,
      },
      {
        invoiceNumber,
        advocateId: data.advocateId,
        companyId: data.companyId,
        totalAmount: data.totals.totalAmount,
        itemCount: data.items.length,
        documentStatus: existing.documentStatus,
        amountReceived: existing.amountReceived,
        paymentStatus,
      },
    )
  })
  const updated = getInvoice(id)
  if (!updated) throw new Error('Unable to load the updated invoice.')
  return updated
}

export function duplicateInvoice(id: number): Invoice {
  const original = getInvoice(id)
  if (!original) throw new Error('Invoice not found.')
  const newId = transaction(() => {
    const today = new Date()
    const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
    const invoiceNumber = allocateNextNumber(original.advocateId, original.companyId, localToday)
    const items = validateItems(
      original.items.map((item) => ({
        ...item,
        extraFields: { ...item.extraFields },
      })),
      original.templateConfiguration,
    )
    const metadata: InvoiceMetadata = { ...original.metadata, sample: false }
    const totals = computeInvoiceTotals(original.templateConfiguration, items, metadata)
    items.forEach((item, index) => {
      item.amount = totals.amounts[index]
    })
    const data = {
      advocateId: original.advocateId,
      companyId: original.companyId,
      templateId: original.templateId,
      invoiceDate: localToday,
      billingPeriod: original.billingPeriod,
      referenceNumber: original.referenceNumber,
      notes: original.notes,
      metadata: { ...metadata, taxMode: totals.taxMode, taxRate: totals.taxRate },
    }
    const snapshotSource = validateInvoicePayload({
      ...data,
      invoiceNumber: '',
      autoNumber: true,
      items: original.items,
    })
    const snapshot = buildSnapshot(snapshotSource)
    const now = new Date().toISOString()
    const result = execute(
      `INSERT INTO invoices (
        invoice_number, advocate_id, company_id, template_id, invoice_date, billing_period, reference_number,
        subtotal, tax_amount, total_amount, amount_received, document_status, payment_status, notes,
        metadata, snapshot_json, is_sample, last_pdf_path, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'draft', 'unpaid', ?, ?, ?, 0, '', ?, ?)`,
      [
        invoiceNumber,
        original.advocateId,
        original.companyId,
        original.templateId,
        localToday,
        original.billingPeriod,
        original.referenceNumber,
        totals.subtotal,
        totals.taxAmount,
        totals.totalAmount,
        original.notes,
        JSON.stringify({ ...metadata, taxMode: totals.taxMode, taxRate: totals.taxRate }),
        JSON.stringify(snapshot),
        now,
        now,
      ],
    )
    const invoiceId = result.lastInsertId
    saveItems(invoiceId, items)
    logAudit(invoiceId, 'duplicated', null, {
      sourceInvoiceId: original.id,
      sourceInvoiceNumber: original.invoiceNumber,
      invoiceNumber,
      documentStatus: 'draft',
    })
    return invoiceId
  })
  const duplicated = getInvoice(newId)
  if (!duplicated) throw new Error('Unable to load the duplicated invoice.')
  return duplicated
}

export function finalizeInvoice(id: number): Invoice {
  const existing = getInvoice(id)
  if (!existing) throw new Error('Invoice not found.')
  if (existing.documentStatus !== 'draft') throw new Error('Only draft invoices can be finalized.')
  transaction(() => {
    execute("UPDATE invoices SET document_status = 'finalized', updated_at = ? WHERE id = ?", [new Date().toISOString(), id])
    logAudit(id, 'finalized', { documentStatus: 'draft' }, { documentStatus: 'finalized', invoiceNumber: existing.invoiceNumber, totalAmount: existing.totalAmount })
  })
  return getInvoice(id) as Invoice
}

export function cancelInvoice(id: number, reason?: unknown): Invoice {
  const existing = getInvoice(id)
  if (!existing) throw new Error('Invoice not found.')
  if (existing.documentStatus === 'cancelled') throw new Error('This invoice is already cancelled.')
  const note = optString(reason, 'Cancellation reason', 500)
  transaction(() => {
    execute("UPDATE invoices SET document_status = 'cancelled', updated_at = ? WHERE id = ?", [new Date().toISOString(), id])
    logAudit(id, 'cancelled', { documentStatus: existing.documentStatus }, { documentStatus: 'cancelled', reason: note || 'No reason provided' })
  })
  return getInvoice(id) as Invoice
}

function requirePaymentEligible(invoice: Invoice): void {
  if (invoice.documentStatus === 'draft') throw new Error('Finalize the invoice before recording payments.')
  if (invoice.documentStatus === 'cancelled') throw new Error('Payments cannot be changed on a cancelled invoice.')
}

function paymentAudit(invoiceId: number, action: string, previous: { amountReceived: number; paymentStatus: PaymentStatus }, next: { amountReceived: number; paymentStatus: PaymentStatus }, extra?: Record<string, unknown>): void {
  logAudit(invoiceId, action, previous, { ...next, ...(extra ?? {}) })
}

export function recordPayment(id: number, payload: PaymentPayload): Invoice {
  const invoice = getInvoice(id)
  if (!invoice) throw new Error('Invoice not found.')
  requirePaymentEligible(invoice)
  const data = asRecord(payload, 'Payment')
  const amount = reqNumber(data.amount, 'Payment amount', { min: 0.01 })
  const note = optString(data.note, 'Payment note', 500)
  const remaining = round2(invoice.totalAmount - invoice.amountReceived)
  if (remaining <= 0) throw new Error('This invoice is already fully paid.')
  if (amount > remaining + 0.005) throw new Error(`Payment exceeds the outstanding balance of ₹${remaining.toLocaleString('en-IN')}.`)
  const newReceived = Math.min(invoice.totalAmount, round2(invoice.amountReceived + amount))
  const newStatus: PaymentStatus = newReceived + 0.005 >= invoice.totalAmount ? 'paid' : newReceived <= 0 ? 'unpaid' : 'partially_paid'
  transaction(() => {
    execute('UPDATE invoices SET amount_received = ?, payment_status = ?, updated_at = ? WHERE id = ?', [
      newReceived,
      newStatus,
      new Date().toISOString(),
      id,
    ])
    paymentAudit(
      id,
      'payment_recorded',
      { amountReceived: invoice.amountReceived, paymentStatus: invoice.paymentStatus },
      { amountReceived: newReceived, paymentStatus: newStatus },
      { paymentAmount: round2(amount), note: note || undefined },
    )
  })
  return getInvoice(id) as Invoice
}

export function markInvoicePaid(id: number): Invoice {
  const invoice = getInvoice(id)
  if (!invoice) throw new Error('Invoice not found.')
  requirePaymentEligible(invoice)
  if (invoice.paymentStatus === 'paid' && invoice.amountReceived === invoice.totalAmount) return invoice
  transaction(() => {
    execute("UPDATE invoices SET amount_received = total_amount, payment_status = 'paid', updated_at = ? WHERE id = ?", [
      new Date().toISOString(),
      id,
    ])
    paymentAudit(
      id,
      'marked_paid',
      { amountReceived: invoice.amountReceived, paymentStatus: invoice.paymentStatus },
      { amountReceived: invoice.totalAmount, paymentStatus: 'paid' },
    )
  })
  return getInvoice(id) as Invoice
}

export function markInvoiceUnpaid(id: number): Invoice {
  const invoice = getInvoice(id)
  if (!invoice) throw new Error('Invoice not found.')
  requirePaymentEligible(invoice)
  if (invoice.amountReceived === 0 && invoice.paymentStatus === 'unpaid') return invoice
  transaction(() => {
    execute("UPDATE invoices SET amount_received = 0, payment_status = 'unpaid', updated_at = ? WHERE id = ?", [
      new Date().toISOString(),
      id,
    ])
    paymentAudit(
      id,
      'marked_unpaid',
      { amountReceived: invoice.amountReceived, paymentStatus: invoice.paymentStatus },
      { amountReceived: 0, paymentStatus: 'unpaid' },
    )
  })
  return getInvoice(id) as Invoice
}

export function recordPdfExport(id: number, pdfPath: string): void {
  const invoice = getInvoice(id)
  if (!invoice) throw new Error('Invoice not found.')
  transaction(() => {
    execute('UPDATE invoices SET last_pdf_path = ? WHERE id = ?', [pdfPath, id])
    logAudit(id, 'pdf_exported', null, { path: pdfPath })
  })
}

export function getInvoiceByPrintRoute(id: number): Invoice | null {
  return getInvoice(id)
}

export function nonCancelledInvoices(): Invoice[] {
  return queryAll<InvoiceRow>(`${INVOICE_SELECT} WHERE i.document_status != 'cancelled' ORDER BY i.invoice_date DESC, i.id DESC`).map(mapInvoiceRow)
}

export function persistAfterExternalMutation(): void {
  persistDatabase()
}
