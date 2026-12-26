import type {
  Advocate,
  Company,
  Invoice,
  InvoiceAuditLog,
  InvoiceItem,
  InvoiceMetadata,
  InvoicePayload,
  InvoiceTemplate,
  PaymentPayload,
  PaymentStatus,
  TemplateConfig,
} from '@advocatedesk/shared'
import { buildInvoiceNumber, buildInvoiceSnapshot, computeInvoiceTotals, initialsFromName } from '@advocatedesk/shared'
import { getInvoice } from './queries'
import { sequenceKey, todayIso, type BrowserDemoState, type StoredInvoice } from './state'
import {
  asRecord,
  enumValue,
  optString,
  reqId,
  reqIsoDate,
  reqNumber,
  reqString,
  round2,
} from './validation'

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
const NUMERIC_EXTRA_KEYS = ['stampDuty', 'payoutGrid', 'campCharges', 'miscExpenses', 'courtFee']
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
    if (NUMERIC_EXTRA_KEYS.includes(key)) {
      clean[key] = reqNumber(value === '' ? 0 : value, key, { min: 0 })
    } else {
      clean[key] = optString(value, key, 120)
    }
  }
  return clean
}

function validateItems(rawItems: unknown, config: TemplateConfig): InvoiceItem[] {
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
    return {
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
      amount: 0,
    }
  })
}

export interface ValidatedInvoice {
  advocateId: number
  companyId: number
  templateId: number
  invoiceDate: string
  billingPeriod: string
  referenceNumber: string
  notes: string
  metadata: InvoiceMetadata
  items: InvoiceItem[]
  config: TemplateConfig
  template: InvoiceTemplate
  advocate: Advocate
  company: Company
  totals: { subtotal: number; taxAmount: number; totalAmount: number }
}

export function validateInvoicePayload(state: BrowserDemoState, payload: unknown): ValidatedInvoice {
  const data = asRecord(payload, 'Invoice')
  const advocateId = reqId(data.advocateId, 'Advocate')
  const companyId = reqId(data.companyId, 'Company')
  const templateId = reqId(data.templateId, 'Invoice template')
  const invoiceDate = reqIsoDate(data.invoiceDate, 'Invoice date')

  const storedAdvocate = state.advocates.find((item) => item.id === advocateId)
  if (!storedAdvocate) throw new Error('Selected advocate was not found.')
  const storedCompany = state.companies.find((item) => item.id === companyId)
  if (!storedCompany) throw new Error('Selected company was not found.')
  const template = state.templates.find((item) => item.id === templateId)
  if (!template) throw new Error('Selected invoice template was not found.')
  if (template.companyId !== companyId) throw new Error('The selected template does not belong to the selected company.')

  const config = template.templateConfiguration
  const company: Company = {
    id: storedCompany.id,
    name: storedCompany.name,
    shortName: storedCompany.shortName,
    category: storedCompany.category,
    address: storedCompany.address,
    contactDetails: storedCompany.contactDetails,
    gstin: storedCompany.gstin,
    templateKey: storedCompany.templateKey,
    status: storedCompany.status,
    invoiceCount: 0,
    totalBilled: 0,
    advocates: [],
    templates: [],
    createdAt: storedCompany.createdAt,
    updatedAt: storedCompany.updatedAt,
  }
  const advocate: Advocate = {
    id: storedAdvocate.id,
    name: storedAdvocate.name,
    qualification: storedAdvocate.qualification,
    address: storedAdvocate.address,
    phone: storedAdvocate.phone,
    email: storedAdvocate.email,
    panNumber: storedAdvocate.panNumber,
    status: storedAdvocate.status,
    invoiceCount: 0,
    totalBilled: 0,
    pendingAmount: 0,
    amountReceived: 0,
    companies: [],
    createdAt: storedAdvocate.createdAt,
    updatedAt: storedAdvocate.updatedAt,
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
    advocate,
    company,
    totals: { subtotal: totals.subtotal, taxAmount: totals.taxAmount, totalAmount: totals.totalAmount },
  }
}

