import fs from 'node:fs'
import { app, type IpcMain } from 'electron'
import { handle } from './register'
import { asRecord, reqId, reqIsoDate } from './validate'
import {
  defaultInvoicePdfPath,
  ensureDirectoryForFile,
  generatePdfFromRoute,
  invoicePdfQuery,
  printRoute,
  showSaveDialog,
} from './printUtils'
import {
  cancelInvoice,
  createInvoice,
  duplicateInvoice,
  finalizeInvoice,
  getInvoice,
  listInvoices,
  markInvoicePaid,
  markInvoiceUnpaid,
  previewNextNumber,
  recordPayment,
  recordPdfExport,
  updateInvoice,
} from '../database/repositories/invoiceRepository'
import type { InvoiceFilters, InvoicePayload, PaymentPayload } from '../../src/types'

function requireInvoice(id: unknown) {
  const invoice = getInvoice(reqId(id, 'Invoice ID'))
  if (!invoice) throw new Error('Invoice not found.')
  return invoice
}

export function registerInvoiceHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'invoices:list', (_event, filters?: InvoiceFilters) => listInvoices(filters ?? {}))
  handle(ipcMain, 'invoices:get', (_event, id: unknown) => requireInvoice(id))
  handle(ipcMain, 'invoices:create', (_event, payload: InvoicePayload) => createInvoice(payload))
  handle(ipcMain, 'invoices:update', (_event, id: unknown, payload: InvoicePayload) => updateInvoice(reqId(id, 'Invoice ID'), payload))
  handle(ipcMain, 'invoices:duplicate', (_event, id: unknown) => duplicateInvoice(reqId(id, 'Invoice ID')))
  handle(ipcMain, 'invoices:finalize', (_event, id: unknown) => finalizeInvoice(reqId(id, 'Invoice ID')))
  handle(ipcMain, 'invoices:cancel', (_event, id: unknown, reason?: unknown) => cancelInvoice(reqId(id, 'Invoice ID'), reason))
  handle(ipcMain, 'invoices:recordPayment', (_event, id: unknown, payload: PaymentPayload) => recordPayment(reqId(id, 'Invoice ID'), payload))
  handle(ipcMain, 'invoices:markPaid', (_event, id: unknown) => markInvoicePaid(reqId(id, 'Invoice ID')))
  handle(ipcMain, 'invoices:markUnpaid', (_event, id: unknown) => markInvoiceUnpaid(reqId(id, 'Invoice ID')))
  handle(ipcMain, 'invoices:nextNumber', (_event, payload: unknown) => {
    const data = asRecord(payload, 'Invoice number request')
    return previewNextNumber(reqId(data.advocateId, 'Advocate'), reqId(data.companyId, 'Company'), reqIsoDate(data.invoiceDate, 'Invoice date'))
  })

  handle(ipcMain, 'invoices:exportPdf', async (event, id: unknown) => {
    const invoice = requireInvoice(id)
    const dialogResult = await showSaveDialog(event, {
      title: 'Export Invoice as PDF',
      defaultPath: defaultInvoicePdfPath(invoice.invoiceNumber, app.getPath('documents')),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    })
    if (dialogResult.canceled || !dialogResult.filePath) return { canceled: true }
    const filePath = dialogResult.filePath.toLowerCase().endsWith('.pdf')
      ? dialogResult.filePath
      : `${dialogResult.filePath}.pdf`
    const pdf = await generatePdfFromRoute(invoicePdfQuery(invoice.id))
    ensureDirectoryForFile(filePath)
    fs.writeFileSync(filePath, pdf)
    recordPdfExport(invoice.id, filePath)
    return { canceled: false, path: filePath }
  })

  handle(ipcMain, 'invoices:print', async (_event, id: unknown) => {
    const invoice = requireInvoice(id)
    return printRoute(invoicePdfQuery(invoice.id))
  })

  handle(ipcMain, 'invoices:saveInstantPdf', async (_event, id: unknown) => {
    const invoice = requireInvoice(id)
    const filePath = defaultInvoicePdfPath(invoice.invoiceNumber, app.getPath('documents'))
    const pdf = await generatePdfFromRoute(invoicePdfQuery(invoice.id))
    if (process.env.ADVOCATEDESK_DEBUG_PRINT) console.log('[print] saving to', filePath, pdf.length)
    ensureDirectoryForFile(filePath)
    fs.writeFileSync(filePath, pdf)
    recordPdfExport(invoice.id, filePath)
    if (process.env.ADVOCATEDESK_DEBUG_PRINT) console.log('[print] saved')
    return { canceled: false, path: filePath }
  })
}
