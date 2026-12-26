import type {
  AdvocateDeskApi,
  AppInfo,
  AppSettings,
  AuthStatus,
  CompanyPayload,
  FileDialogResult,
  Invoice,
  InvoiceFilters,
  InvoicePayload,
  InvoicePdfArtifact,
  PaymentPayload,
  PrintResult,
  RestoreResult,
} from '@advocatedesk/shared'
import {
  documentTypeForTemplate,
  reimbursementTemplateConfigForCompany,
  templateConfigForCompany,
} from '@advocatedesk/shared'
import { getCloudConfigStatus, getCloudCredentials } from './cloudConfig'
import {
  CloudAccessDeniedError,
  CloudAuthenticationError,
  CloudNetworkError,
} from './cloudErrors'
import { getFirebaseIdToken } from './firebase'
import { SupabaseRestClient } from './supabaseClient'
import { CLOUD_WORKSPACE_ID, CloudWorkspace } from './cloudWorkspace'
import { buildReport } from './browserDemo/reports'
import {
  getDashboardData,
  getAdvocate,
  getCompany,
  getExpense,
  getInvoice,
  listAdvocates,
  listCompanies,
  listCompaniesByAdvocate,
  listExpenses,
  listInvoices,
  listTemplates,
} from './browserDemo/queries'
import { buildSnapshot, validateInvoicePayload, type ValidatedInvoice } from './browserDemo/invoiceMutations'
import { updateSettings, validateAdvocate, validateCompany, validateExpense } from './browserDemo/mutations'
import {
  BROWSER_PRINT_EXPORT_PATH,
  downloadFile,
  downloadJsonFile,
  openBrowserPrintWindow,
  sanitizeDownloadName,
} from './browserDemo/files'
import { clone, todayIso, type BrowserDemoState } from './browserDemo/state'
import { asRecord, optString, reqId, reqIsoDate, reqNumber, reqString } from './browserDemo/validation'

export interface CloudGeneratedPdf {
  fileName: string
  pageCount: number
  sha256: string
  blob: Blob
  bytes: Uint8Array
}

export interface CloudContext {
  client: SupabaseRestClient
  workspace: CloudWorkspace
  /** Test seam: defaults to the browser html2canvas/jsPDF invoice generator. */
  generatePdf?: (invoice: Invoice) => Promise<CloudGeneratedPdf>
  /** Test seam: defaults to triggering a browser download for the generated PDF. */
  deliverPdf?: (blob: Blob, fileName: string) => void | Promise<void>
}

let cachedContext: CloudContext | null = null

export function getCloudContext(): CloudContext {
  if (cachedContext) return cachedContext
  const credentials = getCloudCredentials()
  const client = new SupabaseRestClient({
    url: credentials.url,
    publishableKey: credentials.publishableKey,
    getAccessToken: (options) => getFirebaseIdToken(options),
  })
  cachedContext = { client, workspace: new CloudWorkspace(client) }
  return cachedContext
}

export type CloudConnectionStatus =
  | 'checking'
  | 'connected'
  | 'offline'
  | 'authentication-required'
  | 'access-denied'
  | 'error'

export interface CloudConnectionResult {
  status: CloudConnectionStatus
  workspaceId: string
  role?: string
  message: string
  code?: string
  checkedAt: string
}

export async function checkCloudWorkspaceConnection(
  contextOverride?: CloudContext,
): Promise<CloudConnectionResult> {
  const checkedAt = new Date().toISOString()
  try {
    const { client } = contextOverride ?? getCloudContext()
    const result = await client.rpc<{ ok?: boolean; workspaceId?: string; role?: string }>(
      'cloud_check_access',
      {},
      { forceRefresh: true },
    )
    return {
      status: 'connected',
      workspaceId: result?.workspaceId || CLOUD_WORKSPACE_ID,
      role: result?.role,
      message: 'Live Firebase session verified by Supabase for the shared AdvocateDesk workspace.',
      checkedAt,
    }
  } catch (error) {
    if (error instanceof CloudNetworkError) {
      return {
        status: 'offline',
        workspaceId: CLOUD_WORKSPACE_ID,
        message: 'The shared cloud workspace is unavailable right now. Check your internet connection and try again.',
        checkedAt,
      }
    }
    if (error instanceof CloudAuthenticationError) {
      return {
        status: 'authentication-required',
        workspaceId: CLOUD_WORKSPACE_ID,
        message: 'A live Firebase sign-in is required to access the shared cloud workspace.',
        checkedAt,
      }
    }
    if (error instanceof CloudAccessDeniedError) {
      return {
        status: 'access-denied',
        workspaceId: CLOUD_WORKSPACE_ID,
        message:
          error.message ||
          'Your account is not an active member of the AdvocateDesk cloud workspace.',
        checkedAt,
      }
    }
    return {
      status: 'error',
      workspaceId: CLOUD_WORKSPACE_ID,
      message:
        error instanceof Error
          ? error.message
          : 'Unable to verify the shared cloud workspace. Check your configuration and try again.',
      checkedAt,
    }
  }
}

