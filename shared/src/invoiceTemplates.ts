import type {
  CompanyTemplateOption,
  InvoiceDocumentType,
  InvoiceItem,
  InvoiceMetadata,
  ItemFieldKey,
  ServicePreset,
  TaxMode,
  TemplateConfig,
  TemplateVariant,
} from './types/index.js'

const legalMatterPresets: ServicePreset[] = [
  { label: 'Article 14 Order', description: 'ARTICLE 14 ORDER', defaultRate: 0 },
  { label: 'Possession', description: 'POSSESSION', defaultRate: 0 },
  { label: 'Seizure', description: 'SEIZURE', defaultRate: 0 },
  { label: 'Property', description: 'PROPERTY', defaultRate: 0 },
]

const reimbursementPresets: ServicePreset[] = [
  { label: 'Court Commissioner Receipt', description: 'COURT COMMISSIONER RECEIPT', defaultRate: 10000 },
  { label: 'Police Receipt', description: 'POLICE RECEIPT', defaultRate: 18079 },
  { label: 'Bailiff Receipt', description: 'BAILIFF RECEIPT', defaultRate: 1551 },
  { label: 'Vehicle Charges', description: 'VEHICLE CHARGES', defaultRate: 0 },
  { label: 'Other Reimbursement Expenses', description: 'OTHER REIMBURSEMENT EXPENSES', defaultRate: 0 },
]

const presets = {
  acre: [
    { label: 'Sec. 14 Orders', description: 'SEC. 14 ORDERS', defaultRate: 15000 },
  ],
  adityaBirla: [
    { label: 'Sec. 14 Filing', description: 'BILL FOR SEC.14 FILING', defaultRate: 7500 },
    { label: 'Sec. 14 Order', description: 'BILL FOR SEC.14 ORDER', defaultRate: 7500 },
    {
      label: 'Account Regularized During Possession',
      description: 'BILL FOR A/C REGULARIZED DURING POSSESSION',
      defaultRate: 50000,
    },
    { label: 'Police Receipt', description: 'BILL FOR POLICE RECEIPT', defaultRate: 23665 },
    { label: 'Bailiff Receipt', description: 'BILL FOR BAILIFF RECEIPT', defaultRate: 1551 },
  ],
  auBank: [
    { label: 'Section 14 Order', description: 'SECTION 14 ORDER', defaultRate: 10000 },
    { label: 'Withdrawal', description: 'WITHDRAWAL', defaultRate: 10000 },
  ],
  isarc: [
    {
      label: 'Section 14 Order Taken',
      description: 'SECTION 14 ORDER TAKEN IN',
      defaultRate: 10000,
    },
  ],
  authum: [
    { label: 'Sec. 14 Orders', description: 'SEC. 14 ORDERS', defaultRate: 10000 },
  ],
  mahindra: [
    { label: 'Physical Possession', description: 'BILL FOR PHYSICAL POSSESSION', defaultRate: 15000 },
    { label: 'Professional Fees', description: 'PROFESSIONAL FEES', defaultRate: 15000 },
  ],
  agriwise: [
    { label: 'Professional Fees', description: 'PROFESSIONAL FEES', defaultRate: 25000 },
    { label: 'Misc. Expenses', description: 'MIS. EXPENSES', defaultRate: 15000 },
    { label: 'Bailiff Receipt', description: 'BAILIFF RECEIPT', defaultRate: 1470 },
  ],
  federal: [
    {
      label: 'Sec. 14 Order Application',
      description: 'OBTAINING SEC 14 ORDER (APPLICATION UNDER SECTION 14 OF SARFAESI ACT)',
      defaultRate: 25000,
    },
  ],
  grihum: [
    { label: 'Possession', description: 'POSSESSION TAKEN', defaultRate: 35000 },
    { label: 'Police Protection Receipt', description: 'POLICE PROTECTION RECEIPT', defaultRate: 0 },
    { label: 'Bailiff Receipt', description: 'BAILIFF RECEIPT', defaultRate: 0 },
    { label: 'Vehicle Charges', description: 'VEHICLE CHARGES', defaultRate: 0 },
  ],
  chola: [
    {
      label: 'Professional Fee – Physical Possession',
      description: 'PROFESSIONAL FEE FOR PHYSICAL POSSESSION',
      defaultRate: 25000,
    },
    { label: 'Court Commissioner', description: 'COURT COMMISSIONER', defaultRate: 10000 },
  ],
  sitaara: [
    { label: 'Sec. 14 Filing & Order', description: 'BILL CLAIM FOR SEC-14 FILING & ORDER', defaultRate: 10000 },
    { label: 'Sec. 14 Order', description: 'BILL CLAIM FOR SEC.14 ORDER', defaultRate: 5000 },
    { label: 'Possession', description: 'BILL CLAIM FOR POSSESSION', defaultRate: 40000 },
    { label: 'Sec. 14 Filing', description: 'BILL CLAIM FOR SEC.14 FILING', defaultRate: 5000 },
  ],
  southIndian: [
    { label: 'Professional Fees', description: 'PROFESSIONAL FEES', defaultRate: 50000 },
    { label: 'Misc. Expenses', description: 'MIS. EXPENSES', defaultRate: 50000 },
    { label: 'Other Misc. Expenses', description: 'OTHER MIS. EXPENSES', defaultRate: 50000 },
  ],
  varthana: [
    { label: 'Professional Fee', description: 'PROFESSIONAL FEE', defaultRate: 25000 },
    { label: 'Misc. Expenses with Police', description: 'MISCELLANEOUS EXPENSES WITH POLICE', defaultRate: 30000 },
  ],
  vastu: [
    { label: 'Professional Fees', description: 'PROFESSIONAL FEES', defaultRate: 40000 },
    ...legalMatterPresets,
  ],
  vastuReimbursement: [
    { label: 'Court Commissioner Receipt', description: 'COURT COMMISSIONER RECEIPT', defaultRate: 10000 },
    { label: 'Police Receipt', description: 'POLICE RECEIPT', defaultRate: 18079 },
  ],
  reimbursement: reimbursementPresets,
  homeCredit: [
    {
      label: 'Lok Adalat Notices & Camp – Nagpur',
      description:
        'Professional fees for issuance of notices for Lok Adalat and conducting Lok Adalat at - Nagpur',
      defaultRate: 120,
    },
  ],
  indusind: [
    { label: 'Physical Possession', description: 'Physical Possession', defaultRate: 40000 },
    { label: 'SARFAESI - Sec. 14', description: 'SARF/Sec. 14', defaultRate: 25000 },
  ],
  standard: legalMatterPresets,
} satisfies Record<string, ServicePreset[]>

