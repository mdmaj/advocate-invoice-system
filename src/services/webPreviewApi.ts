import type {
  Advocate,
  AppInfo,
  AppSettings,
  AuthStatus,
  Company,
  DashboardData,
  Expense,
  ExpenseFilters,
  ExpenseListResult,
  Invoice,
  InvoiceAuditLog,
  InvoiceFilters,
  InvoiceItem,
  InvoiceMetadata,
  InvoiceTemplate,
  MonthlyBilling,
  PaymentStatus,
  ReportColumn,
  ReportFilters,
  ReportResult,
  ReportType,
} from '../types'
import type { AdvocateDeskApi } from '../types/api'
import { buildInvoiceSnapshot } from '../shared/invoiceSnapshot'
import {
  buildInvoiceNumber,
  computeInvoiceTotals,
  computeItemAmount,
  documentTypeForTemplate,
  initialsFromName,
  monthShortFromIso,
  paymentStatusFor,
  reimbursementTemplateConfigForCompany,
  roundMoney,
  templateConfigForCompany,
} from '../shared/invoiceTemplates'

/**
 * Browser-only adapter used when the Electron preload bridge is unavailable
 * (for example a Vercel web deployment). It exposes read-only demonstration
 * data entirely in the renderer and never touches Node.js, Electron IPC or a
 * live database. Mutating/file operations reject with a friendly message.
 */
export const WEB_PREVIEW_UNSUPPORTED_MESSAGE =
  'Web Preview is a read-only browser demonstration. Install and open the AdvocateDesk desktop app for live records, editing, PDF export, printing and backups.'

export class WebPreviewUnsupportedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WebPreviewUnsupportedError'
  }
}

function unsupported<T>(action: string): Promise<T> {
  return Promise.reject(
    new WebPreviewUnsupportedError(
      `Web Preview is read-only in the browser. ${action} is available in the AdvocateDesk desktop app.`,
    ),
  )
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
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

const DEMO_TIMESTAMP = timestampFor(dateDaysAgo(60), '09:00:00')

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

const demoBank = {
  accountHolder: 'AdvocateDesk (Demo)',
  accountNumber: '000000000000',
  bankName: 'Demo Bank – Current Account',
  ifsc: 'DEMO0000001',
  branch: 'Nagpur (Demo)',
}

const demoPaymentTerms = 'Payment due within 15 days from the date of invoice.'
const demoFooter = 'Web Preview demonstration invoice · Not valid for billing.'

const DEMO_SETTINGS: AppSettings = {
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
    defaultPaymentTerms: demoPaymentTerms,
    defaultFooter: demoFooter,
    defaultNotes: '',
  },
  bank: demoBank,
  security: {
    lockEnabled: false,
    hasPin: false,
  },
}

function buildTemplate(
  id: number,
  companyId: number,
  templateName: string,
  configuration: InvoiceTemplate['templateConfiguration'],
  isDefault: boolean,
): InvoiceTemplate {
  return {
    id,
    companyId,
    templateName,
    templateConfiguration: configuration,
    isDefault,
    createdAt: DEMO_TIMESTAMP,
    updatedAt: DEMO_TIMESTAMP,
  }
}

const templatesByCompany = new Map<number, InvoiceTemplate[]>()
{
  let templateId = 0
  for (const company of COMPANY_SEEDS) {
    const primaryConfig = templateConfigForCompany(company.templateKey)
    const reimbursementConfig = reimbursementTemplateConfigForCompany(company.templateKey)
    templatesByCompany.set(company.id, [
      buildTemplate(++templateId, company.id, primaryConfig.label, primaryConfig, true),
      buildTemplate(++templateId, company.id, reimbursementConfig.label, reimbursementConfig, false),
    ])
  }
}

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

