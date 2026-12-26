import type {
  Invoice,
  InvoiceFilters,
  InvoicePayload,
  NextNumberPreview,
  PaymentPayload,
} from '@advocatedesk/shared'
import type { FileDialogResult, PrintResult } from '@advocatedesk/shared'
import { getApi } from './api'

export const invoiceService = {
  list: (filters?: InvoiceFilters): Promise<Invoice[]> => getApi().invoices.list(filters),
  get: (id: number): Promise<Invoice> => getApi().invoices.get(id),
  create: (payload: InvoicePayload): Promise<Invoice> => getApi().invoices.create(payload),
  update: (id: number, payload: InvoicePayload): Promise<Invoice> => getApi().invoices.update(id, payload),
  duplicate: (id: number): Promise<Invoice> => getApi().invoices.duplicate(id),
  finalize: (id: number): Promise<Invoice> => getApi().invoices.finalize(id),
  cancel: (id: number, reason?: string): Promise<Invoice> => getApi().invoices.cancel(id, reason),
  recordPayment: (id: number, payload: PaymentPayload): Promise<Invoice> => getApi().invoices.recordPayment(id, payload),
  markPaid: (id: number): Promise<Invoice> => getApi().invoices.markPaid(id),
  markUnpaid: (id: number): Promise<Invoice> => getApi().invoices.markUnpaid(id),
  nextNumber: (payload: { advocateId: number; companyId: number; invoiceDate: string }): Promise<NextNumberPreview> =>
    getApi().invoices.nextNumber(payload),
  exportPdf: (id: number): Promise<FileDialogResult> => getApi().invoices.exportPdf(id),
  saveInstantPdf: (id: number): Promise<FileDialogResult> => getApi().invoices.saveInstantPdf(id),
  print: (id: number): Promise<PrintResult> => getApi().invoices.print(id),
}
