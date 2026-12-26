import * as invoiceRepository from '../db/repositories/invoiceRepository.js'
import { asRecord, reqId, reqIsoDate } from '../validation/validate.js'
import type {
  Invoice,
  InvoiceFilters,
  InvoicePayload,
  PaymentPayload,
} from '@advocatedesk/shared'

export function listInvoices(filters: InvoiceFilters = {}): Invoice[] {
  return invoiceRepository.listInvoices(filters)
}

export function getInvoice(id: number): Invoice {
  const invoice = invoiceRepository.getInvoice(id)
  if (!invoice) throw new Error('Invoice not found.')
  return invoice
}

export function getInvoiceByPrintRoute(id: number): Invoice | null {
  return invoiceRepository.getInvoiceByPrintRoute(id)
}

export function createInvoice(payload: InvoicePayload): Invoice {
  return invoiceRepository.createInvoice(payload)
}

export function updateInvoice(id: number, payload: InvoicePayload): Invoice {
  return invoiceRepository.updateInvoice(id, payload)
}

export function duplicateInvoice(id: number): Invoice {
  return invoiceRepository.duplicateInvoice(id)
}

export function finalizeInvoice(id: number): Invoice {
  return invoiceRepository.finalizeInvoice(id)
}

export function cancelInvoice(id: number, reason?: unknown): Invoice {
  return invoiceRepository.cancelInvoice(id, reason)
}

export function recordPayment(id: number, payload: PaymentPayload): Invoice {
  return invoiceRepository.recordPayment(id, payload)
}

export function markInvoicePaid(id: number): Invoice {
  return invoiceRepository.markInvoicePaid(id)
}

export function markInvoiceUnpaid(id: number): Invoice {
  return invoiceRepository.markInvoiceUnpaid(id)
}

export function previewNextNumber(payload: unknown): { invoiceNumber: string; previewOnly: boolean } {
  const data = asRecord(payload, 'Invoice number request')
  return invoiceRepository.previewNextNumber(
    reqId(data.advocateId, 'Advocate'),
    reqId(data.companyId, 'Company'),
    reqIsoDate(data.invoiceDate, 'Invoice date'),
  )
}

export function recordPdfExport(id: number, pdfPath: string): void {
  invoiceRepository.recordPdfExport(id, pdfPath)
}

export function invoiceExistsWithNumber(invoiceNumber: string, excludeId = 0): boolean {
  return invoiceRepository.invoiceExistsWithNumber(invoiceNumber, excludeId)
}

export function nonCancelledInvoices(): Invoice[] {
  return invoiceRepository.nonCancelledInvoices()
}

export function persistAfterExternalMutation(): void {
  invoiceRepository.persistAfterExternalMutation()
}
