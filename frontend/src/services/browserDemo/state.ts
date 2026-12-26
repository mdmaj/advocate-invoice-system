import type {
  Advocate,
  AppSettings,
  Company,
  Expense,
  Invoice,
  InvoiceAuditLog,
  InvoiceItem,
  InvoiceMetadata,
  InvoiceTemplate,
  PaymentStatus,
} from '@advocatedesk/shared'
import {
  buildInvoiceNumber,
  buildInvoiceSnapshot,
  computeInvoiceTotals,
  computeItemAmount,
  documentTypeForTemplate,
  initialsFromName,
  monthShortFromIso,
  paymentStatusFor,
  reimbursementTemplateConfigForCompany,
  templateConfigForCompany,
} from '@advocatedesk/shared'

export const BROWSER_DEMO_STORAGE_KEY = 'advocatedesk.browserDemo.v1'
export const BROWSER_DEMO_SAFETY_KEY = 'advocatedesk.browserDemo.safety.v1'
export const BROWSER_DEMO_SCHEMA = 'advocatedesk-browser-demo'
export const BROWSER_DEMO_VERSION = 1

export const BROWSER_DEMO_DATA_DIRECTORY = 'This browser only (localStorage on this device)'
export const BROWSER_DEMO_DATABASE_PATH = `localStorage: ${BROWSER_DEMO_STORAGE_KEY}`
export const BROWSER_DEMO_PDF_DIRECTORY = 'Browser print dialog (Save as PDF)'

export type StoredAdvocate = Omit<
  Advocate,
  'invoiceCount' | 'totalBilled' | 'pendingAmount' | 'amountReceived' | 'companies'
>

export type StoredCompany = Omit<Company, 'invoiceCount' | 'totalBilled' | 'advocates' | 'templates'> & {
  advocateIds: number[]
}

export type StoredInvoice = Omit<
  Invoice,
  | 'advocateName'
  | 'advocateQualification'
  | 'companyName'
  | 'companyShortName'
  | 'templateName'
  | 'templateConfiguration'
  | 'itemCount'
>

