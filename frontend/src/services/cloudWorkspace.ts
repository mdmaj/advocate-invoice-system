import type {
  AppSettings,
  BankSettings,
  Expense,
  ExpenseStatus,
  GeneralSettings,
  Invoice,
  InvoiceAuditLog,
  InvoiceItem,
  InvoiceMetadata,
  InvoicePdfArtifact,
  InvoiceSettings,
  InvoiceSnapshot,
  InvoiceTemplate,
  NumberingSettings,
  PaymentStatus,
  SecuritySettings,
  TemplateConfig,
} from '@advocatedesk/shared'
import {
  BROWSER_DEMO_SCHEMA,
  BROWSER_DEMO_VERSION,
  sequenceKey,
  type BrowserDemoState,
  type StoredAdvocate,
  type StoredCompany,
  type StoredInvoice,
} from './browserDemo/state'
import type { SupabaseRestClient } from './supabaseClient'

export const CLOUD_WORKSPACE_ID = 'advocatedesk'

const DEFAULT_SETTINGS: AppSettings = {
  general: {
    applicationName: 'AdvocateDesk',
    businessName: 'AdvocateDesk',
    tagline: 'Advocate Invoice Management',
    currency: 'INR',
    dateFormat: 'DD/MM/YYYY',
  },
  numbering: {
    pattern: '{advocate}/{month}/{seq:2}/{year}',
    manualEntryEnabled: true,
    sequenceStart: 1,
  },
  invoice: {
    defaultTaxMode: 'none',
    defaultTaxRate: 0,
    defaultPaymentTerms: 'Payment due within 15 days from the date of invoice.',
    defaultFooter: 'This is a computer-generated invoice.',
    defaultNotes: '',
  },
  bank: {
    accountHolder: 'AdvocateDesk',
    accountNumber: '',
    bankName: '',
    ifsc: '',
    branch: '',
  },
  security: {
    lockEnabled: false,
    hasPin: false,
  },
}

type Row = Record<string, unknown>

function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? fallback : String(value)
}

function bool(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true'
}

function record(value: unknown): Row {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Row
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Row
    } catch {
      // Ignore malformed JSON and fall back to an empty object.
    }
  }
  return {}
}

function recordOrNull(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null
  return record(value)
}

function asDocumentStatus(value: unknown): Invoice['documentStatus'] {
  return value === 'finalized' || value === 'cancelled' || value === 'draft' ? value : 'draft'
}

function asPaymentStatus(value: unknown): PaymentStatus {
  return value === 'paid' || value === 'partially_paid' || value === 'unpaid' ? value : 'unpaid'
}

function asExpenseStatus(value: unknown): ExpenseStatus {
  return value === 'cancelled' ? 'cancelled' : 'active'
}

interface AdvocateRow extends Row {
  id: unknown
  name: unknown
  qualification: unknown
  address: unknown
  phone: unknown
  email: unknown
  pan_number: unknown
  status: unknown
  created_at: unknown
  updated_at: unknown
}

interface CompanyRow extends Row {
  id: unknown
  name: unknown
  short_name: unknown
  category: unknown
  address: unknown
  contact_details: unknown
  gstin: unknown
  template_key: unknown
  status: unknown
  created_at: unknown
  updated_at: unknown
}

interface AdvocateCompanyRow extends Row {
  advocate_id: unknown
  company_id: unknown
}

interface TemplateRow extends Row {
  id: unknown
  company_id: unknown
  template_name: unknown
  template_configuration: unknown
  is_default: unknown
  created_at: unknown
  updated_at: unknown
}

interface InvoiceRow extends Row {
  id: unknown
  invoice_number: unknown
  advocate_id: unknown
  company_id: unknown
  template_id: unknown
  invoice_date: unknown
  billing_period: unknown
  reference_number: unknown
  subtotal: unknown
  tax_amount: unknown
  total_amount: unknown
  amount_received: unknown
  document_status: unknown
  payment_status: unknown
  notes: unknown
  metadata: unknown
  snapshot_json: unknown
  is_sample: unknown
  created_at: unknown
  updated_at: unknown
}

interface InvoiceItemRow extends Row {
  id: unknown
  invoice_id: unknown
  position: unknown
  serial_number: unknown
  borrower_name: unknown
  loan_number: unknown
  case_number: unknown
  order_date: unknown
  location: unknown
  description: unknown
  quantity: unknown
  rate: unknown
  amount: unknown
  extra_fields: unknown
}

