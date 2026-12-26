import type {
  Advocate,
  BankSettings,
  Company,
  InvoiceSnapshot,
  InvoiceTemplate,
  TemplateConfig,
} from './types/index.js'

interface SnapshotSource {
  advocate: Pick<Advocate, 'name' | 'qualification' | 'address' | 'phone' | 'email' | 'panNumber'>
  company: Pick<Company, 'name' | 'shortName' | 'address' | 'contactDetails' | 'gstin'>
  template: TemplateConfig
  bank: BankSettings
  paymentTerms: string
  footer: string
  generatedAt?: string
}

export function buildInvoiceSnapshot(source: SnapshotSource): InvoiceSnapshot {
  return {
    advocate: {
      name: source.advocate.name || '',
      qualification: source.advocate.qualification || '',
      address: source.advocate.address || '',
      phone: source.advocate.phone || '',
      email: source.advocate.email || '',
      panNumber: source.advocate.panNumber || '',
    },
    company: {
      name: source.company.name || '',
      shortName: source.company.shortName || '',
      address: source.company.address || '',
      contactDetails: source.company.contactDetails || '',
      gstin: source.company.gstin || '',
    },
    template: source.template,
    bank: { ...source.bank },
    paymentTerms: source.paymentTerms || '',
    footer: source.footer || '',
    generatedAt: source.generatedAt ?? new Date().toISOString(),
  }
}

export function snapshotFromInvoiceTemplate(template: InvoiceTemplate): TemplateConfig {
  return template.templateConfiguration
}