export interface BrowserDemoState {
  schema: typeof BROWSER_DEMO_SCHEMA
  version: typeof BROWSER_DEMO_VERSION
  nextIds: {
    advocate: number
    company: number
    template: number
    invoice: number
    item: number
    audit: number
    expense: number
  }
  advocates: StoredAdvocate[]
  companies: StoredCompany[]
  templates: InvoiceTemplate[]
  invoices: StoredInvoice[]
  sequences: Record<string, number>
  expenses: Expense[]
  settings: AppSettings
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function todayIso(): string {
  const today = new Date()
  return new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

function dateDaysAgo(daysAgo: number): string {
  const date = new Date()
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() - daysAgo)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function timestampFor(date: string, time: string): string {
  return `${date}T${time}.000Z`
}

export function sequenceKey(advocateId: number, companyId: number, year: number, month: string, prefix: string): string {
  return `${advocateId}:${companyId}:${year}:${month}:${prefix}`
}

const DEMO_BANK = {
  accountHolder: 'AdvocateDesk (Browser Demo)',
  accountNumber: '000000000000',
  bankName: 'Demo Bank – Current Account',
  ifsc: 'DEMO0000001',
  branch: 'Nagpur (Demo)',
}

const DEMO_PAYMENT_TERMS = 'Payment due within 15 days from the date of invoice.'
const DEMO_FOOTER = 'Browser demo invoice · Stored only in this browser · Not valid for billing.'

function seedSettings(): AppSettings {
  return {
    general: {
      applicationName: 'AdvocateDesk',
      businessName: 'AdvocateDesk',
      tagline: 'Advocate Invoice Management',
      currency: 'INR',
      dateFormat: 'DD/MM/YYYY',
    },
    numbering: {
      pattern: '{advocate}/{month}/{seq:2}/{year}',
      manualEntryEnabled: true,
      sequenceStart: 1,
    },
    invoice: {
      defaultTaxMode: 'none',
      defaultTaxRate: 0,
      defaultPaymentTerms: DEMO_PAYMENT_TERMS,
      defaultFooter: DEMO_FOOTER,
      defaultNotes: '',
    },
    bank: { ...DEMO_BANK },
    security: { lockEnabled: false, hasPin: false },
  }
}

interface AdvocateSeed {
  id: number
  name: string
  qualification: string
  address: string
  phone: string
  email: string
  panNumber: string
}

const ADVOCATE_SEEDS: AdvocateSeed[] = [
  {
    id: 1,
    name: 'Noor Mohammad',
    qualification: 'B.A., LL.B., LL.M.',
    address: 'Flat No. 506 & 507, Panchminar Apartment, Byramji Town, Nagpur – 440013.',
    phone: '7620144709, 8975890867',
    email: 'advnoor5@gmail.com',
    panNumber: 'EMAPM8667R',
  },
  {
    id: 2,
    name: 'Samrin Saniyal',
    qualification: 'B.A., LL.B.',
    address: '86, Nasir Colony, Uppalwadi, Kamptee Road, Nagpur – 440026.',
    phone: '7620144709, 8975890867',
    email: 'advocatesamreensaniyal@gmail.com',
    panNumber: 'JFTPS4148G',
  },
]

interface CompanySeed {
  id: number
  name: string
  shortName: string
  category: string
  address: string
  contactDetails: string
  gstin: string
  templateKey: string
  advocateIds: number[]
}

const COMPANY_SEEDS: CompanySeed[] = [
  {
    id: 1,
    name: 'Assets Care & Reconstruction Enterprise Ltd.',
    shortName: 'ACRE',
    category: 'Asset Reconstruction Company',
    address: '101, Kalpataru Infinia, Plot B, Near Grand Hyatt, Santacruz (East), Mumbai – 400051, Maharashtra.',
    contactDetails: '',
    gstin: '27AAECA3175B2Z1',
    templateKey: 'acre',
    advocateIds: [1],
  },
  {
    id: 2,
    name: 'AU Small Finance Bank Ltd.',
    shortName: 'AU Bank',
    category: 'Small Finance Bank',
    address: '5th Floor, Kanakia Zillion, E Wing, Jn of CST and Lal Bahadur Shastri Marg, Kurla West, Mumbai – 400070.',
    contactDetails: '',
    gstin: '',
    templateKey: 'au-bank',
    advocateIds: [2],
  },
  {
    id: 3,
    name: 'Vastu Housing Finance Corporation Ltd.',
    shortName: 'Vastu',
    category: 'Housing Finance',
    address: 'Shop No. 1, 2, 3, Plot No. 15, Mangalam Shri Krupa Apartment, Kamptee Road, Nagpur – 440014.',
    contactDetails: '',
    gstin: '',
    templateKey: 'vastu',
    advocateIds: [2],
  },
  {
    id: 4,
    name: 'Niwas Housing Finance Limited',
    shortName: 'Niwas',
    category: 'Housing Finance',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocateIds: [1],
  },
]

interface InvoiceItemSeed {
  borrowerName?: string
  loanNumber?: string
  caseNumber?: string
  orderDate?: string
  location?: string
  description: string
  quantity?: number
  rate: number
  extraFields?: Record<string, string | number>
}

interface InvoiceSeed {
  date: string
  advocateId: number
  companyId: number
  documentType: 'tax' | 'reimbursement'
  documentStatus: Invoice['documentStatus']
  amountReceived?: number
  metadata?: InvoiceMetadata
  notes?: string
  billingPeriod?: string
  referenceNumber?: string
  items: InvoiceItemSeed[]
}

function seedInvoiceDefinitions(): InvoiceSeed[] {
  return [
    {
      date: dateDaysAgo(48),
      advocateId: 1,
      companyId: 1,
      documentType: 'tax',
      documentStatus: 'finalized',
      metadata: { taxMode: 'none', taxRate: 0 },
      items: [
        {
          borrowerName: 'Ritesh Vijay Durne',
          loanNumber: 'TRUST-158-IDFC-48924776',
          orderDate: dateDaysAgo(95),
          description: 'SEC. 14 ORDERS',
          rate: 15000,
        },
        {
          borrowerName: 'Paresh Ganesh Nitnaware',
          loanNumber: 'TRUST-158-IDFC-13620924',
          orderDate: dateDaysAgo(95),
          description: 'SEC. 14 ORDERS',
          rate: 15000,
        },
        {
          borrowerName: 'Anant Mahadeorao Kharde',
          loanNumber: '406DHH80405691',
          orderDate: dateDaysAgo(72),
          description: 'SEC. 14 ORDERS',
          rate: 15000,
        },
      ],
    },
    {
      date: dateDaysAgo(34),
      advocateId: 1,
      companyId: 4,
      documentType: 'tax',
      documentStatus: 'finalized',
      amountReceived: 15000,
      metadata: { taxMode: 'none', taxRate: 0 },
      items: [
        {
          borrowerName: 'M/s Kapil Farsan',
          loanNumber: 'L9001060130801411',
          caseNumber: 'Cri.M.A No.4079/26',
          orderDate: dateDaysAgo(40),
          location: 'NAGPUR',
          description: 'ARTICLE 14 ORDER',
          rate: 10000,
        },
        {
          borrowerName: 'M/s Baba Taj Hotel',
          loanNumber: 'L9001060130803197',
          caseNumber: 'Cri.M.A No.4071/26',
          orderDate: dateDaysAgo(38),
          location: 'NAGPUR',
          description: 'POSSESSION',
          rate: 20000,
        },
      ],
    },
    {
      date: dateDaysAgo(20),
      advocateId: 2,
      companyId: 3,
      documentType: 'tax',
      documentStatus: 'finalized',
      metadata: { taxMode: 'none', taxRate: 0 },
      items: [{ loanNumber: 'VASTU-20451', description: 'PROFESSIONAL FEES', rate: 40000 }],
    },
    {
      date: dateDaysAgo(18),
      advocateId: 2,
      companyId: 3,
      documentType: 'reimbursement',
      documentStatus: 'finalized',
      amountReceived: 28079,
      metadata: { taxMode: 'none', taxRate: 0 },
      items: [
        { loanNumber: 'VASTU-20451', description: 'COURT COMMISSIONER RECEIPT', rate: 10000 },
        { loanNumber: 'VASTU-20451', description: 'POLICE RECEIPT', rate: 18079 },
      ],
    },
    {
      date: dateDaysAgo(2),
      advocateId: 2,
      companyId: 2,
      documentType: 'reimbursement',
      documentStatus: 'draft',
      metadata: { taxMode: 'none', taxRate: 0 },
      items: [
        {
          borrowerName: 'M/s MD Enviro',
          loanNumber: 'L9001060141579689',
          caseNumber: 'Cri.M.A No.4080/26',
          location: 'NAGPUR',
          description: 'BAILIFF RECEIPT',
          rate: 1551,
        },
        {
          borrowerName: 'M/s MD Enviro',
          loanNumber: 'L9001060141579689',
          caseNumber: 'Cri.M.A No.4080/26',
          location: 'NAGPUR',
          description: 'VEHICLE CHARGES',
          rate: 2500,
        },
      ],
    },
  ]
}

interface ExpenseSeed {
  id: number
  title: string
  category: string
  expenseDate: string
  amount: number
  paymentMethod: string
  description: string
  advocateId: number | null
}

function expenseSeedDefinitions(): ExpenseSeed[] {
  return [
    {
      id: 1,
      title: 'Court fee – Section 14 application',
      category: 'Court Fees',
      expenseDate: dateDaysAgo(40),
      amount: 2500,
      paymentMethod: 'UPI',
      description: 'Court fee paid for Section 14 application filing.',
      advocateId: 1,
    },
    {
      id: 2,
      title: 'Travel – possession execution',
      category: 'Travel',
      expenseDate: dateDaysAgo(26),
      amount: 1800,
      paymentMethod: 'Cash',
      description: 'Travel to site for possession execution.',
      advocateId: 2,
    },
    {
      id: 3,
      title: 'Printing and stationery',
      category: 'Printing & Stationery',
      expenseDate: dateDaysAgo(5),
      amount: 950,
      paymentMethod: 'UPI',
      description: 'Printing of notices and court documents.',
      advocateId: null,
    },
  ]
}

export function createSeedState(): BrowserDemoState {
  const demoStamp = new Date().toISOString()
  const settings = seedSettings()

  const templates: InvoiceTemplate[] = []
  let nextTemplateId = 0
  for (const company of COMPANY_SEEDS) {
    const primary = templateConfigForCompany(company.templateKey)
    const reimbursement = reimbursementTemplateConfigForCompany(company.templateKey)
    templates.push(
      {
        id: ++nextTemplateId,
        companyId: company.id,
        templateName: primary.label,
        templateConfiguration: primary,
        isDefault: true,
        createdAt: demoStamp,
        updatedAt: demoStamp,
      },
      {
        id: ++nextTemplateId,
        companyId: company.id,
        templateName: reimbursement.label,
        templateConfiguration: reimbursement,
        isDefault: false,
        createdAt: demoStamp,
        updatedAt: demoStamp,
      },
    )
  }

  const advocates: StoredAdvocate[] = ADVOCATE_SEEDS.map((seed) => ({
    ...seed,
    status: 'active',
    createdAt: demoStamp,
    updatedAt: demoStamp,
  }))

  const companies: StoredCompany[] = COMPANY_SEEDS.map((seed) => ({
    id: seed.id,
    name: seed.name,
    shortName: seed.shortName,
    category: seed.category,
    address: seed.address,
    contactDetails: seed.contactDetails,
    gstin: seed.gstin,
    templateKey: seed.templateKey,
    status: 'active',
    advocateIds: [...seed.advocateIds],
    createdAt: demoStamp,
    updatedAt: demoStamp,
  }))

  const sequences: Record<string, number> = {}
  const sequenceByAdvocateMonth = new Map<string, number>()
  let nextItemId = 0
  let nextAuditId = 0
  const invoices: StoredInvoice[] = seedInvoiceDefinitions().map((seed, index) => {
    const invoiceId = index + 1
    const advocate = ADVOCATE_SEEDS.find((item) => item.id === seed.advocateId)
    const company = COMPANY_SEEDS.find((item) => item.id === seed.companyId)
    const companyTemplates = templates.filter((item) => item.companyId === seed.companyId)
    const template =
      companyTemplates.find(
        (item) =>
          (documentTypeForTemplate(item.templateConfiguration) === 'reimbursement') ===
          (seed.documentType === 'reimbursement'),
      ) ?? companyTemplates[0]
    if (!advocate || !company || !template) throw new Error('Invalid browser demo seed data.')

    const config = template.templateConfiguration
    const metadata: InvoiceMetadata = { ...(seed.metadata ?? {}) }
    const items: InvoiceItem[] = seed.items.map((item, itemIndex) => {
      const quantity = item.quantity ?? 1
      const extraFields = { ...(item.extraFields ?? {}) }
      return {
        id: ++nextItemId,
        position: itemIndex + 1,
        serialNumber: itemIndex + 1,
        borrowerName: item.borrowerName ?? '',
        loanNumber: item.loanNumber ?? '',
        caseNumber: item.caseNumber ?? '',
        orderDate: item.orderDate ?? '',
        location: item.location ?? '',
        description: item.description,
        quantity,
        rate: item.rate,
        amount: computeItemAmount(config.format, { quantity, rate: item.rate, extraFields }),
        extraFields,
      }
    })
    const totals = computeInvoiceTotals(config, items, metadata)
    const amountReceived =
      seed.documentStatus === 'draft' ? 0 : Math.min(seed.amountReceived ?? 0, totals.totalAmount)
    const paymentStatus: PaymentStatus = paymentStatusFor(totals.totalAmount, amountReceived)

    const monthKey = seed.date.slice(0, 7)
    const month = monthShortFromIso(seed.date)
    const year = Number(seed.date.slice(0, 4))
    const advocateMonthKey = `${advocate.id}:${monthKey}`
    const sequenceNumber = (sequenceByAdvocateMonth.get(advocateMonthKey) ?? 0) + 1
    sequenceByAdvocateMonth.set(advocateMonthKey, sequenceNumber)
    const initials = initialsFromName(advocate.name)
    const companyCode = company.shortName.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || initials
    const invoiceNumber = buildInvoiceNumber(settings.numbering.pattern, {
      advocateInitials: initials,
      month,
      year,
      sequence: sequenceNumber,
      companyCode,
    })
    sequences[sequenceKey(advocate.id, company.id, year, month, `${initials}/${month}`)] = sequenceNumber

    const snapshot = buildInvoiceSnapshot({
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
      template: config,
      bank: settings.bank,
      paymentTerms: settings.invoice.defaultPaymentTerms,
      footer: settings.invoice.defaultFooter,
      generatedAt: timestampFor(seed.date, '09:00:00'),
    })

    const auditLogs: InvoiceAuditLog[] = [
      {
        id: ++nextAuditId,
        invoiceId,
        action: 'created',
        previousValue: null,
        newValue: { itemCount: items.length, totalAmount: totals.totalAmount },
        createdAt: timestampFor(seed.date, '09:00:00'),
      },
    ]
    if (seed.documentStatus === 'finalized') {
      auditLogs.push({
        id: ++nextAuditId,
        invoiceId,
        action: 'finalized',
        previousValue: null,
        newValue: { totalAmount: totals.totalAmount },
        createdAt: timestampFor(seed.date, '10:00:00'),
      })
    }
    if (amountReceived > 0) {
      auditLogs.push({
        id: ++nextAuditId,
        invoiceId,
        action: 'payment_recorded',
        previousValue: { amountReceived: 0, paymentStatus: 'unpaid' },
        newValue: {
          amountReceived,
          paymentStatus,
          paymentAmount: amountReceived,
          note: 'Browser demo seed payment',
        },
        createdAt: timestampFor(seed.date, '11:00:00'),
      })
    }

    return {
      id: invoiceId,
      invoiceNumber,
      advocateId: advocate.id,
      companyId: company.id,
      templateId: template.id,
      invoiceDate: seed.date,
      billingPeriod: seed.billingPeriod ?? '',
      referenceNumber: seed.referenceNumber ?? '',
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      amountReceived,
      documentStatus: seed.documentStatus,
      paymentStatus,
      notes: seed.notes ?? '',
      metadata: { ...metadata, taxMode: totals.taxMode, taxRate: totals.taxRate },
      snapshot,
      isSample: false,
      lastPdfPath: '',
      createdAt: timestampFor(seed.date, '09:00:00'),
      updatedAt: timestampFor(seed.date, '11:00:00'),
      items,
      auditLogs,
    }
  })

  const expenses: Expense[] = expenseSeedDefinitions().map((seed) => {
    const timestamp = timestampFor(seed.expenseDate, '09:00:00')
    return {
      id: seed.id,
      title: seed.title,
      category: seed.category,
      expenseDate: seed.expenseDate,
      amount: seed.amount,
      paymentMethod: seed.paymentMethod,
      description: seed.description,
      advocateId: seed.advocateId,
      advocateName: '',
      status: 'active',
      createdAt: timestamp,
      updatedAt: timestamp,
    }
  })

  return {
    schema: BROWSER_DEMO_SCHEMA,
    version: BROWSER_DEMO_VERSION,
    nextIds: {
      advocate: ADVOCATE_SEEDS.length + 1,
      company: COMPANY_SEEDS.length + 1,
      template: nextTemplateId + 1,
      invoice: invoices.length + 1,
      item: nextItemId + 1,
      audit: nextAuditId + 1,
      expense: expenses.length + 1,
    },
    advocates,
    companies,
    templates,
    invoices,
    sequences,
    expenses,
    settings,
  }
}

export function isBrowserDemoState(value: unknown): value is BrowserDemoState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const data = value as Partial<BrowserDemoState>
  if (data.schema !== BROWSER_DEMO_SCHEMA || data.version !== BROWSER_DEMO_VERSION) return false
  if (!Array.isArray(data.advocates) || !Array.isArray(data.companies) || !Array.isArray(data.templates)) return false
  if (!Array.isArray(data.invoices) || !Array.isArray(data.expenses)) return false
  if (!data.settings || typeof data.settings !== 'object') return false
  if (!data.sequences || typeof data.sequences !== 'object' || Array.isArray(data.sequences)) return false
  if (!data.nextIds || typeof data.nextIds !== 'object') return false
  return true
}

let memoryState: BrowserDemoState | null = null

function browserStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    return window.localStorage
  } catch {
    return null
  }
}