function buildDemoInvoices(): Invoice[] {
  const seeds: InvoiceSeed[] = [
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
      items: [
        {
          loanNumber: 'VASTU-20451',
          description: 'PROFESSIONAL FEES',
          rate: 40000,
        },
      ],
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
        {
          loanNumber: 'VASTU-20451',
          description: 'COURT COMMISSIONER RECEIPT',
          rate: 10000,
        },
        {
          loanNumber: 'VASTU-20451',
          description: 'POLICE RECEIPT',
          rate: 18079,
        },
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

  const sequenceByAdvocateMonth = new Map<string, number>()
  let invoiceId = 0
  let itemId = 0
  let logId = 0

  return seeds.map((seed) => {
    invoiceId += 1
    const advocate = ADVOCATE_SEEDS.find((item) => item.id === seed.advocateId)
    const company = COMPANY_SEEDS.find((item) => item.id === seed.companyId)
    const templates = templatesByCompany.get(seed.companyId) ?? []
    const template =
      templates.find(
        (item) =>
          (documentTypeForTemplate(item.templateConfiguration) === 'reimbursement') ===
          (seed.documentType === 'reimbursement'),
      ) ?? templates[0]
    if (!advocate || !company || !template) throw new Error('Invalid Web Preview demo data.')

    const config = template.templateConfiguration
    const metadata: InvoiceMetadata = { ...(seed.metadata ?? {}) }
    const items: InvoiceItem[] = seed.items.map((item, index) => {
      itemId += 1
      const quantity = item.quantity ?? 1
      const extraFields = { ...(item.extraFields ?? {}) }
      return {
        id: itemId,
        position: index + 1,
        serialNumber: index + 1,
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
    const amountReceived = seed.documentStatus === 'draft' ? 0 : Math.min(seed.amountReceived ?? 0, totals.totalAmount)
    const paymentStatus: PaymentStatus = paymentStatusFor(totals.totalAmount, amountReceived)
    const monthKey = seed.date.slice(0, 7)
    const sequenceKey = `${advocate.id}:${monthKey}`
    const sequence = (sequenceByAdvocateMonth.get(sequenceKey) ?? 0) + 1
    sequenceByAdvocateMonth.set(sequenceKey, sequence)
    const year = Number(seed.date.slice(0, 4))
    const invoiceNumber = buildInvoiceNumber(DEMO_SETTINGS.numbering.pattern, {
      advocateInitials: initialsFromName(advocate.name),
      month: monthShortFromIso(seed.date),
      year,
      sequence,
      companyCode: company.shortName.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || initialsFromName(advocate.name),
    })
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
      bank: demoBank,
      paymentTerms: demoPaymentTerms,
      footer: demoFooter,
      generatedAt: timestampFor(seed.date, '09:00:00'),
    })

    const auditLogs: InvoiceAuditLog[] = []
    logId += 1
    auditLogs.push({
      id: logId,
      invoiceId,
      action: 'created',
      previousValue: null,
      newValue: { itemCount: items.length, totalAmount: totals.totalAmount },
      createdAt: timestampFor(seed.date, '09:00:00'),
    })

    if (seed.documentStatus === 'finalized') {
      logId += 1
      auditLogs.push({
        id: logId,
        invoiceId,
        action: 'finalized',
        previousValue: null,
        newValue: { totalAmount: totals.totalAmount },
        createdAt: timestampFor(seed.date, '10:00:00'),
      })
    }

    if (amountReceived > 0) {
      logId += 1
      auditLogs.push({
        id: logId,
        invoiceId,
        action: 'payment_recorded',
        previousValue: { amountReceived: 0 },
        newValue: {
          amountReceived,
          paymentAmount: amountReceived,
          note: 'Web Preview demonstration payment',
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
      metadata: {
        ...metadata,
        taxMode: totals.taxMode,
        taxRate: totals.taxRate,
        webPreviewDemo: true,
      },
      snapshot,
      isSample: false,
      lastPdfPath: '',
      createdAt: timestampFor(seed.date, '09:00:00'),
      updatedAt: timestampFor(seed.date, '11:00:00'),
      advocateName: advocate.name,
      advocateQualification: advocate.qualification,
      companyName: company.name,
      companyShortName: company.shortName,
      templateName: template.templateName,
      templateConfiguration: config,
      itemCount: items.length,
      items,
      auditLogs,
    }
  })
}

const DEMO_INVOICES: Invoice[] = buildDemoInvoices()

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

const EXPENSE_SEEDS: ExpenseSeed[] = [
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

const DEMO_EXPENSES: Expense[] = EXPENSE_SEEDS.map((seed) => {
  const advocate = seed.advocateId ? ADVOCATE_SEEDS.find((item) => item.id === seed.advocateId) : undefined
  const timestamp = timestampFor(seed.expenseDate, '09:00:00')
  return {
    ...seed,
    advocateName: advocate?.name ?? '',
    status: 'active',
    createdAt: timestamp,
    updatedAt: timestamp,
  }
})

function buildAdvocates(): Advocate[] {
  const companies = buildCompanies()
  return ADVOCATE_SEEDS.map((seed) => {
    const invoices = DEMO_INVOICES.filter(
      (invoice) => invoice.advocateId === seed.id && invoice.documentStatus !== 'cancelled',
    )
    const totalBilled = roundMoney(invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0))
    const amountReceived = roundMoney(invoices.reduce((sum, invoice) => sum + invoice.amountReceived, 0))
    const pendingAmount = roundMoney(
      invoices.reduce((sum, invoice) => sum + Math.max(0, invoice.totalAmount - invoice.amountReceived), 0),
    )
    return {
      ...seed,
      status: 'active',
      invoiceCount: invoices.length,
      totalBilled,
      pendingAmount,
      amountReceived,
      companies: companies
        .filter((company) => company.advocates.some((advocate) => advocate.id === seed.id))
        .map((company) => ({
          id: company.id,
          name: company.name,
          shortName: company.shortName,
          category: company.category,
        })),
      createdAt: DEMO_TIMESTAMP,
      updatedAt: DEMO_TIMESTAMP,
    }
  })
}

function buildCompanies(): Company[] {
  return COMPANY_SEEDS.map((seed) => {
    const invoices = DEMO_INVOICES.filter(
      (invoice) => invoice.companyId === seed.id && invoice.documentStatus !== 'cancelled',
    )
    return {
      id: seed.id,
      name: seed.name,
      shortName: seed.shortName,
      category: seed.category,
      address: seed.address,
      contactDetails: seed.contactDetails,
      gstin: seed.gstin,
      templateKey: seed.templateKey,
      status: 'active',
      invoiceCount: invoices.length,
      totalBilled: roundMoney(invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
      advocates: seed.advocateIds.flatMap((advocateId) => {
        const advocate = ADVOCATE_SEEDS.find((item) => item.id === advocateId)
        return advocate ? [{ id: advocate.id, name: advocate.name, qualification: advocate.qualification }] : []
      }),
      templates: (templatesByCompany.get(seed.id) ?? []).map((template) => clone(template)),
      createdAt: DEMO_TIMESTAMP,
      updatedAt: DEMO_TIMESTAMP,
    }
  })
}

function listInvoices(filters?: InvoiceFilters): Invoice[] {
  const query = filters ?? {}
  let invoices = [...DEMO_INVOICES]

  if (query.advocateId !== undefined && query.advocateId !== null) {
    invoices = invoices.filter((invoice) => invoice.advocateId === query.advocateId)
  }
  if (query.companyId !== undefined && query.companyId !== null) {
    invoices = invoices.filter((invoice) => invoice.companyId === query.companyId)
  }
  if (query.documentStatus && query.documentStatus !== 'all') {
    invoices = invoices.filter((invoice) => invoice.documentStatus === query.documentStatus)
  }
  if (query.paymentStatus && query.paymentStatus !== 'all') {
    invoices = invoices.filter((invoice) => invoice.paymentStatus === query.paymentStatus)
  }
  if (query.startDate) {
    invoices = invoices.filter((invoice) => invoice.invoiceDate >= query.startDate!)
  }
  if (query.endDate) {
    invoices = invoices.filter((invoice) => invoice.invoiceDate <= query.endDate!)
  }
  const term = query.search?.trim().toLowerCase()
  if (term) {
    invoices = invoices.filter((invoice) => {
      const haystack = [
        invoice.invoiceNumber,
        invoice.advocateName,
        invoice.companyName,
        invoice.companyShortName,
        invoice.referenceNumber,
        invoice.notes,
        ...invoice.items.flatMap((item) => [
          item.borrowerName,
          item.loanNumber,
          item.caseNumber,
          item.location,
          item.description,
        ]),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(term)
    })
  }

  switch (query.sort ?? 'newest') {
    case 'oldest':
      invoices.sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate) || a.id - b.id)
      break
    case 'amount_desc':
      invoices.sort((a, b) => b.totalAmount - a.totalAmount || b.id - a.id)
      break
    case 'amount_asc':
      invoices.sort((a, b) => a.totalAmount - b.totalAmount || a.id - b.id)
      break
    case 'newest':
    default:
      invoices.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate) || b.id - a.id)
      break
  }
  return invoices
}

function buildDashboard(): DashboardData {
  const invoices = listInvoices()
  const activeInvoices = invoices.filter((invoice) => invoice.documentStatus !== 'cancelled')
  const advocates = buildAdvocates()
  const companies = buildCompanies()
  const totalBilled = roundMoney(activeInvoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0))
  const amountReceived = roundMoney(activeInvoices.reduce((sum, invoice) => sum + invoice.amountReceived, 0))
  const pendingAmount = roundMoney(
    activeInvoices.reduce((sum, invoice) => sum + Math.max(0, invoice.totalAmount - invoice.amountReceived), 0),
  )

  const now = new Date()
  const monthlyBilling: MonthlyBilling[] = []
  for (let offset = 5; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    const monthInvoices = activeInvoices.filter((invoice) => invoice.invoiceDate.startsWith(key))
    monthlyBilling.push({
      month: key,
      label: date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
      billed: roundMoney(monthInvoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0)),
      received: roundMoney(monthInvoices.reduce((sum, invoice) => sum + invoice.amountReceived, 0)),
      count: monthInvoices.length,
    })
  }

  return {
    stats: {
      totalAdvocates: advocates.length,
      activeAdvocates: advocates.filter((advocate) => advocate.status === 'active').length,
      totalCompanies: companies.length,
      activeCompanies: companies.filter((company) => company.status === 'active').length,
      totalInvoices: activeInvoices.length,
      totalBilled,
      amountReceived,
      pendingAmount,
      draftInvoices: activeInvoices.filter((invoice) => invoice.documentStatus === 'draft').length,
      finalizedInvoices: activeInvoices.filter((invoice) => invoice.documentStatus === 'finalized').length,
      paidInvoices: activeInvoices.filter((invoice) => invoice.paymentStatus === 'paid').length,
      partialInvoices: activeInvoices.filter((invoice) => invoice.paymentStatus === 'partially_paid').length,
      unpaidInvoices: activeInvoices.filter((invoice) => invoice.paymentStatus === 'unpaid').length,
    },
    recentInvoices: invoices.slice(0, 5),
    advocateSummaries: advocates.map((advocate) => ({
      id: advocate.id,
      name: advocate.name,
      qualification: advocate.qualification,
      initials: initialsFromName(advocate.name),
      invoiceCount: advocate.invoiceCount,
      totalBilled: advocate.totalBilled,
      amountReceived: advocate.amountReceived,
      pendingAmount: advocate.pendingAmount,
    })),
    companySummaries: companies.map((company) => ({
      id: company.id,
      name: company.name,
      shortName: company.shortName,
      invoiceCount: company.invoiceCount,
      totalBilled: company.totalBilled,
    })),
    monthlyBilling,
  }
}

function listExpenses(filters?: ExpenseFilters): ExpenseListResult {
  const query = filters ?? {}
  const status = query.status ?? 'active'
  let expenses = [...DEMO_EXPENSES]
  if (status !== 'all') expenses = expenses.filter((expense) => expense.status === status)
  if (query.category) expenses = expenses.filter((expense) => expense.category === query.category)
  if (query.advocateId !== undefined && query.advocateId !== null) {
    expenses = expenses.filter((expense) => expense.advocateId === query.advocateId)
  }
  if (query.startDate) expenses = expenses.filter((expense) => expense.expenseDate >= query.startDate!)
  if (query.endDate) expenses = expenses.filter((expense) => expense.expenseDate <= query.endDate!)
  const term = query.search?.trim().toLowerCase()
  if (term) {
    expenses = expenses.filter((expense) =>
      [expense.title, expense.category, expense.description, expense.paymentMethod, expense.advocateName]
        .join(' ')
        .toLowerCase()
        .includes(term),
    )
  }
  expenses.sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id)

  const active = expenses.filter((expense) => expense.status === 'active')
  const now = new Date()
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const byCategoryMap = new Map<string, { category: string; amount: number; count: number }>()
  for (const expense of active) {
    const current = byCategoryMap.get(expense.category) ?? { category: expense.category, amount: 0, count: 0 }
    current.amount = roundMoney(current.amount + expense.amount)
    current.count += 1
    byCategoryMap.set(expense.category, current)
  }

  return {
    expenses: expenses.map((expense) => clone(expense)),
    summary: {
      total: roundMoney(active.reduce((sum, expense) => sum + expense.amount, 0)),
      thisMonth: roundMoney(
        active
          .filter((expense) => expense.expenseDate.startsWith(currentMonth))
          .reduce((sum, expense) => sum + expense.amount, 0),
      ),
      count: active.length,
      byCategory: [...byCategoryMap.values()].sort((a, b) => b.amount - a.amount),
    },
  }
}