const base = (overrides: Partial<TemplateConfig> & Pick<TemplateConfig, 'label' | 'description'>): TemplateConfig => ({
  format: 'classic',
  variant: 'standard',
  documentType: 'tax',
  title: 'TAX INVOICE',
  descriptionLabel: 'Description of Service',
  itemFields: [],
  defaultDescription: '',
  defaultRate: 0,
  defaultQuantity: 1,
  rateLabel: 'Fees',
  quantityLabel: 'Quantity',
  defaultTaxMode: 'none',
  servicePresets: presets.standard,
  ...overrides,
})

export const TEMPLATE_CONFIGS: Record<string, TemplateConfig> = {
  acre: base({
    variant: 'acre',
    label: 'ACRE – Sec. 14 Orders Tax Invoice',
    description: 'ACRE tax invoice with borrower, loan number and Section 14 order date per entry.',
    descriptionLabel: 'Service Description',
    itemFields: ['borrowerName', 'loanNumber', 'orderDate'],
    defaultDescription: 'SEC. 14 ORDERS',
    defaultRate: 15000,
    rateLabel: 'Fees',
    servicePresets: presets.acre,
  }),
  'aditya-birla': base({
    variant: 'aditya-birla',
    label: 'Aditya Birla – Service Based Tax Invoice',
    description: 'Service-wise tax invoice supporting Sec. 14 filing/order, possession, police and bailiff receipts.',
    descriptionLabel: 'Description of Service',
    itemFields: ['borrowerName', 'loanNumber', 'orderDate'],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.adityaBirla,
    identityConflict: {
      sourceAdvocateName: 'Noor Mohammad / Samrin Saniyal',
      message:
        'The source Aditya Birla document has a stationery/header discrepancy: the header mentions Adv. Noor Mohammad while the invoice content identifies Adv. Samrin Saniyal. Confirm which advocate identity this invoice should use.',
    },
    notes: [
      'Service combinations are optional – add only the services actually rendered.',
      'Advocate identity must be confirmed because the source stationery and invoice content differ.',
    ],
  }),
  'au-bank': base({
    variant: 'au-bank',
    label: 'AU Small Finance Bank – Sec. 14 / Withdrawal Tax Invoice',
    description: 'Entry-wise AU Bank tax invoice with borrower, LAN, order/withdrawal date, case number and location.',
    descriptionLabel: 'Service Description',
    itemFields: ['borrowerName', 'loanNumber', 'orderDate', 'dateType', 'caseNumber', 'location'],
    defaultDescription: 'SECTION 14 ORDER',
    defaultRate: 10000,
    rateLabel: 'Fees',
    servicePresets: presets.auBank,
  }),
  'home-credit': base({
    format: 'home-credit',
    variant: 'home-credit',
    label: 'Home Credit – Legal Bill Letter with Annexure A',
    description: 'Letter-style legal bill for Lok Adalat / notice work with Annexure A payout grid and expenses.',
    descriptionLabel: 'Particulars',
    itemFields: ['payoutGrid', 'campCharges', 'miscExpenses', 'courtFee'],
    defaultDescription:
      'Professional fees for issuance of notices for Lok Adalat and conducting Lok Adalat at - Nagpur',
    defaultRate: 120,
    rateLabel: 'Payout Grid @ per Notice',
    quantityLabel: 'No. of Cases',
    servicePresets: presets.homeCredit,
    requiresBillingPeriod: true,
  }),
  indusind: base({
    format: 'indusind',
    variant: 'indusind',
    label: 'IndusInd Bank – Corporate Vendor Invoice',
    description: 'Corporate vendor invoice with product, service type, fee per case, number of cases and payout amount.',
    descriptionLabel: 'Particulars',
    itemFields: ['product', 'serviceType', 'stampDuty'],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fee Per Case',
    quantityLabel: 'No. of Cases',
    servicePresets: presets.indusind,
  }),
  agriwise: base({
    label: 'Agriwise – Case & Loan Wise Tax Invoice',
    description: 'Tax invoice with case number and loan number columns and service/expense line items.',
    itemFields: ['caseNumber', 'loanNumber'],
    defaultDescription: 'PROFESSIONAL FEES',
    defaultRate: 25000,
    rateLabel: 'Fees',
    servicePresets: presets.agriwise,
  }),
  authum: base({
    variant: 'standard',
    label: 'Authum – Sec. 14 Orders Tax Invoice',
    description: 'Sec. 14 order entries composed with borrower, loan number and order date.',
    itemFields: ['borrowerName', 'loanNumber', 'orderDate'],
    defaultDescription: 'SEC. 14 ORDERS',
    defaultRate: 10000,
    rateLabel: 'Fees',
    servicePresets: presets.authum,
  }),
  federal: base({
    label: 'Federal Bank – SARFAESI Tax Invoice',
    description: 'Description-led tax invoice for SARFAESI / Section 14 order applications.',
    itemFields: [],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.federal,
  }),
  grihum: base({
    label: 'Grihum Housing – Possession & Receipts Tax Invoice',
    description: 'Possession fees and reimbursement receipts with quantity, fees and totals.',
    itemFields: [],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.grihum,
  }),
  isarc: base({
    label: 'ISARC – Sec. 14 Order Tax Invoice',
    description: 'Section 14 entries composed with borrower, LAN and location.',
    itemFields: ['borrowerName', 'loanNumber', 'location'],
    defaultDescription: 'SECTION 14 ORDER TAKEN IN',
    defaultRate: 10000,
    rateLabel: 'Fees',
    servicePresets: presets.isarc,
  }),
  mahindra: base({
    label: 'Mahindra Rural Housing – Possession Tax Invoice',
    description: 'Possession matters with case number, quantity, fees and totals.',
    itemFields: ['caseNumber'],
    defaultDescription: 'PROFESSIONAL FEES',
    defaultRate: 15000,
    rateLabel: 'Fees',
    servicePresets: presets.mahindra,
  }),
  chola: base({
    label: 'Cholamandalam – Region / Branch Wise Tax Invoice',
    description: 'Region, branch and loan-number based tax invoice for possession and commissioner fees.',
    itemFields: ['region', 'branch', 'loanNumber'],
    defaultDescription: 'PROFESSIONAL FEE FOR PHYSICAL POSSESSION',
    defaultRate: 25000,
    rateLabel: 'Fees',
    servicePresets: presets.chola,
  }),
  sitaara: base({
    label: 'Sitaara Housing – Loan Wise Tax Invoice',
    description: 'Loan-number based service invoice for filing, orders and possession.',
    itemFields: ['loanNumber'],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.sitaara,
  }),
  'south-indian': base({
    label: 'South Indian Bank – Possession & Expenses Tax Invoice',
    description: 'Description-led invoice for possession professional fees and miscellaneous expenses.',
    itemFields: [],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.southIndian,
  }),
  varthana: base({
    label: 'Varthana – Professional Fees Tax Invoice',
    description: 'Description-led invoice for professional fees and miscellaneous expenses.',
    itemFields: [],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.varthana,
  }),
  vastu: base({
    label: 'Vastu Housing – Tax Invoice',
    description: 'Loan-number based tax invoice for possession professional fees and other services.',
    itemFields: ['loanNumber'],
    defaultDescription: 'PROFESSIONAL FEES',
    defaultRate: 40000,
    rateLabel: 'Fees',
    servicePresets: presets.vastu,
  }),
  'vastu-reimbursement': base({
    documentType: 'reimbursement',
    label: 'Vastu Housing – Reimbursement Invoice',
    description: 'Reimbursement invoice for court commissioner, police and other receipts.',
    title: 'REIMBURSEMENT INVOICE',
    itemFields: ['loanNumber'],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.vastuReimbursement,
  }),
  reimbursement: base({
    documentType: 'reimbursement',
    label: 'Reimbursement Invoice',
    description: 'Reimbursement invoice for court commissioner, police, bailiff and other out-of-pocket receipts.',
    title: 'REIMBURSEMENT INVOICE',
    descriptionLabel: 'Description of Reimbursement',
    itemFields: ['borrowerName', 'loanNumber', 'caseNumber', 'location'],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.reimbursement,
  }),
  standard: base({
    label: 'Standard Tax Invoice',
    description: 'General tax invoice with optional borrower, loan, case, order date and location details.',
    itemFields: ['borrowerName', 'loanNumber', 'caseNumber', 'orderDate', 'location'],
    defaultDescription: '',
    defaultRate: 0,
    rateLabel: 'Fees',
    servicePresets: presets.standard,
  }),
}