interface AuditRow extends Row {
  id: unknown
  invoice_id: unknown
  action: unknown
  previous_value: unknown
  new_value: unknown
  created_at: unknown
}

interface SequenceRow extends Row {
  advocate_id: unknown
  company_id: unknown
  year: unknown
  month: unknown
  prefix: unknown
  current_sequence: unknown
}

interface ExpenseRow extends Row {
  id: unknown
  title: unknown
  category: unknown
  expense_date: unknown
  amount: unknown
  payment_method: unknown
  description: unknown
  advocate_id: unknown
  status: unknown
  created_at: unknown
  updated_at: unknown
}

interface SettingRow extends Row {
  key: unknown
  value: unknown
}

interface ArtifactRow extends Row {
  id: unknown
  invoice_id: unknown
  bucket_id: unknown
  storage_path: unknown
  sha256: unknown
  size_bytes: unknown
  page_count: unknown
  kind: unknown
  exported_at: unknown
  created_at: unknown
  source: unknown
}

function pickSection<T extends object>(defaults: T, value: Row | undefined): T {
  return { ...defaults, ...(value ?? {}) } as T
}

export function cloudSettingsFromRows(rows: SettingRow[]): AppSettings {
  const byKey = new Map<string, Row>()
  for (const row of rows) {
    const key = str(row.key)
    if (key) byKey.set(key, record(row.value))
  }
  const security: SecuritySettings = { lockEnabled: false, hasPin: false }
  return {
    general: pickSection<GeneralSettings>(DEFAULT_SETTINGS.general, byKey.get('general')),
    numbering: pickSection<NumberingSettings>(DEFAULT_SETTINGS.numbering, byKey.get('numbering')),
    invoice: pickSection<InvoiceSettings>(DEFAULT_SETTINGS.invoice, byKey.get('invoice')),
    bank: pickSection<BankSettings>(DEFAULT_SETTINGS.bank, byKey.get('bank')),
    security,
  }
}