const REPORT_TITLES: Record<ReportType, string> = {
  'advocate-billing': 'Advocate-wise Billing Report',
  'company-billing': 'Company-wise Billing Report',
  monthly: 'Monthly Invoice Report',
  yearly: 'Yearly Invoice Report',
  'paid-invoices': 'Paid Invoices Report',
  'pending-invoices': 'Pending Invoices Report',
  expenses: 'Expense Report',
  'total-revenue': 'Total Revenue Report',
}

function inr(value: number): string {
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(value))}`
}

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(year, (monthNumber || 1) - 1, 1)
  return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
}

function reportNotes(rowCount: number, extra?: string): string[] {
  const notes = [
    `Web Preview demonstration report based on ${rowCount} demo record${rowCount === 1 ? '' : 's'}. No live database is connected in the browser.`,
  ]
  if (extra) notes.push(extra)
  return notes
}

function reportInvoices(filters: ReportFilters): Invoice[] {
  return DEMO_INVOICES.filter((invoice) => {
    if (invoice.documentStatus === 'cancelled') return false
    if (filters.startDate && invoice.invoiceDate < filters.startDate) return false
    if (filters.endDate && invoice.invoiceDate > filters.endDate) return false
    if (filters.advocateId !== undefined && filters.advocateId !== null && invoice.advocateId !== filters.advocateId) {
      return false
    }
    if (filters.companyId !== undefined && filters.companyId !== null && invoice.companyId !== filters.companyId) {
      return false
    }
    if (
      filters.paymentStatus &&
      filters.paymentStatus !== 'all' &&
      invoice.paymentStatus !== filters.paymentStatus
    ) {
      return false
    }
    return true
  })
}

function buildReportResult(
  type: ReportType,
  filters: ReportFilters,
  summary: ReportResult['summary'],
  columns: ReportColumn[],
  rows: Record<string, string | number>[],
  totals: Record<string, number>,
  notes: string[],
): ReportResult {
  return {
    type,
    title: REPORT_TITLES[type],
    generatedAt: new Date().toISOString(),
    filters,
    summary,
    columns,
    rows,
    totals,
    notes,
  }
}

function groupedInvoiceReport(
  type: ReportType,
  filters: ReportFilters,
  group: 'advocate' | 'company' | 'month' | 'year',
): ReportResult {
  const invoices = reportInvoices(filters)
  const grouped = new Map<
    string,
    { key: string; label: string; invoice_count: number; billed: number; received: number; outstanding: number }
  >()
  for (const invoice of invoices) {
    const key =
      group === 'advocate'
        ? invoice.advocateName
        : group === 'company'
          ? invoice.companyName
          : group === 'month'
            ? invoice.invoiceDate.slice(0, 7)
            : invoice.invoiceDate.slice(0, 4)
    const label = group === 'month' ? monthLabel(key) : key
    const current = grouped.get(key) ?? {
      key,
      label,
      invoice_count: 0,
      billed: 0,
      received: 0,
      outstanding: 0,
    }
    current.invoice_count += 1
    current.billed += invoice.totalAmount
    current.received += invoice.amountReceived
    current.outstanding += Math.max(0, invoice.totalAmount - invoice.amountReceived)
    grouped.set(key, current)
  }

  const groupedRows = [...grouped.values()]
  if (group === 'month' || group === 'year') {
    groupedRows.sort((a, b) => a.key.localeCompare(b.key))
  } else {
    groupedRows.sort((a, b) => b.billed - a.billed)
  }

  const keyLabel = group === 'advocate' ? 'advocate' : group === 'company' ? 'company' : group === 'month' ? 'month' : 'year'
  const labelTitle = group === 'advocate' ? 'Advocate' : group === 'company' ? 'Company / Bank' : group === 'month' ? 'Month' : 'Year'
  const columns: ReportColumn[] = [
    { key: 'label', label: labelTitle, align: 'left' },
    { key: 'invoice_count', label: 'Invoices', align: 'right', format: 'number' },
    { key: 'billed', label: 'Billed Amount', align: 'right', format: 'currency' },
    { key: 'received', label: 'Amount Received', align: 'right', format: 'currency' },
    { key: 'outstanding', label: 'Outstanding', align: 'right', format: 'currency' },
  ]
  const rows: Record<string, string | number>[] = groupedRows.map((row) => ({
    label: row.label,
    [keyLabel]: row.label,
    invoice_count: row.invoice_count,
    billed: roundMoney(row.billed),
    received: roundMoney(row.received),
    outstanding: roundMoney(row.outstanding),
  }))
  const totals = {
    invoice_count: groupedRows.reduce((sum, row) => sum + row.invoice_count, 0),
    billed: roundMoney(groupedRows.reduce((sum, row) => sum + row.billed, 0)),
    received: roundMoney(groupedRows.reduce((sum, row) => sum + row.received, 0)),
    outstanding: roundMoney(groupedRows.reduce((sum, row) => sum + row.outstanding, 0)),
  }
  const summary: ReportResult['summary'] = [
    { label: 'Total Billed', value: inr(totals.billed) },
    { label: 'Amount Received', value: inr(totals.received), tone: 'positive' },
    { label: 'Outstanding', value: inr(totals.outstanding), tone: 'warning' },
    { label: 'Invoices', value: String(totals.invoice_count) },
  ]
  return buildReportResult(
    type,
    filters,
    summary,
    columns,
    rows,
    totals,
    reportNotes(
      totals.invoice_count,
      group === 'month' || group === 'year' ? 'Grouped by invoice date.' : undefined,
    ),
  )
}

function invoiceListReport(type: ReportType, filters: ReportFilters, mode: 'paid' | 'pending'): ReportResult {
  const invoices = reportInvoices(filters).filter(
    (invoice) =>
      invoice.documentStatus === 'finalized' &&
      (mode === 'paid' ? invoice.paymentStatus === 'paid' : invoice.paymentStatus !== 'paid'),
  )
  const rows: Record<string, string | number>[] = [...invoices]
    .sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate) || b.id - a.id)
    .map((invoice) => ({
      invoice_number: invoice.invoiceNumber,
      invoice_date: invoice.invoiceDate,
      advocate: invoice.advocateName,
      company: invoice.companyName,
      total_amount: roundMoney(invoice.totalAmount),
      amount_received: roundMoney(invoice.amountReceived),
      balance: roundMoney(Math.max(0, invoice.totalAmount - invoice.amountReceived)),
      payment_status: invoice.paymentStatus.replace('_', ' '),
    }))
  const columns: ReportColumn[] =
    mode === 'paid'
      ? [
          { key: 'invoice_number', label: 'Invoice No.', align: 'left' },
          { key: 'invoice_date', label: 'Invoice Date', align: 'left', format: 'date' },
          { key: 'advocate', label: 'Advocate', align: 'left' },
          { key: 'company', label: 'Company / Bank', align: 'left' },
          { key: 'total_amount', label: 'Invoice Total', align: 'right', format: 'currency' },
          { key: 'amount_received', label: 'Amount Received', align: 'right', format: 'currency' },
          { key: 'payment_status', label: 'Payment Status', align: 'left' },
        ]
      : [
          { key: 'invoice_number', label: 'Invoice No.', align: 'left' },
          { key: 'invoice_date', label: 'Invoice Date', align: 'left', format: 'date' },
          { key: 'advocate', label: 'Advocate', align: 'left' },
          { key: 'company', label: 'Company / Bank', align: 'left' },
          { key: 'total_amount', label: 'Invoice Total', align: 'right', format: 'currency' },
          { key: 'amount_received', label: 'Received', align: 'right', format: 'currency' },
          { key: 'balance', label: 'Balance Due', align: 'right', format: 'currency' },
          { key: 'payment_status', label: 'Payment Status', align: 'left' },
        ]
  const totals = {
    total_amount: roundMoney(rows.reduce((sum, row) => sum + Number(row.total_amount), 0)),
    amount_received: roundMoney(rows.reduce((sum, row) => sum + Number(row.amount_received), 0)),
    balance: roundMoney(rows.reduce((sum, row) => sum + Number(row.balance), 0)),
    count: rows.length,
  }
  const summary: ReportResult['summary'] =
    mode === 'paid'
      ? [
          { label: 'Paid Invoices', value: String(rows.length), tone: 'positive' },
          { label: 'Total Billed', value: inr(totals.total_amount) },
          { label: 'Amount Received', value: inr(totals.amount_received), tone: 'positive' },
        ]
      : [
          { label: 'Pending Invoices', value: String(rows.length), tone: 'warning' },
          { label: 'Pending Balance', value: inr(totals.balance), tone: 'warning' },
          { label: 'Partially Received', value: inr(totals.amount_received) },
        ]
  return buildReportResult(
    type,
    filters,
    summary,
    columns,
    rows,
    totals,
    reportNotes(rows.length, 'Only finalized invoices are included in the paid/pending invoice report.'),
  )
}

function expenseReport(filters: ReportFilters): ReportResult {
  const expenses = DEMO_EXPENSES.filter((expense) => {
    if (expense.status !== 'active') return false
    if (filters.startDate && expense.expenseDate < filters.startDate) return false
    if (filters.endDate && expense.expenseDate > filters.endDate) return false
    if (filters.advocateId !== undefined && filters.advocateId !== null && expense.advocateId !== filters.advocateId) {
      return false
    }
    return true
  }).sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id)
  const rows: Record<string, string | number>[] = expenses.map((expense) => ({
    expense_date: expense.expenseDate,
    title: expense.title,
    category: expense.category,
    advocate: expense.advocateName || '—',
    payment_method: expense.paymentMethod || '—',
    amount: roundMoney(expense.amount),
  }))
  const total = roundMoney(rows.reduce((sum, row) => sum + Number(row.amount), 0))
  const columns: ReportColumn[] = [
    { key: 'expense_date', label: 'Date', align: 'left', format: 'date' },
    { key: 'title', label: 'Expense Title', align: 'left' },
    { key: 'category', label: 'Category', align: 'left' },
    { key: 'advocate', label: 'Advocate', align: 'left' },
    { key: 'payment_method', label: 'Payment Method', align: 'left' },
    { key: 'amount', label: 'Amount', align: 'right', format: 'currency' },
  ]
  const summary: ReportResult['summary'] = [
    { label: 'Total Expenses', value: inr(total), tone: 'danger' },
    { label: 'Expense Entries', value: String(rows.length) },
    { label: 'Average Expense', value: inr(rows.length ? total / rows.length : 0) },
  ]
  return buildReportResult(
    'expenses',
    filters,
    summary,
    columns,
    rows,
    { amount: total, count: rows.length },
    reportNotes(rows.length, 'Cancelled expenses are excluded.'),
  )
}

function getReport(type: ReportType, rawFilters?: ReportFilters): ReportResult {
  if (!(type in REPORT_TITLES)) throw new Error('Unknown report type.')
  const filters: ReportFilters = rawFilters ? { ...rawFilters } : {}
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    throw new Error('Start date cannot be after end date.')
  }
  switch (type) {
    case 'advocate-billing':
      return groupedInvoiceReport(type, filters, 'advocate')
    case 'company-billing':
      return groupedInvoiceReport(type, filters, 'company')
    case 'monthly':
      return groupedInvoiceReport(type, filters, 'month')
    case 'yearly':
      return groupedInvoiceReport(type, filters, 'year')
    case 'paid-invoices':
      return invoiceListReport(type, filters, 'paid')
    case 'pending-invoices':
      return invoiceListReport(type, filters, 'pending')
    case 'expenses':
      return expenseReport(filters)
    case 'total-revenue':
      return groupedInvoiceReport(type, filters, 'month')
    default:
      throw new Error('Unknown report type.')
  }
}

function previewNextNumber(payload: { advocateId: number; companyId: number; invoiceDate: string }): {
  invoiceNumber: string
  previewOnly: boolean
} {
  const advocate = ADVOCATE_SEEDS.find((item) => item.id === payload.advocateId)
  const company = COMPANY_SEEDS.find((item) => item.id === payload.companyId)
  if (!advocate || !company) throw new Error('Select a valid advocate and company.')
  const date = payload.invoiceDate || dateDaysAgo(0)
  const monthKey = date.slice(0, 7)
  const year = Number(date.slice(0, 4))
  const sequence =
    DEMO_INVOICES.filter(
      (invoice) =>
        invoice.advocateId === advocate.id &&
        invoice.companyId === company.id &&
        invoice.invoiceDate.startsWith(monthKey),
    ).length + 1
  const initials = initialsFromName(advocate.name)
  return {
    invoiceNumber: buildInvoiceNumber(DEMO_SETTINGS.numbering.pattern, {
      advocateInitials: initials,
      month: monthShortFromIso(date),
      year,
      sequence,
      companyCode: company.shortName.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || initials,
    }),
    previewOnly: true,
  }
}

const webAuthStatus: AuthStatus = { lockEnabled: false, hasPin: false, locked: false }

const webInfo: AppInfo = {
  version: '1.0.0 (Web Preview)',
  dataDirectory: 'Not available in Web Preview',
  databasePath: 'Not available in Web Preview',
  pdfDirectory: 'Not available in Web Preview',
  electronVersion: 'Not applicable',
  isDesktop: false,
}

function createWebPreviewApi(): AdvocateDeskApi {
  return {
    app: {
      getInfo: async () => ({ ...webInfo }),
      showItemInFolder: () => unsupported('Showing files in the folder'),
    },
    auth: {
      status: async () => ({ ...webAuthStatus }),
      unlock: async () => ({ ...webAuthStatus }),
      lock: async () => ({ ...webAuthStatus }),
      setPin: () => unsupported('PIN lock changes'),
      disableLock: () => unsupported('PIN lock changes'),
    },
    dashboard: {
      get: async () => clone(buildDashboard()),
    },
    advocates: {
      list: async () => clone(buildAdvocates()),
      get: async (id) => {
        const advocate = buildAdvocates().find((item) => item.id === id)
        if (!advocate) throw new Error('Advocate not found.')
        return clone(advocate)
      },
      create: () => unsupported('Adding advocates'),
      update: () => unsupported('Updating advocates'),
      toggleStatus: () => unsupported('Changing advocate status'),
    },
    companies: {
      list: async () => clone(buildCompanies()),
      listByAdvocate: async (advocateId) =>
        clone(buildCompanies().filter((company) => company.advocates.some((advocate) => advocate.id === advocateId))),
      get: async (id) => {
        const company = buildCompanies().find((item) => item.id === id)
        if (!company) throw new Error('Company not found.')
        return clone(company)
      },
      create: () => unsupported('Adding companies'),
      update: () => unsupported('Updating companies'),
      toggleStatus: () => unsupported('Changing company status'),
      templates: async (companyId) => {
        const templates = templatesByCompany.get(companyId)
        if (!templates) throw new Error('Company not found.')
        return clone(templates)
      },
    },
    invoices: {
      list: async (filters) => clone(listInvoices(filters)),
      get: async (id) => {
        const invoice = DEMO_INVOICES.find((item) => item.id === id)
        if (!invoice) throw new Error('Invoice not found.')
        return clone(invoice)
      },
      create: () => unsupported('Creating invoices'),
      update: () => unsupported('Updating invoices'),
      duplicate: () => unsupported('Duplicating invoices'),
      finalize: () => unsupported('Finalizing invoices'),
      cancel: () => unsupported('Cancelling invoices'),
      recordPayment: () => unsupported('Recording payments'),
      markPaid: () => unsupported('Marking invoices as paid'),
      markUnpaid: () => unsupported('Marking invoices as unpaid'),
      nextNumber: async (payload) => previewNextNumber(payload),
      exportPdf: () => unsupported('Exporting PDFs'),
      saveInstantPdf: () => unsupported('Exporting PDFs'),
      print: () => unsupported('Printing invoices'),
    },
    expenses: {
      list: async (filters) => clone(listExpenses(filters)),
      create: () => unsupported('Adding expenses'),
      update: () => unsupported('Updating expenses'),
      cancel: () => unsupported('Cancelling expenses'),
      restore: () => unsupported('Restoring expenses'),
    },
    reports: {
      get: async (type, filters) => clone(getReport(type, filters)),
      exportPdf: () => unsupported('Exporting report PDFs'),
      print: () => unsupported('Printing reports'),
      saveCsv: () => unsupported('Exporting CSV files'),
    },
    settings: {
      get: async () => clone(DEMO_SETTINGS),
      update: () => unsupported('Saving settings'),
      backup: () => unsupported('Creating backups'),
      restore: () => unsupported('Restoring backups'),
      exportData: () => unsupported('Exporting data'),
      openDataFolder: () => unsupported('Opening the data folder'),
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