async function rpcWrite<T>(
  client: SupabaseRestClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  return client.rpc<T>(fn, args, { forceRefresh: true })
}

function requireInvoice(state: BrowserDemoState, id: number): Invoice {
  const invoice = getInvoice(state, id)
  if (!invoice) throw new Error('Invoice not found.')
  return invoice
}

function requireAdvocate(state: BrowserDemoState, id: number) {
  const advocate = getAdvocate(state, id)
  if (!advocate) throw new Error('Advocate not found.')
  return advocate
}

function requireCompany(state: BrowserDemoState, id: number) {
  const company = getCompany(state, id)
  if (!company) throw new Error('Company not found.')
  return company
}

function requireExpense(state: BrowserDemoState, id: number) {
  const expense = getExpense(state, id)
  if (!expense) throw new Error('Expense not found.')
  return expense
}

function preparedInvoice(state: BrowserDemoState, payload: InvoicePayload) {
  const validated = validateInvoicePayload(state, payload)
  const raw = asRecord(payload, 'Invoice')
  const snapshot = buildSnapshot(state, validated)
  return {
    validated,
    snapshot,
    autoNumber: Boolean(raw.autoNumber),
    rawInvoiceNumber: typeof raw.invoiceNumber === 'string' ? raw.invoiceNumber : '',
  }
}

function invoiceBasePayload(validated: ValidatedInvoice, snapshot: unknown): Record<string, unknown> {
  return {
    advocateId: validated.advocateId,
    companyId: validated.companyId,
    templateId: validated.templateId,
    invoiceDate: validated.invoiceDate,
    billingPeriod: validated.billingPeriod,
    referenceNumber: validated.referenceNumber,
    notes: validated.notes,
    metadata: validated.metadata,
    subtotal: validated.totals.subtotal,
    taxAmount: validated.totals.taxAmount,
    totalAmount: validated.totals.totalAmount,
    snapshot,
  }
}

function invoiceItemsPayload(validated: ValidatedInvoice): Record<string, unknown>[] {
  return validated.items.map((item) => ({
    position: item.position,
    serialNumber: item.serialNumber,
    borrowerName: item.borrowerName,
    loanNumber: item.loanNumber,
    caseNumber: item.caseNumber,
    orderDate: item.orderDate,
    location: item.location,
    description: item.description,
    quantity: item.quantity,
    rate: item.rate,
    amount: item.amount,
    extraFields: item.extraFields,
  }))
}

