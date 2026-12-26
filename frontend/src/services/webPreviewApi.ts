import type {
  AdvocateDeskApi,
  AdvocatePayload,
  AppInfo,
  AuthStatus,
  CompanyPayload,
  ExpensePayload,
  FileDialogResult,
  InvoiceFilters,
  InvoicePayload,
  PaymentPayload,
  PrintResult,
  ReportFilters,
  ReportType,
  RestoreResult,
} from '@advocatedesk/shared'
import {
  BROWSER_DEMO_DATABASE_PATH,
  BROWSER_DEMO_DATA_DIRECTORY,
  BROWSER_DEMO_PDF_DIRECTORY,
  BROWSER_DEMO_STORAGE_KEY,
  clone,
  loadState,
  saveSafetyCopy,
  saveState,
  type BrowserDemoState,
} from './browserDemo/state'
import {
  getDashboardData,
  getAdvocate,
  getCompany,
  getInvoice,
  listAdvocates,
  listCompanies,
  listCompaniesByAdvocate,
  listExpenses,
  listInvoices,
} from './browserDemo/queries'
import {
  cancelInvoice,
  createInvoice,
  duplicateInvoice,
  finalizeInvoice,
  markInvoicePaid,
  markInvoiceUnpaid,
  previewNextNumber,
  recordPayment,
  recordPdfExport,
  updateInvoice,
} from './browserDemo/invoiceMutations'
import {
  cancelExpense,
  createAdvocate,
  createCompany,
  createExpense,
  listCompanyTemplates,
  restoreExpense,
  toggleAdvocateStatus,
  toggleCompanyStatus,
  updateAdvocate,
  updateCompany,
  updateExpense,
  updateSettings,
  buildBackupPayload,
  buildDataExportPayload,
  parseBackupPayload,
} from './browserDemo/mutations'
import { buildReport } from './browserDemo/reports'
import {
  BROWSER_PRINT_EXPORT_PATH,
  downloadFile,
  downloadJsonFile,
  openBrowserPrintWindow,
  pickJsonFile,
  sanitizeDownloadName,
} from './browserDemo/files'
import { reqString } from './browserDemo/validation'

/**
 * Browser Demo adapter used when the Electron preload bridge is unavailable
 * (for example a Vercel web deployment). It is backed by this browser's
 * localStorage only: records created or edited here stay on this device, are
 * NOT shared with other users, and are NOT synchronized to Firestore or any
 * cloud service. Desktop builds keep using the Electron preload bridge and
 * SQLite backend; this module is never part of the desktop data path.
 */
export const WEB_PREVIEW_UNSUPPORTED_MESSAGE =
  'This action is not available in the Browser Demo. It is available in the AdvocateDesk desktop application.'

export { BROWSER_DEMO_STORAGE_KEY }

export class WebPreviewUnsupportedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WebPreviewUnsupportedError'
  }
}

function unsupported<T>(action: string): Promise<T> {
  return Promise.reject(new WebPreviewUnsupportedError(`${action} is not available in the Browser Demo.`))
}

function query<T>(fn: (state: BrowserDemoState) => T): Promise<T> {
  return Promise.resolve().then(() => clone(fn(loadState())))
}

function mutate<T>(fn: (state: BrowserDemoState) => T): Promise<T> {
  return Promise.resolve().then(() => {
    const state = loadState()
    const result = fn(state)
    saveState(state)
    return result === undefined ? result : clone(result)
  })
}