export function loadState(): BrowserDemoState {
  const storage = browserStorage()
  if (!storage) {
    if (!memoryState) memoryState = createSeedState()
    return clone(memoryState)
  }

  try {
    const raw = storage.getItem(BROWSER_DEMO_STORAGE_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (isBrowserDemoState(parsed)) {
        memoryState = parsed
        return clone(parsed)
      }
    }
  } catch {
    // Corrupt or inaccessible storage: fall through to seed below.
  }

  const seed = createSeedState()
  memoryState = seed
  try {
    storage.setItem(BROWSER_DEMO_STORAGE_KEY, JSON.stringify(seed))
  } catch {
    // Seed still works in memory; mutations will report the storage failure.
  }
  return clone(seed)
}

export function saveState(state: BrowserDemoState): void {
  const storage = browserStorage()
  if (!storage) {
    throw new Error(
      'Browser local storage is unavailable. The browser demo needs localStorage to save changes on this device.',
    )
  }
  try {
    storage.setItem(BROWSER_DEMO_STORAGE_KEY, JSON.stringify(state))
    memoryState = clone(state)
  } catch {
    throw new Error(
      'Unable to save to browser local storage. The storage may be full or blocked by browser privacy settings.',
    )
  }
}

export function saveSafetyCopy(state: BrowserDemoState): void {
  const storage = browserStorage()
  if (!storage) {
    throw new Error('Browser local storage is unavailable, so a safety copy could not be saved before restoring.')
  }
  try {
    storage.setItem(BROWSER_DEMO_SAFETY_KEY, JSON.stringify(state))
  } catch {
    throw new Error('Unable to save a safety copy in browser local storage. The restore was cancelled.')
  }
}

export function clearMemoryState(): void {
  memoryState = null
}