function companyTemplatesForSave(templateKey: string): Record<string, unknown>[] {
  const primary = templateConfigForCompany(templateKey)
  const templates: Record<string, unknown>[] = [
    {
      templateName: primary.label,
      templateConfiguration: primary,
      isDefault: true,
    },
  ]
  if (documentTypeForTemplate(primary) !== 'reimbursement') {
    const reimbursement = reimbursementTemplateConfigForCompany(templateKey)
    templates.push({
      templateName: reimbursement.label,
      templateConfiguration: reimbursement,
      isDefault: false,
    })
  }
  return templates
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

/**
 * Downloads a private cloud PDF artifact through RLS-gated authenticated
 * Storage access (never a public URL) and delivers it as a browser download.
 */
export async function downloadCloudPdfArtifact(
  artifact: Pick<InvoicePdfArtifact, 'bucketId' | 'storagePath'>,
  contextOverride?: CloudContext,
): Promise<string> {
  const context = contextOverride ?? getCloudContext()
  const blob = await context.client.downloadObject(artifact.bucketId, artifact.storagePath)
  const rawName = artifact.storagePath.split('/').filter(Boolean).pop() ?? ''
  const fileName = sanitizeDownloadName(rawName, 'invoice.pdf')
  if (context.deliverPdf) await context.deliverPdf(blob, fileName)
  else triggerBlobDownload(blob, fileName)
  return fileName
}

function exportTimestamp(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

export function cloudExportPayload(state: BrowserDemoState, kind: 'cloud-workspace-backup' | 'cloud-workspace-export') {
  return {
    application: 'AdvocateDesk',
    kind,
    workspaceId: CLOUD_WORKSPACE_ID,
    exportedAt: new Date().toISOString(),
    note: 'Cloud workspace export. The local-only security PIN and seed metadata are never included.',
    data: {
      advocates: state.advocates,
      companies: state.companies,
      templates: state.templates,
      invoices: state.invoices.map((invoice) => ({
        ...invoice,
        lastPdfPath: '',
      })),
      sequences: state.sequences,
      expenses: state.expenses,
      settings: {
        general: state.settings.general,
        numbering: state.settings.numbering,
        invoice: state.settings.invoice,
        bank: state.settings.bank,
      },
    },
  }
}

const CLOUD_UNSUPPORTED = (action: string): Promise<never> =>
  Promise.reject(new Error(`${action} is not available in the shared cloud workspace.`))

const cloudAuthStatus: AuthStatus = { lockEnabled: false, hasPin: false, locked: false }

const cloudInfo: AppInfo = {
  version: '1.0.0 (Cloud Workspace)',
  dataDirectory: 'Supabase shared workspace (PostgreSQL)',
  databasePath: `Supabase PostgreSQL · workspace ${CLOUD_WORKSPACE_ID}`,
  pdfDirectory: 'Private Supabase Storage bucket invoice-pdfs (generated/downloaded in browser)',
  electronVersion: 'Not applicable (web browser)',
  isDesktop: false,
}

/**
 * Builds the full AdvocateDeskApi adapter for the opt-in Supabase cloud
 * workspace. Every read goes through RLS-gated REST requests and every write
 * goes through SECURITY DEFINER RPCs with a freshly verified Firebase ID token.
 * It never reads or writes localStorage business data.
 */
export function createCloudApi(context: CloudContext): AdvocateDeskApi {
  const { client, workspace } = context

  const loadState = () => workspace.getState()
  const reloadState = async (): Promise<BrowserDemoState> => {
    workspace.invalidate()
    return workspace.getState({ fresh: true })
  }

  async function generatePdf(invoice: Invoice): Promise<CloudGeneratedPdf> {
    if (context.generatePdf) return context.generatePdf(invoice)
    const { generateInvoicePdf } = await import('./pdf/invoicePdf')
    return generateInvoicePdf(invoice)
  }

  async function deliverPdf(blob: Blob, fileName: string): Promise<void> {
    if (context.deliverPdf) {
      await context.deliverPdf(blob, fileName)
      return
    }
    triggerBlobDownload(blob, fileName)
  }

  async function exportInvoicePdf(id: number): Promise<FileDialogResult> {
    const state = await workspace.getState({ fresh: true })
    const invoice = requireInvoice(state, id)
    const generated = await generatePdf(invoice)
    const objectPath = `advocatedesk/invoices/${invoice.id}/current/${Date.now()}-${generated.sha256}.pdf`
    await client.uploadObject('invoice-pdfs', objectPath, generated.bytes, 'application/pdf')
    await rpcWrite(client, 'cloud_register_pdf_artifact', {
      p_invoice_id: invoice.id,
      p_storage_path: objectPath,
      p_sha256: generated.sha256,
      p_size_bytes: generated.bytes.byteLength,
      p_page_count: generated.pageCount,
      p_exported_at: new Date().toISOString(),
    })
    workspace.invalidate()
    await deliverPdf(generated.blob, generated.fileName)
    return { canceled: false, path: generated.fileName }
  }

  function openReportPrint(
    type: Parameters<typeof buildReport>[1],
    filters: Parameters<typeof buildReport>[2],
    mode: 'print' | 'export',
  ): FileDialogResult | PrintResult {
    // Open the print window synchronously so browser pop-up blockers allow it;
    // the print route loads and shapes the report from the cloud workspace.
    const cleanFilters =
      filters && typeof filters === 'object' && !Array.isArray(filters) ? filters : {}
    openBrowserPrintWindow({
      printReport: '1',
      type,
      filters: JSON.stringify(cleanFilters),
    })
    return mode === 'export' ? { canceled: false, path: BROWSER_PRINT_EXPORT_PATH } : { success: true }
  }

  return {
    app: {
      getInfo: async () => ({ ...cloudInfo }),
      showItemInFolder: () => CLOUD_UNSUPPORTED('Showing files in a system folder'),
    },
    auth: {
      status: async () => {
        await client.rpc('cloud_check_access', {}, { forceRefresh: true })
        return { ...cloudAuthStatus }
      },
      unlock: async () => {
        await client.rpc('cloud_check_access', {}, { forceRefresh: true })
        return { ...cloudAuthStatus }
      },
      lock: async () => {
        await client.rpc('cloud_check_access', {}, { forceRefresh: true })
        return { ...cloudAuthStatus }
      },
      setPin: () =>
        Promise.reject(
          new Error(
            'PIN lock is local-only and is not stored in the shared cloud workspace. Cloud access is protected by Firebase Authentication and workspace membership.',
          ),
        ),
      disableLock: () =>
        Promise.reject(
          new Error(
            'PIN lock is local-only and is not stored in the shared cloud workspace. Cloud access is protected by Firebase Authentication and workspace membership.',
          ),
        ),
    },
    dashboard: {
      get: async () => getDashboardData(await loadState()),
    },
    advocates: {
      list: async () => listAdvocates(await loadState()),
      get: async (id: number) => requireAdvocate(await loadState(), reqId(id, 'Advocate')),
      create: async (payload) => {
        const data = validateAdvocate(payload)
        const result = await rpcWrite<{ id: number }>(client, 'cloud_create_advocate', { p_payload: data })
        const fresh = await reloadState()
        return requireAdvocate(fresh, Number(result.id))
      },
      update: async (id: number, payload) => {
        const validId = reqId(id, 'Advocate')
        const data = validateAdvocate(payload)
        await rpcWrite(client, 'cloud_update_advocate', { p_id: validId, p_payload: data })
        const fresh = await reloadState()
        return requireAdvocate(fresh, validId)
      },
      toggleStatus: async (id: number) => {
        const validId = reqId(id, 'Advocate')
        await rpcWrite(client, 'cloud_toggle_advocate_status', { p_id: validId })
        const fresh = await reloadState()
        return requireAdvocate(fresh, validId)
      },
    },
    companies: {
      list: async () => listCompanies(await loadState()),
      listByAdvocate: async (advocateId: number) =>
        listCompaniesByAdvocate(await loadState(), reqId(advocateId, 'Advocate')),
      get: async (id: number) => requireCompany(await loadState(), reqId(id, 'Company')),
      create: async (payload: CompanyPayload) => {
        const state = await workspace.getState({ fresh: true })
        const data = validateCompany(state, payload)
        const result = await rpcWrite<{ id: number }>(client, 'cloud_save_company', {
          p_id: null,
          p_payload: data,
          p_templates: companyTemplatesForSave(data.templateKey),
        })
        const fresh = await reloadState()
        return requireCompany(fresh, Number(result.id))
      },
      update: async (id: number, payload: CompanyPayload) => {
        const validId = reqId(id, 'Company')
        const state = await workspace.getState({ fresh: true })
        const data = validateCompany(state, payload)
        await rpcWrite(client, 'cloud_save_company', {
          p_id: validId,
          p_payload: data,
          p_templates: companyTemplatesForSave(data.templateKey),
        })
        const fresh = await reloadState()
        return requireCompany(fresh, validId)
      },
      toggleStatus: async (id: number) => {
        const validId = reqId(id, 'Company')
        await rpcWrite(client, 'cloud_toggle_company_status', { p_id: validId })
        const fresh = await reloadState()
        return requireCompany(fresh, validId)
      },
      templates: async (companyId: number) => {
        const templates = listTemplates(await loadState(), reqId(companyId, 'Company'))
        if (!templates) throw new Error('Company not found.')
        return templates
      },
    },
    invoices: {
      list: async (filters?: InvoiceFilters) => listInvoices(await loadState(), filters),
      get: async (id: number) => requireInvoice(await loadState(), reqId(id, 'Invoice')),
      create: async (payload: InvoicePayload) => {
        const state = await workspace.getState({ fresh: true })
        const prepared = preparedInvoice(state, payload)
        const rpcPayload = invoiceBasePayload(prepared.validated, prepared.snapshot)
        if (!prepared.autoNumber) rpcPayload.invoiceNumber = prepared.rawInvoiceNumber
        const result = await rpcWrite<{ id: number; invoiceNumber: string }>(client, 'cloud_create_invoice', {
          p_payload: rpcPayload,
          p_items: invoiceItemsPayload(prepared.validated),
          p_auto_number: prepared.autoNumber,
        })
        const fresh = await reloadState()
        return requireInvoice(fresh, Number(result.id))
      },
      update: async (id: number, payload: InvoicePayload) => {
        const validId = reqId(id, 'Invoice')
        const state = await workspace.getState({ fresh: true })
        const prepared = preparedInvoice(state, payload)
        const rpcPayload = invoiceBasePayload(prepared.validated, prepared.snapshot)
        if (!prepared.autoNumber) rpcPayload.manualNumber = prepared.rawInvoiceNumber
        await rpcWrite(client, 'cloud_update_invoice', {
          p_id: validId,
          p_payload: rpcPayload,
          p_items: invoiceItemsPayload(prepared.validated),
        })
        const fresh = await reloadState()
        return requireInvoice(fresh, validId)
      },
      duplicate: async (id: number) => {
        const validId = reqId(id, 'Invoice')
        const state = await workspace.getState({ fresh: true })
        const original = requireInvoice(state, validId)
        const duplicateRequest = {
          advocateId: original.advocateId,
          companyId: original.companyId,
          templateId: original.templateId,
          invoiceNumber: '',
          autoNumber: true,
          invoiceDate: todayIso(),
          billingPeriod: original.billingPeriod,
          referenceNumber: original.referenceNumber,
          notes: original.notes,
          metadata: { ...original.metadata, sample: false },
          items: original.items.map((item) => ({ ...item, extraFields: { ...item.extraFields } })),
        } as InvoicePayload
        const prepared = preparedInvoice(state, duplicateRequest)
        const rpcPayload = {
          ...invoiceBasePayload(prepared.validated, prepared.snapshot),
          auditAction: 'duplicated',
          auditExtra: {
            sourceInvoiceId: original.id,
            sourceInvoiceNumber: original.invoiceNumber,
          },
        }
        const result = await rpcWrite<{ id: number }>(client, 'cloud_create_invoice', {
          p_payload: rpcPayload,
          p_items: invoiceItemsPayload(prepared.validated),
          p_auto_number: true,
        })
        const fresh = await reloadState()
        return requireInvoice(fresh, Number(result.id))
      },
      finalize: async (id: number) => {
        const validId = reqId(id, 'Invoice')
        await rpcWrite(client, 'cloud_finalize_invoice', { p_id: validId })
        return requireInvoice(await reloadState(), validId)
      },
      cancel: async (id: number, reason?: string) => {
        const validId = reqId(id, 'Invoice')
        await rpcWrite(client, 'cloud_cancel_invoice', {
          p_id: validId,
          p_reason: optString(reason, 'Cancellation reason', 500) || null,
        })
        return requireInvoice(await reloadState(), validId)
      },
      recordPayment: async (id: number, payload: PaymentPayload) => {
        const validId = reqId(id, 'Invoice')
        const data = asRecord(payload, 'Payment')
        const amount = reqNumber(data.amount, 'Payment amount', { min: 0.01 })
        const note = optString(data.note, 'Payment note', 500)
        await rpcWrite(client, 'cloud_record_invoice_payment', {
          p_id: validId,
          p_amount: amount,
          p_note: note || null,
        })
        return requireInvoice(await reloadState(), validId)
      },
      markPaid: async (id: number) => {
        const validId = reqId(id, 'Invoice')
        await rpcWrite(client, 'cloud_mark_invoice_paid', { p_id: validId })
        return requireInvoice(await reloadState(), validId)
      },
      markUnpaid: async (id: number) => {
        const validId = reqId(id, 'Invoice')
        await rpcWrite(client, 'cloud_mark_invoice_unpaid', { p_id: validId })
        return requireInvoice(await reloadState(), validId)
      },
      nextNumber: async (payload) => {
        const data = asRecord(payload, 'Invoice number request')
        const advocateId = reqId(data.advocateId, 'Advocate')
        const companyId = reqId(data.companyId, 'Company')
        const invoiceDate = reqIsoDate(data.invoiceDate, 'Invoice date')
        const invoiceNumber = await client.rpc<string>('next_invoice_number_preview', {
          p_advocate_id: advocateId,
          p_company_id: companyId,
          p_invoice_date: invoiceDate,
        })
        return { invoiceNumber: String(invoiceNumber ?? ''), previewOnly: true }
      },
      exportPdf: (id: number) => exportInvoicePdf(reqId(id, 'Invoice')),
      saveInstantPdf: (id: number) => exportInvoicePdf(reqId(id, 'Invoice')),
      print: (id: number) => {
        try {
          const validId = reqId(id, 'Invoice')
          openBrowserPrintWindow({ printInvoice: String(validId) })
          return Promise.resolve({ success: true })
        } catch (error) {
          return Promise.reject(error)
        }
      },
    },
    expenses: {
      list: async (filters) => listExpenses(await loadState(), filters),
      create: async (payload) => {
        const state = await workspace.getState({ fresh: true })
        const data = validateExpense(state, payload)
        const result = await rpcWrite<{ id: number }>(client, 'cloud_create_expense', { p_payload: data })
        return requireExpense(await reloadState(), Number(result.id))
      },
      update: async (id: number, payload) => {
        const validId = reqId(id, 'Expense')
        const state = await workspace.getState({ fresh: true })
        const data = validateExpense(state, payload)
        await rpcWrite(client, 'cloud_update_expense', { p_id: validId, p_payload: data })
        return requireExpense(await reloadState(), validId)
      },
      cancel: async (id: number) => {
        const validId = reqId(id, 'Expense')
        await rpcWrite(client, 'cloud_cancel_expense', { p_id: validId })
        return requireExpense(await reloadState(), validId)
      },
      restore: async (id: number) => {
        const validId = reqId(id, 'Expense')
        await rpcWrite(client, 'cloud_restore_expense', { p_id: validId })
        return requireExpense(await reloadState(), validId)
      },
    },
    reports: {
      get: async (type, filters) => buildReport(await loadState(), type, filters),
      exportPdf: async (type, filters) => {
        try {
          return openReportPrint(type, filters, 'export') as FileDialogResult
        } catch (error) {
          return Promise.reject(error)
        }
      },
      print: async (type, filters) => {
        try {
          return openReportPrint(type, filters, 'print') as PrintResult
        } catch (error) {
          return Promise.reject(error)
        }
      },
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
      get: async () => clone((await loadState()).settings) as AppSettings,
      update: async (payload) => {
        const state = await workspace.getState({ fresh: true })
        const temp = clone(state)
        const validated = updateSettings(temp, payload)
        const data = asRecord(payload, 'Settings')
        const updates: Record<string, unknown> = {}
        for (const key of ['general', 'numbering', 'invoice', 'bank'] as const) {
          if (data[key] !== undefined) updates[key] = validated[key]
        }
        if (Object.keys(updates).length === 0) throw new Error('No settings changes were supplied.')
        await rpcWrite(client, 'cloud_update_settings', { p_payload: updates })
        return clone((await reloadState()).settings) as AppSettings
      },
      backup: async () => {
        const state = await workspace.getState({ fresh: true })
        const fileName = `AdvocateDesk-cloud-backup-${exportTimestamp()}.json`
        downloadJsonFile(fileName, cloudExportPayload(state, 'cloud-workspace-backup'))
        return { canceled: false, path: fileName }
      },
      restore: async (): Promise<RestoreResult> =>
        Promise.reject(
          new Error(
            'Cloud restore is disabled in this release to protect the shared workspace. Use Supabase backups or contact a workspace owner; Browser Demo restore is not used in cloud mode.',
          ),
        ),
      exportData: async () => {
        const state = await workspace.getState({ fresh: true })
        const fileName = `AdvocateDesk-cloud-data-${exportTimestamp()}.json`
        downloadJsonFile(fileName, cloudExportPayload(state, 'cloud-workspace-export'))
        return { canceled: false, path: fileName }
      },
      openDataFolder: async () => ({
        opened: false,
        error:
          'Shared cloud workspace data is stored in Supabase PostgreSQL with private invoice PDFs in Supabase Storage. Use Export Data to download a copy.',
        dataDirectory: cloudInfo.dataDirectory,
        databasePath: cloudInfo.databasePath,
      }),
    },
    print: {
      ready: () => undefined,
    },
  }
}

let cloudApi: AdvocateDeskApi | null = null

export function getCloudApi(): AdvocateDeskApi {
  if (!cloudApi) cloudApi = createCloudApi(getCloudContext())
  return cloudApi
}

export function getCloudConfigSummary() {
  return getCloudConfigStatus()
}