export function buildSnapshot(state: BrowserDemoState, data: ValidatedInvoice) {
  const settings = state.settings
  const meta = data.metadata
  const config: TemplateConfig = {
    ...data.config,
    ...(typeof meta.invoiceTitle === 'string' && meta.invoiceTitle.trim() ? { title: meta.invoiceTitle.trim() } : {}),
  }
  return buildInvoiceSnapshot({
    advocate: data.advocate,
    company: data.company,
    template: config,
    bank: settings.bank,
    paymentTerms: settings.invoice.defaultPaymentTerms,
    footer: settings.invoice.defaultFooter,
    generatedAt: new Date().toISOString(),
  })
}

function invoiceExistsWithNumber(state: BrowserDemoState, invoiceNumber: string, excludeId = 0): boolean {
  const needle = invoiceNumber.trim().toLowerCase()
  return state.invoices.some((invoice) => invoice.id !== excludeId && invoice.invoiceNumber.toLowerCase() === needle)
}

function dateParts(isoDate: string): { year: number; month: string } {
  const date = new Date(`${isoDate}T00:00:00Z`)
  return { year: date.getUTCFullYear(), month: MONTHS[date.getUTCMonth()] }
}

function sequenceParts(state: BrowserDemoState, advocateId: number, companyId: number, isoDate: string) {
  const advocate = state.advocates.find((item) => item.id === advocateId)
  const company = state.companies.find((item) => item.id === companyId)
  if (!advocate) throw new Error('Selected advocate was not found.')
  if (!company) throw new Error('Selected company was not found.')
  const settings = state.settings
  const { year, month } = dateParts(isoDate)
  const initials = initialsFromName(advocate.name)
  return {
    pattern: settings.numbering.pattern,
    start: settings.numbering.sequenceStart,
    initials,
    companyCode: company.shortName.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || initials,
    year,
    month,
    prefix: `${initials}/${month}`,
  }
}

function findNextNumber(
  state: BrowserDemoState,
  advocateId: number,
  companyId: number,
  isoDate: string,
  excludeId = 0,
): { invoiceNumber: string; sequence: number; prefix: string; year: number; month: string } {
  const parts = sequenceParts(state, advocateId, companyId, isoDate)
  const key = sequenceKey(advocateId, companyId, parts.year, parts.month, parts.prefix)
  const existing = state.sequences[key]
  let sequence = existing !== undefined ? existing : parts.start - 1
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
  } while (invoiceExistsWithNumber(state, candidate, excludeId) && guard < 10000)
  if (guard >= 10000) throw new Error('Unable to allocate a unique invoice number. Check the numbering pattern.')
  return { invoiceNumber: candidate, sequence, prefix: parts.prefix, year: parts.year, month: parts.month }
}

export function previewNextNumber(
  state: BrowserDemoState,
  payload: { advocateId: number; companyId: number; invoiceDate: string },
): { invoiceNumber: string; previewOnly: boolean } {
  const data = asRecord(payload, 'Invoice number request')
  const advocateId = reqId(data.advocateId, 'Advocate')
  const companyId = reqId(data.companyId, 'Company')
  const invoiceDate = reqIsoDate(data.invoiceDate, 'Invoice date')
  return { invoiceNumber: findNextNumber(state, advocateId, companyId, invoiceDate).invoiceNumber, previewOnly: true }
}

function allocateNextNumber(state: BrowserDemoState, advocateId: number, companyId: number, isoDate: string): string {
  const next = findNextNumber(state, advocateId, companyId, isoDate)
  state.sequences[sequenceKey(advocateId, companyId, next.year, next.month, next.prefix)] = next.sequence
  return next.invoiceNumber
}

function validateManualNumber(state: BrowserDemoState, raw: unknown, excludeId = 0): string {
  if (!state.settings.numbering.manualEntryEnabled) {
    throw new Error('Manual invoice number entry is disabled in Settings → Invoice Numbering.')
  }
  const number = reqString(raw, 'Invoice number', 60)
  if (!/^[A-Za-z0-9][A-Za-z0-9/\-_. ]*$/.test(number)) {
    throw new Error('Invoice number may only contain letters, numbers, spaces, /, -, _ and .')
  }
  if (invoiceExistsWithNumber(state, number, excludeId)) {
    throw new Error('This invoice number is already in use. Invoice numbers must be unique.')
  }
  return number
}

