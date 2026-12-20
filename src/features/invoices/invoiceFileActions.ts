import type { Invoice } from '../../types'
import { invoiceService } from '../../services/invoiceService'
import { errorMessage } from '../../services/api'

interface ToastLike {
  success: (message: string) => void
  error: (message: string) => void
  info: (message: string) => void
}

export async function exportInvoicePdf(invoice: Invoice, toast: ToastLike): Promise<boolean> {
  try {
    const result = await invoiceService.exportPdf(invoice.id)
    if (result.canceled) return false
    toast.success(`PDF exported to ${result.path}`)
    return true
  } catch (err) {
    toast.error(errorMessage(err))
    return false
  }
}

export async function printInvoice(invoice: Invoice, toast: ToastLike): Promise<boolean> {
  try {
    const result = await invoiceService.print(invoice.id)
    if (!result.success) {
      if (result.failureReason && !/cancel/i.test(result.failureReason)) {
        toast.error(`Printing failed: ${result.failureReason}`)
      } else {
        toast.info('Printing was cancelled.')
      }
      return false
    }
    toast.success(`Sent ${invoice.invoiceNumber} to the printer.`)
    return true
  } catch (err) {
    toast.error(errorMessage(err))
    return false
  }
}