function timestamp(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

function ensureInvoiceExists(state: BrowserDemoState, id: number): void {
  if (!state.invoices.some((invoice) => invoice.id === id)) throw new Error('Invoice not found.')
}

/** Opens the print route synchronously so the browser allows the pop-up. */
function invoicePrint(id: number, auditExport: boolean): Promise<FileDialogResult> {
  try {
    const state = loadState()
    ensureInvoiceExists(state, id)
    openBrowserPrintWindow({ printInvoice: String(id) })
    if (auditExport) {
      recordPdfExport(state, id, BROWSER_PRINT_EXPORT_PATH)
      saveState(state)
    }
    return Promise.resolve({ canceled: false, path: BROWSER_PRINT_EXPORT_PATH })
  } catch (error) {
    return Promise.reject(error)
  }
}

function invoicePrintOnly(id: number): Promise<PrintResult> {
  try {
    const state = loadState()
    ensureInvoiceExists(state, id)
    openBrowserPrintWindow({ printInvoice: String(id) })
    return Promise.resolve({ success: true })
  } catch (error) {
    return Promise.reject(error)
  }
}

function reportPrint(type: ReportType, filters: ReportFilters | undefined, mode: 'print' | 'export'): Promise<FileDialogResult | PrintResult> {
  try {
    const state = loadState()
    const report = buildReport(state, type, filters)
    openBrowserPrintWindow({
      printReport: '1',
      type: report.type,
      filters: JSON.stringify(report.filters),
    })
    return Promise.resolve(
      mode === 'export' ? { canceled: false, path: BROWSER_PRINT_EXPORT_PATH } : { success: true },
    )
  } catch (error) {
    return Promise.reject(error)
  }
}

const browserAuthStatus: AuthStatus = { lockEnabled: false, hasPin: false, locked: false }

const browserInfo: AppInfo = {
  version: '1.0.0 (Browser Demo)',
  dataDirectory: BROWSER_DEMO_DATA_DIRECTORY,
  databasePath: BROWSER_DEMO_DATABASE_PATH,
  pdfDirectory: BROWSER_DEMO_PDF_DIRECTORY,
  electronVersion: 'Not applicable (web browser)',
  isDesktop: false,
}

function createWebPreviewApi(): AdvocateDeskApi {
  return {
    app: {
      getInfo: async () => ({ ...browserInfo }),
      showItemInFolder: () => unsupported('Showing files in a system folder'),
    },
    auth: {
      status: async () => ({ ...browserAuthStatus }),
      unlock: async () => ({ ...browserAuthStatus }),
      lock: async () => ({ ...browserAuthStatus }),
      setPin: () => unsupported('PIN lock changes'),
      disableLock: () => unsupported('PIN lock changes'),
    },
    dashboard: {
      get: () => query((state) => getDashboardData(state)),
    },
    advocates: {
      list: () => query((state) => listAdvocates(state)),
      get: (id) =>
        query((state) => {
          const advocate = getAdvocate(state, id)
          if (!advocate) throw new Error('Advocate not found.')
          return advocate
        }),
      create: (payload: AdvocatePayload) => mutate((state) => createAdvocate(state, payload)),
      update: (id: number, payload: AdvocatePayload) => mutate((state) => updateAdvocate(state, id, payload)),
      toggleStatus: (id: number) => mutate((state) => toggleAdvocateStatus(state, id)),
    },
    companies: {
      list: () => query((state) => listCompanies(state)),
      listByAdvocate: (advocateId: number) => query((state) => listCompaniesByAdvocate(state, advocateId)),
      get: (id) =>
        query((state) => {
          const company = getCompany(state, id)
          if (!company) throw new Error('Company not found.')
          return company
        }),
      create: (payload: CompanyPayload) => mutate((state) => createCompany(state, payload)),
      update: (id: number, payload: CompanyPayload) => mutate((state) => updateCompany(state, id, payload)),
      toggleStatus: (id: number) => mutate((state) => toggleCompanyStatus(state, id)),
      templates: (companyId: number) => query((state) => listCompanyTemplates(state, companyId)),
    },
    invoices: {
      list: (filters?: InvoiceFilters) => query((state) => listInvoices(state, filters)),
      get: (id) =>
        query((state) => {
          const invoice = getInvoice(state, id)
          if (!invoice) throw new Error('Invoice not found.')
          return invoice
        }),
      create: (payload: InvoicePayload) => mutate((state) => createInvoice(state, payload)),
      update: (id: number, payload: InvoicePayload) => mutate((state) => updateInvoice(state, id, payload)),
      duplicate: (id: number) => mutate((state) => duplicateInvoice(state, id)),
      finalize: (id: number) => mutate((state) => finalizeInvoice(state, id)),
      cancel: (id: number, reason?: string) => mutate((state) => cancelInvoice(state, id, reason)),
      recordPayment: (id: number, payload: PaymentPayload) => mutate((state) => recordPayment(state, id, payload)),
      markPaid: (id: number) => mutate((state) => markInvoicePaid(state, id)),
      markUnpaid: (id: number) => mutate((state) => markInvoiceUnpaid(state, id)),
      nextNumber: (payload) => query((state) => previewNextNumber(state, payload)),
      exportPdf: (id: number) => invoicePrint(id, true),
      saveInstantPdf: (id: number) => invoicePrint(id, true),
      print: (id: number) => invoicePrintOnly(id),
    },
    expenses: {
      list: (filters) => query((state) => listExpenses(state, filters)),
      create: (payload: ExpensePayload) => mutate((state) => createExpense(state, payload)),
      update: (id: number, payload: ExpensePayload) => mutate((state) => updateExpense(state, id, payload)),
      cancel: (id: number) => mutate((state) => cancelExpense(state, id)),
      restore: (id: number) => mutate((state) => restoreExpense(state, id)),
    },
    reports: {
      get: (type, filters) => query((state) => buildReport(state, type, filters)),
      exportPdf: (type, filters) => reportPrint(type, filters, 'export') as Promise<FileDialogResult>,
      print: (type, filters) => reportPrint(type, filters, 'print') as Promise<PrintResult>,
      saveCsv: (payload) => {
        try {
          const fileName = reqString(payload?.fileName, 'File name', 180)
          const safeName = sanitizeDownloadName(fileName, 'report.csv')
          const finalName = safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`
          const content = typeof payload?.content === 'string' ? payload.content : ''
          downloadFile(finalName, `\uFEFF${content}`, 'text/csv')
          return Promise.resolve({ canceled: false, path: finalName })
        } catch (error) {
          return Promise.reject(error)
        }
      },
    },
    settings: {
      get: () => query((state) => state.settings),
      update: (payload) => mutate((state) => updateSettings(state, payload)),
      backup: () => {
        try {
          const state = loadState()
          const fileName = `AdvocateDesk-browser-demo-backup-${timestamp()}.json`
          downloadJsonFile(fileName, buildBackupPayload(state))
          return Promise.resolve({ canceled: false, path: fileName })
        } catch (error) {
          return Promise.reject(error)
        }
      },
      restore: async (): Promise<RestoreResult> => {
        const picked = await pickJsonFile()
        if (!picked) return { restored: false }
        const current = loadState()
        const next = parseBackupPayload(picked.text)
        saveSafetyCopy(current)
        saveState(next)
        return {
          restored: true,
          backupPath: picked.name,
          safetyBackupPath: 'Previous browser demo data saved as a safety copy in this browser (localStorage)',
        }
      },
      exportData: () => {
        try {
          const state = loadState()
          const fileName = `AdvocateDesk-browser-demo-data-${timestamp()}.json`
          downloadJsonFile(fileName, buildDataExportPayload(state, browserInfo.version))
          return Promise.resolve({ canceled: false, path: fileName })
        } catch (error) {
          return Promise.reject(error)
        }
      },
      openDataFolder: async () => ({
        opened: false,
        error:
          'Browser demo data is stored inside this browser (localStorage) and has no system folder. Use Create Backup or Export JSON to save a file.',
        dataDirectory: BROWSER_DEMO_DATA_DIRECTORY,
        databasePath: BROWSER_DEMO_DATABASE_PATH,
      }),
    },
    print: {
      ready: () => undefined,
    },
  }
}

let webPreviewApi: AdvocateDeskApi | null = null

export function getWebPreviewApi(): AdvocateDeskApi {
  if (!webPreviewApi) webPreviewApi = createWebPreviewApi()
  return webPreviewApi
}