export function mapCloudRowsToState(rows: {
  advocates: AdvocateRow[]
  companies: CompanyRow[]
  advocateCompanies: AdvocateCompanyRow[]
  templates: TemplateRow[]
  invoices: InvoiceRow[]
  items: InvoiceItemRow[]
  audits: AuditRow[]
  sequences: SequenceRow[]
  expenses: ExpenseRow[]
  settings: SettingRow[]
  artifacts?: ArtifactRow[]
}): BrowserDemoState {
  const advocateIdsByCompany = new Map<number, number[]>()
  for (const link of rows.advocateCompanies) {
    const companyId = num(link.company_id)
    const advocateId = num(link.advocate_id)
    const list = advocateIdsByCompany.get(companyId) ?? []
    if (!list.includes(advocateId)) list.push(advocateId)
    advocateIdsByCompany.set(companyId, list)
  }

  const itemIdsByInvoice = new Map<number, InvoiceItemRow[]>()
  for (const item of rows.items) {
    const invoiceId = num(item.invoice_id)
    const list = itemIdsByInvoice.get(invoiceId) ?? []
    list.push(item)
    itemIdsByInvoice.set(invoiceId, list)
  }

  const auditsByInvoice = new Map<number, InvoiceAuditLog[]>()
  for (const audit of rows.audits) {
    const invoiceId = num(audit.invoice_id)
    const list = auditsByInvoice.get(invoiceId) ?? []
    list.push({
      id: num(audit.id),
      invoiceId,
      action: str(audit.action),
      previousValue: recordOrNull(audit.previous_value),
      newValue: recordOrNull(audit.new_value),
      createdAt: str(audit.created_at),
    })
    auditsByInvoice.set(invoiceId, list)
  }

  const artifactsByInvoice = new Map<number, InvoicePdfArtifact[]>()
  for (const artifact of rows.artifacts ?? []) {
    const invoiceId = num(artifact.invoice_id)
    const list = artifactsByInvoice.get(invoiceId) ?? []
    list.push({
      id: num(artifact.id),
      invoiceId,
      bucketId: str(artifact.bucket_id, 'invoice-pdfs') || 'invoice-pdfs',
      storagePath: str(artifact.storage_path),
      sha256: str(artifact.sha256),
      sizeBytes: num(artifact.size_bytes),
      pageCount:
        artifact.page_count === null || artifact.page_count === undefined
          ? null
          : num(artifact.page_count),
      kind: artifact.kind === 'historical_export' ? 'historical_export' : 'current_generated',
      exportedAt: typeof artifact.exported_at === 'string' ? artifact.exported_at : null,
      createdAt: str(artifact.created_at),
      source: artifact.source === 'legacy_migration' ? 'legacy_migration' : 'app',
    })
    artifactsByInvoice.set(invoiceId, list)
  }
  for (const list of artifactsByInvoice.values()) {
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
  }

  const advocates: StoredAdvocate[] = rows.advocates.map((row) => ({
    id: num(row.id),
    name: str(row.name),
    qualification: str(row.qualification),
    address: str(row.address),
    phone: str(row.phone),
    email: str(row.email),
    panNumber: str(row.pan_number),
    status: row.status === 'inactive' ? 'inactive' : 'active',
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  }))

  const companies: StoredCompany[] = rows.companies.map((row) => {
    const id = num(row.id)
    return {
      id,
      name: str(row.name),
      shortName: str(row.short_name),
      category: str(row.category),
      address: str(row.address),
      contactDetails: str(row.contact_details),
      gstin: str(row.gstin),
      templateKey: str(row.template_key, 'standard') || 'standard',
      status: row.status === 'inactive' ? 'inactive' : 'active',
      advocateIds: (advocateIdsByCompany.get(id) ?? []).slice().sort((a, b) => a - b),
      createdAt: str(row.created_at),
      updatedAt: str(row.updated_at),
    }
  })

  const templates: InvoiceTemplate[] = rows.templates.map((row) => ({
    id: num(row.id),
    companyId: num(row.company_id),
    templateName: str(row.template_name),
    templateConfiguration: record(row.template_configuration) as unknown as TemplateConfig,
    isDefault: bool(row.is_default),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  }))

  const invoices: StoredInvoice[] = rows.invoices.map((row) => {
    const id = num(row.id)
    const items: InvoiceItem[] = (itemIdsByInvoice.get(id) ?? [])
      .slice()
      .sort((a, b) => num(a.position) - num(b.position) || num(a.id) - num(b.id))
      .map((item) => ({
        id: num(item.id),
        position: num(item.position, 1),
        serialNumber: num(item.serial_number, 1),
        borrowerName: str(item.borrower_name),
        loanNumber: str(item.loan_number),
        caseNumber: str(item.case_number),
        orderDate: str(item.order_date),
        location: str(item.location),
        description: str(item.description),
        quantity: num(item.quantity, 1),
        rate: num(item.rate),
        amount: num(item.amount),
        extraFields: record(item.extra_fields) as Record<string, string | number>,
      }))
    const artifacts = artifactsByInvoice.get(id) ?? []
    return {
      id,
      invoiceNumber: str(row.invoice_number),
      advocateId: num(row.advocate_id),
      companyId: num(row.company_id),
      templateId: num(row.template_id),
      invoiceDate: str(row.invoice_date),
      billingPeriod: str(row.billing_period),
      referenceNumber: str(row.reference_number),
      subtotal: num(row.subtotal),
      taxAmount: num(row.tax_amount),
      totalAmount: num(row.total_amount),
      amountReceived: num(row.amount_received),
      documentStatus: asDocumentStatus(row.document_status),
      paymentStatus: asPaymentStatus(row.payment_status),
      notes: str(row.notes),
      metadata: record(row.metadata) as unknown as InvoiceMetadata,
      snapshot: record(row.snapshot_json) as unknown as InvoiceSnapshot,
      isSample: bool(row.is_sample),
      lastPdfPath: artifacts[0]?.storagePath ?? '',
      createdAt: str(row.created_at),
      updatedAt: str(row.updated_at),
      items,
      auditLogs: auditsByInvoice.get(id) ?? [],
      pdfArtifacts: artifacts,
    }
  })

  const sequences: Record<string, number> = {}
  for (const row of rows.sequences) {
    const advocateId = num(row.advocate_id)
    const companyId = num(row.company_id)
    const year = num(row.year)
    const month = str(row.month)
    const prefix = str(row.prefix)
    sequences[sequenceKey(advocateId, companyId, year, month, prefix)] = num(row.current_sequence)
  }

  const expenses: Expense[] = rows.expenses.map((row) => ({
    id: num(row.id),
    title: str(row.title),
    category: str(row.category),
    expenseDate: str(row.expense_date),
    amount: num(row.amount),
    paymentMethod: str(row.payment_method),
    description: str(row.description),
    advocateId: row.advocate_id === null || row.advocate_id === undefined ? null : num(row.advocate_id),
    advocateName: '',
    status: asExpenseStatus(row.status),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  }))

  const settings = cloudSettingsFromRows(rows.settings)

  const maxOf = <T,>(list: T[], pick: (item: T) => number): number =>
    list.reduce((max, item) => Math.max(max, pick(item)), 0)

  return {
    schema: BROWSER_DEMO_SCHEMA,
    version: BROWSER_DEMO_VERSION,
    nextIds: {
      advocate: maxOf(advocates, (item) => item.id) + 1,
      company: maxOf(companies, (item) => item.id) + 1,
      template: maxOf(templates, (item) => item.id) + 1,
      invoice: maxOf(invoices, (item) => item.id) + 1,
      item: maxOf(rows.items, (item) => num(item.id)) + 1,
      audit: maxOf(rows.audits, (item) => num(item.id)) + 1,
      expense: maxOf(expenses, (item) => item.id) + 1,
    },
    advocates,
    companies,
    templates,
    invoices,
    sequences,
    expenses,
    settings,
  }
}