export const COMPANY_TEMPLATE_OPTIONS: CompanyTemplateOption[] = [
  { key: 'standard', label: 'Standard Tax Invoice', description: TEMPLATE_CONFIGS.standard.description, format: 'classic', variant: 'standard' },
  { key: 'acre', label: 'ACRE – Sec. 14 Orders', description: TEMPLATE_CONFIGS.acre.description, format: 'classic', variant: 'acre' },
  { key: 'aditya-birla', label: 'Aditya Birla – Service Based', description: TEMPLATE_CONFIGS['aditya-birla'].description, format: 'classic', variant: 'aditya-birla' },
  { key: 'au-bank', label: 'AU Bank – Sec. 14 / Withdrawal', description: TEMPLATE_CONFIGS['au-bank'].description, format: 'classic', variant: 'au-bank' },
  { key: 'home-credit', label: 'Home Credit – Legal Bill Letter', description: TEMPLATE_CONFIGS['home-credit'].description, format: 'home-credit', variant: 'home-credit' },
  { key: 'indusind', label: 'IndusInd – Corporate Vendor Invoice', description: TEMPLATE_CONFIGS.indusind.description, format: 'indusind', variant: 'indusind' },
  { key: 'vastu', label: 'Vastu Housing – Tax Invoice', description: TEMPLATE_CONFIGS.vastu.description, format: 'classic', variant: 'standard' },
  { key: 'vastu-reimbursement', label: 'Vastu Housing – Reimbursement Invoice', description: TEMPLATE_CONFIGS['vastu-reimbursement'].description, format: 'classic', variant: 'standard' },
  { key: 'chola', label: 'Cholamandalam – Region / Branch Wise', description: TEMPLATE_CONFIGS.chola.description, format: 'classic', variant: 'standard' },
  { key: 'agriwise', label: 'Agriwise – Case & Loan Wise', description: TEMPLATE_CONFIGS.agriwise.description, format: 'classic', variant: 'standard' },
  { key: 'authum', label: 'Authum – Sec. 14 Orders', description: TEMPLATE_CONFIGS.authum.description, format: 'classic', variant: 'standard' },
  { key: 'federal', label: 'Federal Bank – SARFAESI', description: TEMPLATE_CONFIGS.federal.description, format: 'classic', variant: 'standard' },
  { key: 'grihum', label: 'Grihum Housing – Possession & Receipts', description: TEMPLATE_CONFIGS.grihum.description, format: 'classic', variant: 'standard' },
  { key: 'isarc', label: 'ISARC – Sec. 14 Order', description: TEMPLATE_CONFIGS.isarc.description, format: 'classic', variant: 'standard' },
  { key: 'mahindra', label: 'Mahindra Rural Housing – Possession', description: TEMPLATE_CONFIGS.mahindra.description, format: 'classic', variant: 'standard' },
  { key: 'sitaara', label: 'Sitaara Housing – Loan Wise', description: TEMPLATE_CONFIGS.sitaara.description, format: 'classic', variant: 'standard' },
  { key: 'south-indian', label: 'South Indian Bank – Possession & Expenses', description: TEMPLATE_CONFIGS['south-indian'].description, format: 'classic', variant: 'standard' },
  { key: 'varthana', label: 'Varthana – Professional Fees', description: TEMPLATE_CONFIGS.varthana.description, format: 'classic', variant: 'standard' },
]

