import type {
  BankSettings,
  DocumentStatus,
  EntityStatus,
  ExpenseStatus,
  GeneralSettings,
  InvoiceMetadata,
  InvoiceSettings,
  InvoiceSnapshot,
  NumberingSettings,
  PaymentStatus,
  TemplateConfig,
} from './types/index.js'

/**
 * Shared Firestore workspace identifiers and document contracts.
 *
 * SQLite remains the primary operational database. These types describe the
 * read-only Phase 5A cloud schema; synchronization is not implemented yet.
 * Local-only data (PIN hashes/salts, lock state, local backup/PDF paths, PDF
 * binaries, and local filesystem paths) must never be stored in these
 * documents.
 */

export const FIRESTORE_WORKSPACES_COLLECTION = 'workspaces'
export const FIRESTORE_WORKSPACE_ID = 'advocatedesk'
export const FIRESTORE_WORKSPACE_PATH = `${FIRESTORE_WORKSPACES_COLLECTION}/${FIRESTORE_WORKSPACE_ID}`

export const FIRESTORE_COLLECTIONS = {
  members: 'members',
  settings: 'settings',
  advocates: 'advocates',
  companies: 'companies',
  advocateCompanies: 'advocateCompanies',
  invoiceTemplates: 'invoiceTemplates',
  invoices: 'invoices',
  expenses: 'expenses',
  invoiceSequences: 'invoiceSequences',
} as const

export const FIRESTORE_INVOICE_SUBCOLLECTIONS = {
  items: 'items',
  auditLogs: 'auditLogs',
} as const

export const FIRESTORE_SETTINGS_SECTIONS = ['general', 'numbering', 'invoice', 'bank'] as const

export type FirestoreWorkspaceRole = 'owner' | 'member'
export type FirestoreSettingsSection = (typeof FIRESTORE_SETTINGS_SECTIONS)[number]

/**
 * Structural timestamp contract matching the Firestore Web SDK Timestamp
 * without adding a Firebase dependency to the shared workspace package.
 */
export interface FirestoreTimestamp {
  readonly seconds: number
  readonly nanoseconds: number
  toDate(): Date
}

export interface FirestoreWorkspaceDocument {
  schemaVersion: number
  name: string
  createdAt: FirestoreTimestamp
  updatedAt: FirestoreTimestamp
}

export interface FirestoreWorkspaceMemberDocument {
  uid: string
  role: FirestoreWorkspaceRole
  active: boolean
  addedAt: FirestoreTimestamp
}

export interface FirestoreGeneralSettingsDocument extends GeneralSettings {
  updatedAt: FirestoreTimestamp
}

export interface FirestoreNumberingSettingsDocument extends NumberingSettings {
  updatedAt: FirestoreTimestamp
}

export interface FirestoreInvoiceSettingsDocument extends InvoiceSettings {
  updatedAt: FirestoreTimestamp
}

export interface FirestoreBankSettingsDocument extends BankSettings {
  updatedAt: FirestoreTimestamp
}

export type FirestoreSettingsDocument =
  | FirestoreGeneralSettingsDocument
  | FirestoreNumberingSettingsDocument
  | FirestoreInvoiceSettingsDocument
  | FirestoreBankSettingsDocument

export interface FirestoreAdvocateDocument {
  name: string
  qualification: string
  address: string
  phone: string
  email: string
  panNumber: string
  status: EntityStatus
  createdAt: FirestoreTimestamp
  updatedAt: FirestoreTimestamp
  deletedAt?: FirestoreTimestamp | null
}

export interface FirestoreCompanyDocument {
  name: string
  shortName: string
  category: string
  address: string
  contactDetails: string
  gstin: string
  templateKey: string
  status: EntityStatus
  createdAt: FirestoreTimestamp
  updatedAt: FirestoreTimestamp
  deletedAt?: FirestoreTimestamp | null
}

export interface FirestoreAdvocateCompanyDocument {
  advocateId: string
  companyId: string
  createdAt: FirestoreTimestamp
}

export interface FirestoreInvoiceTemplateDocument {
  companyId: string
  templateName: string
  templateConfiguration: TemplateConfig
  isDefault: boolean
  createdAt: FirestoreTimestamp
  updatedAt: FirestoreTimestamp
  deletedAt?: FirestoreTimestamp | null
}

export interface FirestoreInvoiceDocument {
  invoiceNumber: string
  /** Case-normalized invoice number reserved for future cloud uniqueness checks. */
  invoiceNumberNormalized: string
  advocateId: string
  companyId: string
  templateId: string
  /** Date-only value in YYYY-MM-DD format. */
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
  createdAt: FirestoreTimestamp
  updatedAt: FirestoreTimestamp
  deletedAt?: FirestoreTimestamp | null
}

export interface FirestoreInvoiceItemDocument {
  position: number
  serialNumber: number
  borrowerName: string
  loanNumber: string
  caseNumber: string
  /** Date-only value in YYYY-MM-DD format when supplied. */
  orderDate: string
  location: string
  description: string
  quantity: number
  rate: number
  amount: number
  extraFields: Record<string, string | number>
  createdAt?: FirestoreTimestamp
  updatedAt?: FirestoreTimestamp
  deletedAt?: FirestoreTimestamp | null
}

export interface FirestoreInvoiceAuditLogDocument {
  action: string
  previousValue: Record<string, unknown> | null
  newValue: Record<string, unknown> | null
  createdAt: FirestoreTimestamp
  actorUid?: string
}

export interface FirestoreInvoiceSequenceDocument {
  advocateId: string
  companyId: string
  year: number
  month: string
  /**
   * Raw numbering prefix (may contain '/'). The Firestore document ID must use
   * a separate safe derived cloud ID, never the raw prefix directly.
   */
  prefix: string
  currentSequence: number
  updatedAt: FirestoreTimestamp
}

export interface FirestoreExpenseDocument {
  title: string
  category: string
  /** Date-only value in YYYY-MM-DD format. */
  expenseDate: string
  amount: number
  paymentMethod: string
  description: string
  advocateId: string | null
  status: ExpenseStatus
  createdAt: FirestoreTimestamp
  updatedAt: FirestoreTimestamp
  deletedAt?: FirestoreTimestamp | null
}
