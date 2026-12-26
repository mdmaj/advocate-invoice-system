import type {
  Advocate,
  BankSettings,
  Company,
  DocumentStatus,
  Invoice,
  InvoiceItem,
  InvoiceItemInput,
  InvoiceMetadata,
  InvoicePayload,
  InvoiceTemplate,
  PaymentStatus,
  TemplateConfig,
} from '@advocatedesk/shared'
import { computeInvoiceTotals } from '@advocatedesk/shared'

/** Normalised, serialisable shape consumed by every invoice template component. */
export interface InvoiceView {
  id?: number
  invoiceNumber: string
  invoiceDate: string
  billingPeriod: string
  referenceNumber: string
  notes: string
  documentStatus?: DocumentStatus
  paymentStatus?: PaymentStatus
  amountReceived?: number
  isSample: boolean
  subtotal: number
  taxAmount: number
  totalAmount: number
  metadata: InvoiceMetadata
  template: TemplateConfig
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
  bank: BankSettings
  paymentTerms: string
  footer: string
  items: InvoiceItem[]
}

export const EMPTY_BANK: BankSettings = {
  accountHolder: '',
  accountNumber: '',
  bankName: '',
  ifsc: '',
  branch: '',
}

export function invoiceViewFromInvoice(invoice: Invoice): InvoiceView {
  const snapshot = invoice.snapshot
  const template = snapshot?.template ?? invoice.templateConfiguration
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    billingPeriod: invoice.billingPeriod,
    referenceNumber: invoice.referenceNumber,
    notes: invoice.notes,
    documentStatus: invoice.documentStatus,
    paymentStatus: invoice.paymentStatus,
    amountReceived: invoice.amountReceived,
    isSample: invoice.isSample,
    subtotal: invoice.subtotal,
    taxAmount: invoice.taxAmount,
    totalAmount: invoice.totalAmount,
    metadata: invoice.metadata ?? {},
    template,
    advocate: snapshot?.advocate?.name
      ? snapshot.advocate
      : {
          name: invoice.advocateName,
          qualification: invoice.advocateQualification,
          address: '',
          phone: '',
          email: '',
          panNumber: '',
        },
    company: snapshot?.company?.name
      ? snapshot.company
      : {
          name: invoice.companyName,
          shortName: invoice.companyShortName,
          address: '',
          contactDetails: '',
          gstin: '',
        },
    bank: snapshot?.bank ?? EMPTY_BANK,
    paymentTerms: snapshot?.paymentTerms ?? '',
    footer: snapshot?.footer ?? '',
    items: invoice.items ?? [],
  }
}

export function buildDraftView(args: {
  payload: InvoicePayload
  advocate: Advocate
  company: Company
  template: InvoiceTemplate
  bank: BankSettings
  paymentTerms: string
  footer: string
}): InvoiceView {
  const { payload, advocate, company, template, bank, paymentTerms, footer } = args
  const config = template.templateConfiguration
  const metadata: InvoiceMetadata = { ...(payload.metadata ?? {}) }
  const inputItems: InvoiceItemInput[] = payload.items ?? []
  const totals = computeInvoiceTotals(
    config,
    inputItems.map((item) => ({
      quantity: Number(item.quantity ?? 1),
      rate: Number(item.rate ?? 0),
      extraFields: { ...(item.extraFields ?? {}) },
    })),
    metadata,
  )
  const items: InvoiceItem[] = inputItems.map((item, index) => ({
    id: -(index + 1),
    position: index + 1,
    serialNumber: index + 1,
    borrowerName: item.borrowerName ?? '',
    loanNumber: item.loanNumber ?? '',
    caseNumber: item.caseNumber ?? '',
    orderDate: item.orderDate ?? '',
    location: item.location ?? '',
    description: item.description ?? '',
    quantity: Number(item.quantity ?? 1),
    rate: Number(item.rate ?? 0),
    amount: totals.amounts[index] ?? 0,
    extraFields: { ...(item.extraFields ?? {}) },
  }))
  return {
    invoiceNumber: payload.autoNumber ? payload.invoiceNumber || '(auto-generated on save)' : payload.invoiceNumber,
    invoiceDate: payload.invoiceDate,
    billingPeriod: payload.billingPeriod ?? '',
    referenceNumber: payload.referenceNumber ?? '',
    notes: payload.notes ?? '',
    isSample: false,
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    metadata: { ...metadata, taxMode: totals.taxMode, taxRate: totals.taxRate },
    template: metadata.invoiceTitle ? { ...config, title: metadata.invoiceTitle } : config,
    advocate: {
      name: advocate.name,
      qualification: advocate.qualification,
      address: advocate.address,
      phone: advocate.phone,
      email: advocate.email,
      panNumber: advocate.panNumber,
    },
    company: {
      name: company.name,
      shortName: company.shortName,
      address: company.address,
      contactDetails: company.contactDetails,
      gstin: company.gstin,
    },
    bank,
    paymentTerms,
    footer,
    items,
  }
}