function logAudit(
  state: BrowserDemoState,
  invoice: StoredInvoice,
  action: string,
  previousValue: Record<string, unknown> | null,
  newValue: Record<string, unknown> | null,
): InvoiceAuditLog {
  const log: InvoiceAuditLog = {
    id: state.nextIds.audit++,
    invoiceId: invoice.id,
    action,
    previousValue,
    newValue,
    createdAt: new Date().toISOString(),
  }
  invoice.auditLogs.push(log)
  return log
}

function requireInvoice(state: BrowserDemoState, id: number): StoredInvoice {
  const invoice = state.invoices.find((item) => item.id === id)
  if (!invoice) throw new Error('Invoice not found.')
  return invoice
}

function assignItemIds(state: BrowserDemoState, items: InvoiceItem[]): InvoiceItem[] {
  return items.map((item) => ({ ...item, id: state.nextIds.item++ }))
}

function buildStoredInvoice(
  state: BrowserDemoState,
  id: number,
  invoiceNumber: string,
  data: ValidatedInvoice,
  items: InvoiceItem[],
  metadata: InvoiceMetadata,
  now: string,
): StoredInvoice {
  return {
    id,
    invoiceNumber,
    advocateId: data.advocateId,
    companyId: data.companyId,
    templateId: data.templateId,
    invoiceDate: data.invoiceDate,
    billingPeriod: data.billingPeriod,
    referenceNumber: data.referenceNumber,
    subtotal: data.totals.subtotal,
    taxAmount: data.totals.taxAmount,
    totalAmount: data.totals.totalAmount,
    amountReceived: 0,
    documentStatus: 'draft',
    paymentStatus: 'unpaid',
    notes: data.notes,
    metadata,
    snapshot: buildSnapshot(state, { ...data, metadata }),
    isSample: false,
    lastPdfPath: '',
    createdAt: now,
    updatedAt: now,
    items,
    auditLogs: [],
  }
}

function fullInvoice(state: BrowserDemoState, id: number): Invoice {
  const invoice = getInvoice(state, id)
  if (!invoice) throw new Error('Unable to load the invoice.')
  return invoice
}

export function createInvoice(state: BrowserDemoState, payload: InvoicePayload): Invoice {
  const data = validateInvoicePayload(state, payload)
  const raw = asRecord(payload, 'Invoice')
  const autoNumber = Boolean(raw.autoNumber)
  const invoiceNumber = autoNumber
    ? allocateNextNumber(state, data.advocateId, data.companyId, data.invoiceDate)
    : validateManualNumber(state, raw.invoiceNumber)
  const now = new Date().toISOString()
  const id = state.nextIds.invoice++
  const stored = buildStoredInvoice(
    state,
    id,
    invoiceNumber,
    data,
    assignItemIds(state, data.items),
    data.metadata,
    now,
  )
  state.invoices.push(stored)
  logAudit(state, stored, 'created', null, {
    invoiceNumber,
    documentStatus: 'draft',
    totalAmount: data.totals.totalAmount,
    itemCount: stored.items.length,
  })
  return fullInvoice(state, id)
}