export function getTemplateConfig(key: string): TemplateConfig {
  return TEMPLATE_CONFIGS[key] ?? TEMPLATE_CONFIGS.standard
}

function cloneTemplateConfig(config: TemplateConfig): TemplateConfig {
  return {
    ...config,
    itemFields: [...config.itemFields],
    servicePresets: config.servicePresets.map((preset) => ({
      ...preset,
      ...(preset.extraFields ? { extraFields: { ...preset.extraFields } } : {}),
    })),
  }
}

/** Resolves the companion Reimbursement Invoice configuration for a company. */
export function reimbursementTemplateConfigForCompany(companyTemplateKey: string): TemplateConfig {
  return cloneTemplateConfig(
    companyTemplateKey === 'vastu' ? TEMPLATE_CONFIGS['vastu-reimbursement'] : TEMPLATE_CONFIGS.reimbursement,
  )
}

export function templateConfigForCompany(
  key: string,
  options?: { reimbursement?: boolean; title?: string },
): TemplateConfig {
  if (options?.reimbursement) {
    return key === 'vastu-reimbursement'
      ? cloneTemplateConfig(TEMPLATE_CONFIGS['vastu-reimbursement'])
      : cloneTemplateConfig(TEMPLATE_CONFIGS.reimbursement)
  }
  const config = getTemplateConfig(key)
  return {
    ...cloneTemplateConfig(config),
    ...(options?.title ? { title: options.title } : {}),
  }
}

