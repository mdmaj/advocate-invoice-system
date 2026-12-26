export type EntityStatus = 'active' | 'inactive'
export type DocumentStatus = 'draft' | 'finalized' | 'cancelled'
export type PaymentStatus = 'unpaid' | 'partially_paid' | 'paid'
export type TaxMode = 'none' | 'cgst_sgst' | 'igst'
export type InvoiceDocumentType = 'tax' | 'reimbursement'
export type ExpenseStatus = 'active' | 'cancelled'

export type TemplateFormat = 'classic' | 'home-credit' | 'indusind'

export type TemplateVariant =
  | 'acre'
  | 'aditya-birla'
  | 'au-bank'
  | 'home-credit'
  | 'indusind'
  | 'standard'

export type ItemFieldKey =
  | 'borrowerName'
  | 'loanNumber'
  | 'orderDate'
  | 'dateType'
  | 'caseNumber'
  | 'location'
  | 'region'
  | 'branch'
  | 'product'
  | 'serviceType'
  | 'stampDuty'
  | 'payoutGrid'
  | 'campCharges'
  | 'miscExpenses'
  | 'courtFee'

export interface ServicePreset {
  label: string
  description: string
  defaultRate?: number
  extraFields?: Record<string, string | number>
}

export interface IdentityConflict {
  sourceAdvocateName: string
  message: string
}

export interface TemplateConfig {
  format: TemplateFormat
  variant: TemplateVariant
  documentType?: InvoiceDocumentType
  label: string
  description: string
  title: string
  descriptionLabel: string
  itemFields: ItemFieldKey[]
  defaultDescription: string
  defaultRate: number
  defaultQuantity: number
  rateLabel: string
  quantityLabel: string
  defaultTaxMode: TaxMode
  servicePresets: ServicePreset[]
  requiresBillingPeriod?: boolean
  identityConflict?: IdentityConflict
  notes?: string[]
}

export interface Advocate {
  id: number
  name: string
  qualification: string
  address: string
  phone: string
  email: string
  panNumber: string
  status: EntityStatus
  invoiceCount: number
  totalBilled: number
  pendingAmount: number
  amountReceived: number
  companies: LinkedCompany[]
  createdAt: string
  updatedAt: string
}

export interface LinkedCompany {
  id: number
  name: string
  shortName: string
  category: string
}

export interface LinkedAdvocate {
  id: number
  name: string
  qualification: string
}