export function updateInvoice(state: BrowserDemoState, id: number, payload: InvoicePayload): Invoice {
  const existing = requireInvoice(state, id)
  if (existing.documentStatus === 'cancelled') {
    throw new Error('Cancelled invoices cannot be edited. Duplicate the invoice to create a new draft instead.')
  }
  const data = validateInvoicePayload(state, payload)
  const raw = asRecord(payload, 'Invoice')
  const autoNumber = Boolean(raw.autoNumber)
  const wasFinalized = existing.documentStatus === 'finalized'
  if (existing.amountReceived > 0.005 && data.totals.totalAmount + 0.005 < existing.amountReceived) {
    throw new Error(
      `The revised total cannot be less than the amount already received (₹${existing.amountReceived.toLocaleString('en-IN')}). Mark the invoice unpaid or adjust the receipt first.`,
    )
  }

  let invoiceNumber = existing.invoiceNumber
  if (!autoNumber) invoiceNumber = validateManualNumber(state, raw.invoiceNumber, id)
  const snapshot = buildSnapshot(state, data)
  const now = new Date().toISOString()
  const paymentStatus: PaymentStatus =
    existing.amountReceived <= 0
      ? 'unpaid'
      : existing.amountReceived + 0.005 >= data.totals.totalAmount
        ? 'paid'
        : 'partially_paid'

  const previousValue = {
    invoiceNumber: existing.invoiceNumber,
    advocateId: existing.advocateId,
    companyId: existing.companyId,
    totalAmount: existing.totalAmount,
    itemCount: existing.items.length,
    documentStatus: existing.documentStatus,
    amountReceived: existing.amountReceived,
    paymentStatus: existing.paymentStatus,
  }
  existing.invoiceNumber = invoiceNumber
  existing.advocateId = data.advocateId
  existing.companyId = data.companyId
  existing.templateId = data.templateId
  existing.invoiceDate = data.invoiceDate
  existing.billingPeriod = data.billingPeriod
  existing.referenceNumber = data.referenceNumber
  existing.subtotal = data.totals.subtotal
  existing.taxAmount = data.totals.taxAmount
  existing.totalAmount = data.totals.totalAmount
  existing.paymentStatus = paymentStatus
  existing.notes = data.notes
  existing.metadata = data.metadata
  existing.snapshot = snapshot
  existing.updatedAt = now
  existing.items = assignItemIds(state, data.items)
  logAudit(state, existing, wasFinalized ? 'revised' : 'updated', previousValue, {
    invoiceNumber,
    advocateId: data.advocateId,
    companyId: data.companyId,
    totalAmount: data.totals.totalAmount,
    itemCount: data.items.length,
    documentStatus: existing.documentStatus,
    amountReceived: existing.amountReceived,
    paymentStatus,
  })
  return fullInvoice(state, id)
}

export function duplicateInvoice(state: BrowserDemoState, id: number): Invoice {
  const original = requireInvoice(state, id)
  const localToday = todayIso()
  const invoiceNumber = allocateNextNumber(state, original.advocateId, original.companyId, localToday)
  const validated = validateInvoicePayload(state, {
    advocateId: original.advocateId,
    companyId: original.companyId,
    templateId: original.templateId,
    invoiceNumber: '',
    autoNumber: true,
    invoiceDate: localToday,
    billingPeriod: original.billingPeriod,
    referenceNumber: original.referenceNumber,
    notes: original.notes,
    metadata: { ...original.metadata, sample: false },
    items: original.items.map((item) => ({ ...item, extraFields: { ...item.extraFields } })),
  })
  const metadata: InvoiceMetadata = { ...validated.metadata, sample: false }
  const now = new Date().toISOString()
  const newId = state.nextIds.invoice++
  const stored = buildStoredInvoice(
    state,
    newId,
    invoiceNumber,
    validated,
    assignItemIds(state, validated.items),
    metadata,
    now,
  )
  state.invoices.push(stored)
  logAudit(state, stored, 'duplicated', null, {
    sourceInvoiceId: original.id,
    sourceInvoiceNumber: original.invoiceNumber,
    invoiceNumber,
    documentStatus: 'draft',
  })
  return fullInvoice(state, newId)
}

export function finalizeInvoice(state: BrowserDemoState, id: number): Invoice {
  const invoice = requireInvoice(state, id)
  if (invoice.documentStatus !== 'draft') throw new Error('Only draft invoices can be finalized.')
  invoice.documentStatus = 'finalized'
  invoice.updatedAt = new Date().toISOString()
  logAudit(
    state,
    invoice,
    'finalized',
    { documentStatus: 'draft' },
    { documentStatus: 'finalized', invoiceNumber: invoice.invoiceNumber, totalAmount: invoice.totalAmount },
  )
  return fullInvoice(state, id)
}

export function cancelInvoice(state: BrowserDemoState, id: number, reason?: string): Invoice {
  const invoice = requireInvoice(state, id)
  if (invoice.documentStatus === 'cancelled') throw new Error('This invoice is already cancelled.')
  const note = optString(reason, 'Cancellation reason', 500)
  const previousStatus = invoice.documentStatus
  invoice.documentStatus = 'cancelled'
  invoice.updatedAt = new Date().toISOString()
  logAudit(
    state,
    invoice,
    'cancelled',
    { documentStatus: previousStatus },
    { documentStatus: 'cancelled', reason: note || 'No reason provided' },
  )
  return fullInvoice(state, id)
}