/** Classifies an invoice template as a tax invoice or reimbursement invoice. */
export function documentTypeForTemplate(
  config?: Pick<TemplateConfig, 'documentType' | 'title'> | null,
): InvoiceDocumentType {
  if (config?.documentType === 'reimbursement') return 'reimbursement'
  if (config?.documentType === 'tax') return 'tax'
  return /reimburs/i.test(config?.title ?? '') ? 'reimbursement' : 'tax'
}

export function documentTypeLabel(type: InvoiceDocumentType): string {
  return type === 'reimbursement' ? 'Reimbursement Invoice' : 'Tax Invoice'
}

export function getTemplateKeyForVariant(variant: TemplateVariant, templateKey?: string): string {
  if (templateKey && TEMPLATE_CONFIGS[templateKey]) return templateKey
  return { acre: 'acre', 'aditya-birla': 'aditya-birla', 'au-bank': 'au-bank', 'home-credit': 'home-credit', indusind: 'indusind', standard: 'standard' }[variant]
}

export const ITEM_FIELD_META: Record<ItemFieldKey, { label: string; placeholder: string; type?: 'text' | 'date' | 'select' | 'number' }> = {
  borrowerName: { label: 'Borrower / Client Name', placeholder: 'e.g. Ritesh Vijay Durne' },
  loanNumber: { label: 'Loan Account Number / LAN', placeholder: 'e.g. TRUST-158-IDFC-48924776' },
  orderDate: { label: 'Order / Withdrawal Date', placeholder: 'DD/MM/YYYY or YYYY-MM-DD', type: 'date' },
  dateType: { label: 'Date Type', placeholder: 'Select', type: 'select' },
  caseNumber: { label: 'Case Number', placeholder: 'e.g. Cri.M.A. No. 4079/26' },
  location: { label: 'Location', placeholder: 'e.g. Nagpur' },
  region: { label: 'Region', placeholder: 'e.g. MH 4' },
  branch: { label: 'Branch', placeholder: 'e.g. AMRAVATI HL' },
  product: { label: 'Product', placeholder: 'e.g. LAP' },
  serviceType: { label: 'Type of Service', placeholder: 'e.g. SARF/Physical Possession' },
  stampDuty: { label: 'Stamp Duty / Court Fees', placeholder: '0', type: 'number' },
  payoutGrid: { label: 'Payout Grid @ per Notice', placeholder: '0', type: 'number' },
  campCharges: { label: 'LA Camp Charges', placeholder: '0', type: 'number' },
  miscExpenses: { label: 'Misc. Expenses (with proof)', placeholder: '0', type: 'number' },
  courtFee: { label: 'Court Fee', placeholder: '0', type: 'number' },
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/,/g, '').trim())
    return Number.isFinite(parsed) ? parsed : fallback
  }
  return fallback
}