export interface InvoiceTemplate {
  id: number
  companyId: number
  templateName: string
  templateConfiguration: TemplateConfig
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export interface Company {
  id: number
  name: string
  shortName: string
  category: string
  address: string
  contactDetails: string
  gstin: string
  templateKey: string
  status: EntityStatus
  invoiceCount: number
  totalBilled: number
  advocates: LinkedAdvocate[]
  templates: InvoiceTemplate[]
  createdAt: string
  updatedAt: string
}

export interface AdvocatePayload {
  name: string
  qualification: string
  address: string
  phone: string
  email: string
  panNumber: string
}

export interface CompanyPayload {
  name: string
  shortName: string
  category: string
  address: string
  contactDetails: string
  gstin: string
  advocateIds: number[]
  templateKey?: string
}

export interface InvoiceItem {
  id?: number
  position: number
  serialNumber: number
  borrowerName: string
  loanNumber: string
  caseNumber: string
  orderDate: string
  location: string
  description: string
  quantity: number
  rate: number
  amount: number
  extraFields: Record<string, string | number>
}

export interface InvoiceItemInput {
  position?: number
  borrowerName?: string
  loanNumber?: string
  caseNumber?: string
  orderDate?: string
  location?: string
  description?: string
  quantity?: number
  rate?: number
  extraFields?: Record<string, string | number>
}

export interface InvoiceMetadata {
  taxMode?: TaxMode
  taxRate?: number
  subject?: string
  body?: string
  rcmStatus?: string
  serviceTaxNo?: string
  sacCode?: string
  gstNumber?: string
  reverseCharge?: string
  identityConflictConfirmed?: boolean
  invoiceTitle?: string
  sample?: boolean
  [key: string]: unknown
}

export interface InvoiceSnapshot {
  advocate: {
    name: string
    qualification: string
    address: string
    phone: string
    email: string
    panNumber: string
  }
  company: {
    name: string
    shortName: string
    address: string
    contactDetails: string
    gstin: string
  }
  template: TemplateConfig
  bank: BankSettings
  paymentTerms: string
  footer: string
  generatedAt: string
}

export interface Invoice {
  id: number
  invoiceNumber: string
  advocateId: number
  companyId: number
  templateId: number
  invoiceDate: string
  billingPeriod: string
  referenceNumber: string
  subtotal: number
  taxAmount: number
  totalAmount: number
  amountReceived: number
  documentStatus: DocumentStatus
  paymentStatus: PaymentStatus
  notes: string
  metadata: InvoiceMetadata
  snapshot: InvoiceSnapshot
  isSample: boolean
  lastPdfPath: string
  createdAt: string
  updatedAt: string
  advocateName: string
  advocateQualification: string
  companyName: string
  companyShortName: string
  templateName: string
  templateConfiguration: TemplateConfig
  itemCount: number
  items: InvoiceItem[]
  auditLogs: InvoiceAuditLog[]
  /** Cloud-only private Storage PDF metadata; absent in Electron SQLite and Browser Demo. */
  pdfArtifacts?: InvoicePdfArtifact[]
}

export interface InvoicePdfArtifact {
  id: number
  invoiceId: number
  bucketId: string
  storagePath: string
  sha256: string
  sizeBytes: number
  pageCount: number | null
  kind: 'historical_export' | 'current_generated'
  exportedAt: string | null
  createdAt: string
  source: 'app' | 'legacy_migration'
}

export interface InvoiceAuditLog {
  id: number
  invoiceId: number
  action: string
  previousValue: Record<string, unknown> | null
  newValue: Record<string, unknown> | null
  createdAt: string
}

export interface InvoicePayload {
  advocateId: number
  companyId: number
  templateId: number
  invoiceNumber: string
  autoNumber: boolean
  invoiceDate: string
  billingPeriod?: string
  referenceNumber?: string
  notes?: string
  metadata?: InvoiceMetadata
  items: InvoiceItemInput[]
}

export interface InvoiceFilters {
  search?: string
  advocateId?: number | null
  companyId?: number | null
  documentStatus?: DocumentStatus | 'all'
  paymentStatus?: PaymentStatus | 'all'
  startDate?: string
  endDate?: string
  sort?: 'newest' | 'oldest' | 'amount_desc' | 'amount_asc'
}

export interface PaymentPayload {
  amount: number
  note?: string
}

export interface Expense {
  id: number
  title: string
  category: string
  expenseDate: string
  amount: number
  paymentMethod: string
  description: string
  advocateId: number | null
  advocateName: string
  status: ExpenseStatus
  createdAt: string
  updatedAt: string
}

export interface ExpensePayload {
  title: string
  category: string
  expenseDate: string
  amount: number
  paymentMethod: string
  description: string
  advocateId: number | null
}

export interface ExpenseFilters {
  search?: string
  category?: string
  advocateId?: number | null
  startDate?: string
  endDate?: string
  status?: ExpenseStatus | 'all'
}

export interface ExpenseSummary {
  total: number
  thisMonth: number
  count: number
  byCategory: { category: string; amount: number; count: number }[]
}

export interface ExpenseListResult {
  expenses: Expense[]
  summary: ExpenseSummary
}

export interface DashboardStats {
  totalAdvocates: number
  activeAdvocates: number
  totalCompanies: number
  activeCompanies: number
  totalInvoices: number
  totalBilled: number
  amountReceived: number
  pendingAmount: number
  draftInvoices: number
  finalizedInvoices: number
  paidInvoices: number
  partialInvoices: number
  unpaidInvoices: number
}

export interface AdvocateSummary {
  id: number
  name: string
  qualification: string
  initials: string
  invoiceCount: number
  totalBilled: number
  amountReceived: number
  pendingAmount: number
}

export interface MonthlyBilling {
  month: string
  label: string
  billed: number
  received: number
  count: number
}

export interface DashboardData {
  stats: DashboardStats
  recentInvoices: Invoice[]
  advocateSummaries: AdvocateSummary[]
  companySummaries: {
    id: number
    name: string
    shortName: string
    invoiceCount: number
    totalBilled: number
  }[]
  monthlyBilling: MonthlyBilling[]
}

export type ReportType =
  | 'advocate-billing'
  | 'company-billing'
  | 'monthly'
  | 'yearly'
  | 'paid-invoices'
  | 'pending-invoices'
  | 'expenses'
  | 'total-revenue'

export interface ReportFilters {
  startDate?: string
  endDate?: string
  advocateId?: number | null
  companyId?: number | null
  paymentStatus?: PaymentStatus | 'all'
}

export interface ReportColumn {
  key: string
  label: string
  align?: 'left' | 'right' | 'center'
  format?: 'currency' | 'date' | 'text' | 'number'
}

export interface ReportResult {
  type: ReportType
  title: string
  generatedAt: string
  filters: ReportFilters
  summary: { label: string; value: string; tone?: 'default' | 'positive' | 'warning' | 'danger' }[]
  columns: ReportColumn[]
  rows: Record<string, string | number>[]
  totals: Record<string, number>
  notes: string[]
}

export interface BankSettings {
  accountHolder: string
  accountNumber: string
  bankName: string
  ifsc: string
  branch: string
}

export interface GeneralSettings {
  applicationName: string
  businessName: string
  tagline: string
  currency: string
  dateFormat: string
}

export interface NumberingSettings {
  pattern: string
  manualEntryEnabled: boolean
  sequenceStart: number
}

export interface InvoiceSettings {
  defaultTaxMode: TaxMode
  defaultTaxRate: number
  defaultPaymentTerms: string
  defaultFooter: string
  defaultNotes: string
}

export interface SecuritySettings {
  lockEnabled: boolean
  hasPin: boolean
}

export interface AppSettings {
  general: GeneralSettings
  numbering: NumberingSettings
  invoice: InvoiceSettings
  bank: BankSettings
  security: SecuritySettings
}

export interface AppInfo {
  version: string
  dataDirectory: string
  databasePath: string
  pdfDirectory: string
  electronVersion: string
  isDesktop: boolean
}

export interface AuthStatus {
  lockEnabled: boolean
  hasPin: boolean
  locked: boolean
}

export interface CompanyTemplateOption {
  key: string
  label: string
  description: string
  format: TemplateFormat
  variant: TemplateVariant
}

export interface NextNumberPreview {
  invoiceNumber: string
  previewOnly: boolean
}