function requirePaymentEligible(invoice: StoredInvoice): void {
  if (invoice.documentStatus === 'draft') throw new Error('Finalize the invoice before recording payments.')
  if (invoice.documentStatus === 'cancelled') throw new Error('Payments cannot be changed on a cancelled invoice.')
}

function paymentAudit(
  state: BrowserDemoState,
  invoice: StoredInvoice,
  action: string,
  previous: { amountReceived: number; paymentStatus: PaymentStatus },
  next: { amountReceived: number; paymentStatus: PaymentStatus },
  extra?: Record<string, unknown>,
): void {
  logAudit(state, invoice, action, previous, { ...next, ...(extra ?? {}) })
}

export function recordPayment(state: BrowserDemoState, id: number, payload: PaymentPayload): Invoice {
  const invoice = requireInvoice(state, id)
  requirePaymentEligible(invoice)
  const data = asRecord(payload, 'Payment')
  const amount = reqNumber(data.amount, 'Payment amount', { min: 0.01 })
  const note = optString(data.note, 'Payment note', 500)
  const remaining = round2(invoice.totalAmount - invoice.amountReceived)
  if (remaining <= 0) throw new Error('This invoice is already fully paid.')
  if (amount > remaining + 0.005) {
    throw new Error(`Payment exceeds the outstanding balance of ₹${remaining.toLocaleString('en-IN')}.`)
  }
  const newReceived = Math.min(invoice.totalAmount, round2(invoice.amountReceived + amount))
  const newStatus: PaymentStatus =
    newReceived + 0.005 >= invoice.totalAmount ? 'paid' : newReceived <= 0 ? 'unpaid' : 'partially_paid'
  const previous = { amountReceived: invoice.amountReceived, paymentStatus: invoice.paymentStatus }
  invoice.amountReceived = newReceived
  invoice.paymentStatus = newStatus
  invoice.updatedAt = new Date().toISOString()
  paymentAudit(
    state,
    invoice,
    'payment_recorded',
    previous,
    { amountReceived: newReceived, paymentStatus: newStatus },
    { paymentAmount: round2(amount), note: note || undefined },
  )
  return fullInvoice(state, id)
}

export function markInvoicePaid(state: BrowserDemoState, id: number): Invoice {
  const invoice = requireInvoice(state, id)
  requirePaymentEligible(invoice)
  if (invoice.paymentStatus === 'paid' && invoice.amountReceived === invoice.totalAmount) return fullInvoice(state, id)
  const previous = { amountReceived: invoice.amountReceived, paymentStatus: invoice.paymentStatus }
  invoice.amountReceived = invoice.totalAmount
  invoice.paymentStatus = 'paid'
  invoice.updatedAt = new Date().toISOString()
  paymentAudit(
    state,
    invoice,
    'marked_paid',
    previous,
    { amountReceived: invoice.totalAmount, paymentStatus: 'paid' },
  )
  return fullInvoice(state, id)
}

export function markInvoiceUnpaid(state: BrowserDemoState, id: number): Invoice {
  const invoice = requireInvoice(state, id)
  requirePaymentEligible(invoice)
  if (invoice.amountReceived === 0 && invoice.paymentStatus === 'unpaid') return fullInvoice(state, id)
  const previous = { amountReceived: invoice.amountReceived, paymentStatus: invoice.paymentStatus }
  invoice.amountReceived = 0
  invoice.paymentStatus = 'unpaid'
  invoice.updatedAt = new Date().toISOString()
  paymentAudit(state, invoice, 'marked_unpaid', previous, { amountReceived: 0, paymentStatus: 'unpaid' })
  return fullInvoice(state, id)
}

export function recordPdfExport(state: BrowserDemoState, id: number, pdfPath: string): void {
  const invoice = requireInvoice(state, id)
  invoice.lastPdfPath = pdfPath
  logAudit(state, invoice, 'pdf_exported', null, { path: pdfPath })
}
