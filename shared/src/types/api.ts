import type {
  Advocate,
  AdvocatePayload,
  AppInfo,
  AppSettings,
  AuthStatus,
  Company,
  CompanyPayload,
  DashboardData,
  Expense,
  ExpenseFilters,
  ExpenseListResult,
  ExpensePayload,
  Invoice,
  InvoiceFilters,
  InvoicePayload,
  InvoiceTemplate,
  NextNumberPreview,
  PaymentPayload,
  ReportFilters,
  ReportResult,
  ReportType,
} from './index.js'

export interface FileDialogResult {
  canceled: boolean
  path?: string
}

export interface PrintResult {
  success: boolean
  failureReason?: string
}

export interface RestoreResult {
  restored: boolean
  backupPath?: string
  safetyBackupPath?: string
}

export interface AdvocateDeskApi {
  app: {
    getInfo(): Promise<AppInfo>
    showItemInFolder(target: string): Promise<{ shown: boolean }>
  }
  auth: {
    status(): Promise<AuthStatus>
    unlock(pin: string): Promise<AuthStatus>
    lock(): Promise<AuthStatus>
    setPin(pin: string, currentPin?: string): Promise<AuthStatus>
    disableLock(currentPin: string): Promise<AuthStatus>
  }
  dashboard: {
    get(): Promise<DashboardData>
  }
  advocates: {
    list(): Promise<Advocate[]>
    get(id: number): Promise<Advocate>
    create(payload: AdvocatePayload): Promise<Advocate>
    update(id: number, payload: AdvocatePayload): Promise<Advocate>
    toggleStatus(id: number): Promise<Advocate>
  }
  companies: {
    list(): Promise<Company[]>
    listByAdvocate(advocateId: number): Promise<Company[]>
    get(id: number): Promise<Company>
    create(payload: CompanyPayload): Promise<Company>
    update(id: number, payload: CompanyPayload): Promise<Company>
    toggleStatus(id: number): Promise<Company>
    templates(companyId: number): Promise<InvoiceTemplate[]>
  }
  invoices: {
    list(filters?: InvoiceFilters): Promise<Invoice[]>
    get(id: number): Promise<Invoice>
    create(payload: InvoicePayload): Promise<Invoice>
    update(id: number, payload: InvoicePayload): Promise<Invoice>
    duplicate(id: number): Promise<Invoice>
    finalize(id: number): Promise<Invoice>
    cancel(id: number, reason?: string): Promise<Invoice>
    recordPayment(id: number, payload: PaymentPayload): Promise<Invoice>
    markPaid(id: number): Promise<Invoice>
    markUnpaid(id: number): Promise<Invoice>
    nextNumber(payload: { advocateId: number; companyId: number; invoiceDate: string }): Promise<NextNumberPreview>
    exportPdf(id: number): Promise<FileDialogResult>
    saveInstantPdf(id: number): Promise<FileDialogResult>
    print(id: number): Promise<PrintResult>
  }
  expenses: {
    list(filters?: ExpenseFilters): Promise<ExpenseListResult>
    create(payload: ExpensePayload): Promise<Expense>
    update(id: number, payload: ExpensePayload): Promise<Expense>
    cancel(id: number): Promise<Expense>
    restore(id: number): Promise<Expense>
  }
  reports: {
    get(type: ReportType, filters?: ReportFilters): Promise<ReportResult>
    exportPdf(type: ReportType, filters?: ReportFilters): Promise<FileDialogResult>
    print(type: ReportType, filters?: ReportFilters): Promise<PrintResult>
    saveCsv(payload: { fileName: string; content: string }): Promise<FileDialogResult>
  }
  settings: {
    get(): Promise<AppSettings>
    update(payload: Partial<Pick<AppSettings, 'general' | 'numbering' | 'invoice' | 'bank'>>): Promise<AppSettings>
    backup(): Promise<FileDialogResult>
    restore(): Promise<RestoreResult>
    exportData(): Promise<FileDialogResult>
    openDataFolder(): Promise<{ opened: boolean; error?: string; dataDirectory: string; databasePath: string }>
  }
  print: {
    ready(): void
  }
}