export function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}

export function getExtraString(item: Pick<InvoiceItem, 'extraFields'>, key: string): string {
  const value = item.extraFields?.[key]
  return value === undefined || value === null ? '' : String(value)
}

export function getExtraNumber(item: Pick<InvoiceItem, 'extraFields'>, key: string): number {
  return num(item.extraFields?.[key], 0)
}

export function computeItemAmount(format: TemplateConfig['format'], item: Pick<InvoiceItem, 'quantity' | 'rate' | 'extraFields'>): number {
  const quantity = num(item.quantity)
  const rate = num(item.rate)
  if (format === 'home-credit') {
    const payoutGrid = item.extraFields?.payoutGrid !== undefined ? getExtraNumber(item, 'payoutGrid') : rate
    return roundMoney(
      quantity * payoutGrid +
        getExtraNumber(item, 'campCharges') +
        getExtraNumber(item, 'miscExpenses') +
        getExtraNumber(item, 'courtFee'),
    )
  }
  if (format === 'indusind') {
    return roundMoney(quantity * rate + getExtraNumber(item, 'stampDuty'))
  }
  return roundMoney(quantity * rate)
}

export function computeInvoiceTotals(
  config: TemplateConfig,
  items: Pick<InvoiceItem, 'quantity' | 'rate' | 'extraFields'>[],
  metadata: InvoiceMetadata,
): { amounts: number[]; subtotal: number; taxAmount: number; totalAmount: number; taxMode: TaxMode; taxRate: number } {
  const amounts = items.map((item) => computeItemAmount(config.format, item))
  const subtotal = roundMoney(amounts.reduce((sum, value) => sum + value, 0))
  const taxMode: TaxMode = metadata.taxMode === 'cgst_sgst' || metadata.taxMode === 'igst' || metadata.taxMode === 'none'
    ? metadata.taxMode
    : config.defaultTaxMode
  const taxRate = taxMode === 'none' ? 0 : Math.min(100, Math.max(0, num(metadata.taxRate, 0)))
  const taxAmount = roundMoney((subtotal * taxRate) / 100)
  return { amounts, subtotal, taxAmount, totalAmount: roundMoney(subtotal + taxAmount), taxMode, taxRate }
}

export function paymentStatusFor(total: number, received: number): 'unpaid' | 'partially_paid' | 'paid' {
  if (received <= 0) return 'unpaid'
  if (received + 0.005 >= total) return 'paid'
  return 'partially_paid'
}

export function initialsFromName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return 'AD'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
}

export function monthShortFromIso(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(date.getTime())) return 'JAN'
  return ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][date.getMonth()]
}

export function buildInvoiceNumber(
  pattern: string,
  parts: { advocateInitials: string; month: string; year: number; sequence: number; companyCode?: string },
): string {
  return pattern
    .replace(/\{advocate\}/gi, parts.advocateInitials.toUpperCase())
    .replace(/\{month\}/gi, parts.month.toUpperCase())
    .replace(/\{seq(?::(\d+))?\}/gi, (_match, width: string | undefined) =>
      String(parts.sequence).padStart(width ? Number(width) : 2, '0'),
    )
    .replace(/\{year\}/gi, String(parts.year))
    .replace(/\{company\}/gi, (parts.companyCode ?? parts.advocateInitials).toUpperCase())
}