export async function fetchCloudState(client: SupabaseRestClient): Promise<BrowserDemoState> {
  const [
    advocates,
    companies,
    advocateCompanies,
    templates,
    invoices,
    items,
    audits,
    sequences,
    expenses,
    settings,
    artifacts,
  ] = await Promise.all([
    client.selectAll<AdvocateRow>('advocates', 'id'),
    client.selectAll<CompanyRow>('companies', 'id'),
    client.selectAll<AdvocateCompanyRow>('advocate_companies', 'id'),
    client.selectAll<TemplateRow>('invoice_templates', 'id'),
    client.selectAll<InvoiceRow>('invoices', 'id'),
    client.selectAll<InvoiceItemRow>('invoice_items', 'id'),
    client.selectAll<AuditRow>('invoice_audit_logs', 'id'),
    client.selectAll<SequenceRow>('invoice_sequences', 'id'),
    client.selectAll<ExpenseRow>('expenses', 'id'),
    client.selectAll<SettingRow>('settings', 'key'),
    client.selectAll<ArtifactRow>('invoice_pdf_artifacts', 'id'),
  ])
  return mapCloudRowsToState({
    advocates,
    companies,
    advocateCompanies,
    templates,
    invoices,
    items,
    audits,
    sequences,
    expenses,
    settings,
    artifacts,
  })
}

const CACHE_TTL_MS = 1500

/**
 * In-memory cloud workspace snapshot cache (never localStorage). Each load
 * reads only from Supabase with a live Firebase ID token; writes invalidate the
 * cache and force a fresh read before returning the saved entity.
 */
export class CloudWorkspace {
  private readonly client: SupabaseRestClient
  private cached: BrowserDemoState | null = null
  private cachedAt = 0
  private inflight: Promise<BrowserDemoState> | null = null
  private version = 0

  constructor(client: SupabaseRestClient) {
    this.client = client
  }

  getClient(): SupabaseRestClient {
    return this.client
  }

  getState(options: { fresh?: boolean } = {}): Promise<BrowserDemoState> {
    if (options.fresh) {
      this.cached = null
      this.cachedAt = 0
      this.version += 1
      this.inflight = null
    } else if (this.cached && Date.now() - this.cachedAt < CACHE_TTL_MS) {
      return Promise.resolve(this.cached)
    }
    if (!this.inflight) {
      const version = this.version
      const promise = fetchCloudState(this.client)
        .then((state) => {
          if (version === this.version) {
            this.cached = state
            this.cachedAt = Date.now()
          }
          return state
        })
        .finally(() => {
          if (this.inflight === promise) this.inflight = null
        })
      this.inflight = promise
    }
    return this.inflight
  }

  invalidate(): void {
    this.cached = null
    this.cachedAt = 0
    this.version += 1
    this.inflight = null
  }
}
