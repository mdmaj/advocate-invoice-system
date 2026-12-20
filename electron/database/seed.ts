import type { Database } from 'sql.js'
import { buildInvoiceSnapshot } from '../../src/shared/invoiceSnapshot'
import { templateConfigForCompany } from '../../src/shared/invoiceTemplates'
import { computeItemAmount, computeInvoiceTotals } from '../../src/shared/invoiceTemplates'
import type { AppSettings, InvoiceItem, InvoiceMetadata, TemplateConfig } from '../../src/types'

type SeedParam = string | number | null

const SEEDED_AT = '2026-01-01T00:00:00.000Z'

function insert(db: Database, sql: string, params: SeedParam[]): number {
  db.run(sql, params)
  const result = db.exec('SELECT last_insert_rowid() AS id')
  return Number(result[0]?.values?.[0]?.[0] ?? 0)
}

function settingValue(settings: AppSettings, key: string): unknown {
  return (settings as unknown as Record<string, unknown>)[key]
}

interface SeedCompany {
  key: string
  name: string
  shortName: string
  category: string
  address: string
  contactDetails: string
  gstin: string
  templateKey: string
  advocates: string[]
  extraTemplates?: { name: string; configKey: string; reimbursement?: boolean; isDefault: boolean }[]
}

const seedCompanies: SeedCompany[] = [
  {
    key: 'acre',
    name: 'Assets Care & Reconstruction Enterprise Ltd.',
    shortName: 'ACRE',
    category: 'Asset Reconstruction Company',
    address: '101, Kalpataru Infinia, Plot B, Near Grand Hyatt, Santacruz (East), Mumbai – 400051, Maharashtra.',
    contactDetails: '',
    gstin: '27AAECA3175B2Z1',
    templateKey: 'acre',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'aditya-birla',
    name: 'Aditya Birla Capital Ltd.',
    shortName: 'Aditya Birla',
    category: 'Financial Services',
    address: 'Genesis Square, Shankar Nagar, WHC Road, Nagpur.',
    contactDetails: '',
    gstin: '',
    templateKey: 'aditya-birla',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'au-bank',
    name: 'AU Small Finance Bank Ltd.',
    shortName: 'AU Bank',
    category: 'Small Finance Bank',
    address:
      '5th Floor, Kanakia Zillion, E Wing, Jn of CST and Lal Bahadur Shastri Marg, Kurla West, Mumbai, Maharashtra – 400070.',
    contactDetails: '',
    gstin: '',
    templateKey: 'au-bank',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'agriwise',
    name: 'Agriwise Finserv Limited',
    shortName: 'Agriwise',
    category: 'NBFC',
    address: 'Medical Square, Nagpur.',
    contactDetails: '',
    gstin: '',
    templateKey: 'agriwise',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'authum',
    name: 'Authum Investment and Infrastructure Limited',
    shortName: 'Authum',
    category: 'Investment & Infrastructure',
    address:
      'The Ruby, 11th Floor, North-West Wing, Plot No. 29, Senapati Bapat Marg, Dadar (West), Mumbai – 400028.',
    contactDetails: '',
    gstin: '27AADCS2471H1ZC',
    templateKey: 'authum',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'federal',
    name: 'The Federal Bank Ltd.',
    shortName: 'Federal Bank',
    category: 'Bank',
    address:
      'Asset Recovery Branch, 134, 13th Floor, Jolly Maker Chamber-8, Nariman Point, Mumbai – 400021.',
    contactDetails: '',
    gstin: '',
    templateKey: 'federal',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'grihum',
    name: 'Grihum Housing Finance Ltd.',
    shortName: 'Grihum',
    category: 'Housing Finance',
    address: '4th Floor, Girish Heights, Near LIC Square, Kamptee Road, Nagpur – 440001.',
    contactDetails: '',
    gstin: '',
    templateKey: 'grihum',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'home-credit',
    name: 'Home Credit India Finance Private Limited',
    shortName: 'Home Credit',
    category: 'NBFC',
    address:
      'GF, 1st, 2nd, 3rd & 4th Floor, Tower A & Tower B, Maruti Industrial Complex, Sewa Tower, Plot No. 19, Sec-18, Maruti Industrial Area, Udyog Vihar, Gurgaon, Haryana – 122015.',
    contactDetails: '',
    gstin: '06AABCR6548L1Z0',
    templateKey: 'home-credit',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'indusind',
    name: 'IndusInd Bank Ltd.',
    shortName: 'IndusInd Bank',
    category: 'Bank',
    address:
      'Tower-I, One Indiabulls Centre, Floor 8, 841 Senapati Bapat Marg, Elphinstone Road, Mumbai, Maharashtra – 400013.',
    contactDetails: '',
    gstin: '27AAACI1314G1Z3',
    templateKey: 'indusind',
    advocates: ['Noor Mohammad', 'Samrin Saniyal'],
  },
  {
    key: 'isarc',
    name: 'India SME Asset Reconstruction Co. Ltd. (ISARC)',
    shortName: 'ISARC',
    category: 'Asset Reconstruction Company',
    address:
      '11th Floor, North-West Wing, The Ruby, Senapati Bapat Marg, Dadar (West), Mumbai – 400028.',
    contactDetails: '',
    gstin: '',
    templateKey: 'isarc',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'mahindra',
    name: 'Mahindra Rural Housing Finance Limited',
    shortName: 'Mahindra Rural',
    category: 'Housing Finance',
    address: 'Mumbai, Maharashtra.',
    contactDetails: '',
    gstin: '',
    templateKey: 'mahindra',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'chola',
    name: 'Cholamandalam Investment and Finance Co. Ltd.',
    shortName: 'Chola',
    category: 'NBFC',
    address: 'Opp. Wockhardt Hospital, Shankar Nagar, Nagpur.',
    contactDetails: '',
    gstin: '',
    templateKey: 'chola',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'sitaara',
    name: 'Sitaara Housing Finance Ltd.',
    shortName: 'Sitaara',
    category: 'Housing Finance',
    address:
      '3rd Floor, Block No. 303-B, Shyam Arcade, Plot No. 55, Gangabai Ghat Road, Garoba Maidan, Nagpur – 440008.',
    contactDetails: '',
    gstin: '',
    templateKey: 'sitaara',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'south-indian',
    name: 'South Indian Bank Ltd.',
    shortName: 'South Indian Bank',
    category: 'Bank',
    address:
      'DO No. 931, Kailash Bhavan, Near Haldiram Day2Day, P.O. Deshpande Layout, Bagadganj, Nagpur – 440008.',
    contactDetails: '',
    gstin: '',
    templateKey: 'south-indian',
    advocates: ['Noor Mohammad', 'Samrin Saniyal'],
  },
  {
    key: 'varthana',
    name: 'Varthana Finance Private Limited',
    shortName: 'Varthana',
    category: 'NBFC',
    address: 'Near Dhantoli Park, Dhantoli, Nagpur.',
    contactDetails: '',
    gstin: '',
    templateKey: 'varthana',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'vastu',
    name: 'Vastu Housing Finance Corporation Ltd.',
    shortName: 'Vastu',
    category: 'Housing Finance',
    address:
      'Shop No. 1, 2, 3, Plot No. 15, Mangalam Shri Krupa Apartment, Kamptee Road, Nagpur – 440014.',
    contactDetails: '',
    gstin: '',
    templateKey: 'vastu',
    advocates: ['Samrin Saniyal'],
    extraTemplates: [
      { name: 'Vastu Housing – Reimbursement Invoice', configKey: 'vastu-reimbursement', reimbursement: true, isDefault: false },
    ],
  },
  {
    key: 'niwas',
    name: 'Niwas Housing Finance Limited',
    shortName: 'Niwas',
    category: 'Housing Finance',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'arcil',
    name: 'Asset Reconstruction Company (India) Limited',
    shortName: 'ARCIL',
    category: 'Asset Reconstruction Company',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'ugro',
    name: 'UGRO Capital',
    shortName: 'UGRO',
    category: 'NBFC',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocates: ['Noor Mohammad'],
  },
  {
    key: 'jana',
    name: 'Jana Small Finance Bank Limited',
    shortName: 'Jana SFB',
    category: 'Small Finance Bank',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'hdfc',
    name: 'HDFC Bank',
    shortName: 'HDFC Bank',
    category: 'Bank',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'gurudev',
    name: 'Gurudev Investment',
    shortName: 'Gurudev',
    category: 'Financial Services',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocates: ['Samrin Saniyal'],
  },
  {
    key: 'edelweiss',
    name: 'Edelweiss Asset Reconstruction Company Limited',
    shortName: 'Edelweiss ARC',
    category: 'Asset Reconstruction Company',
    address: '',
    contactDetails: '',
    gstin: '',
    templateKey: 'standard',
    advocates: ['Samrin Saniyal'],
  },
]

interface SeedItem {
  borrower?: string
  loan?: string
  caseNumber?: string
  orderDate?: string
  location?: string
  description: string
  quantity?: number
  rate: number
  extraFields?: Record<string, string | number>
}

interface SeedInvoice {
  invoiceNumber: string
  date: string
  advocate: string
  companyKey: string
  templateConfig: TemplateConfig
  metadata: InvoiceMetadata
  items: SeedItem[]
  notes?: string
}

const sampleInvoices: SeedInvoice[] = [
  {
    invoiceNumber: 'NM/OCT/01/2026',
    date: '2026-10-04',
    advocate: 'Noor Mohammad',
    companyKey: 'acre',
    templateConfig: templateConfigForCompany('acre'),
    metadata: { taxMode: 'none', taxRate: 0, sample: true },
    items: [
      { borrower: 'Ritesh Vijay Durne', loan: 'TRUST-158-IDFC-48924776 / TRUST-158-IDFC-517209287', orderDate: '2026-06-09', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Paresh Ganesh Nitnaware', loan: 'TRUST-158-IDFC-13620924 / TRUST-158-IDFC-13666027', orderDate: '2026-06-09', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Anant Mahadeorao Kharde', loan: '406DHH80405691 & H406FHL0829838', orderDate: '2026-07-03', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'M/s Liberal Systems', loan: 'MOR002800554780', orderDate: '2026-07-04', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Jeetendra Mithilesh Pandey', loan: 'LNGP19000007497 / LNGP23000048284', orderDate: '2026-08-13', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Late Gautam Shrawanji Telang', loan: 'HNGP23000050612', orderDate: '2026-08-19', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Manish Prakashchandra Sharma', loan: '1193872', orderDate: '2026-09-05', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'M/s MSOFT Computer and Hardware', loan: 'ACRE 173 TRUST : HDB : 13949636 / 7016406', orderDate: '2026-07-10', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Gajanan Laxman Dhage', loan: 'LYAV24000052402', orderDate: '2026-08-18', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Ajay Prakashchandra Jaiswal', loan: 'LYAV220000029746', orderDate: '2026-08-29', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Pradip R Lokahnde', loan: 'H587FLP0341269', orderDate: '2026-09-07', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Tushar Eknathrao Kanarkar', loan: 'CN0000000080331', orderDate: '2026-09-23', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Dashrath Natthu Jadhav', loan: 'CN0000000090583', orderDate: '2026-09-22', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Pawan Ashok Thenge', loan: 'CN0000000084717', orderDate: '2026-09-22', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Rohit Kumar Tiwari', loan: 'LNGP24000063081', orderDate: '2026-09-22', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Pradip Janravji Nimborkar', loan: 'HNGP23000039249', orderDate: '2026-09-17', description: 'SEC. 14 ORDERS', rate: 15000 },
      { borrower: 'Piyush Kishor Unnarkar', loan: 'HYAV23000039933', orderDate: '2026-09-22', description: 'SEC. 14 ORDERS', rate: 15000 },
    ],
  },
  {
    invoiceNumber: 'SS/SEP/03/2026',
    date: '2026-09-25',
    advocate: 'Samrin Saniyal',
    companyKey: 'au-bank',
    templateConfig: templateConfigForCompany('au-bank'),
    metadata: { taxMode: 'none', taxRate: 0, sample: true },
    items: [
      { borrower: 'M/s KAPIL FARSAN', loan: 'L9001060130801411', orderDate: '2026-09-15', caseNumber: 'Cri.M.A No.4079/26', location: 'NAGPUR', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Withdrawn' } },
      { borrower: 'M/s BABA TAJ HOTEL', loan: 'L9001060130803197', orderDate: '2026-09-23', caseNumber: 'Cri.M.A No.4071/26', location: 'NAGPUR', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'M/s MD ENVIRO', loan: 'L9001060141579689', orderDate: '2026-09-15', caseNumber: 'Cri.M.A No.4080/26', location: 'NAGPUR', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'JITENDRA GANESH GOTMARE', loan: 'L9001060135726141', orderDate: '2026-08-19', caseNumber: 'Cri.M.A No.3394/26', location: 'NAGPUR', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'RAHUL BICHAYAT KENDRA', loan: 'L9001060122795903', orderDate: '2026-08-07', caseNumber: 'Cri.M.A No.3390/26', location: 'NAGPUR', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'M/s SHRI SAI KRUPA VIVIDH VASTU BHANDAR', loan: 'L9001060729631142', orderDate: '2026-08-04', caseNumber: 'Cri.M.A No.3347/26', location: 'NAGPUR', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'CHANDRASHEKHAR MAROTRAO DESHKAR', loan: 'L9001060116668278', orderDate: '2026-08-06', caseNumber: 'Cri.M.A No.1499/26', location: 'WARDHA', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'ABDUL SAMAD ABDUL GANI', loan: 'L9001060139522924', orderDate: '2026-09-01', caseNumber: 'Cri.M.A No.902/26', location: 'AMRAVATI', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'RASHTRASHANT ENGINEERING WORKS', loan: 'L9001060130487220', orderDate: '2026-08-12', caseNumber: 'Cri.M.A No.904/26', location: 'AMRAVATI', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
      { borrower: 'SARIKA SHIRBHATE', loan: 'L9001070441933123', orderDate: '2026-07-30', caseNumber: 'Cri.M.A No.886/26', location: 'AMRAVATI', description: 'SECTION 14 ORDER', rate: 10000, extraFields: { dateType: 'Order' } },
    ],
  },
  {
    invoiceNumber: 'SS/DEC/01/2025',
    date: '2025-12-02',
    advocate: 'Samrin Saniyal',
    companyKey: 'aditya-birla',
    templateConfig: templateConfigForCompany('aditya-birla'),
    metadata: { taxMode: 'none', taxRate: 0, identityConflictConfirmed: true, sample: true },
    items: [
      { borrower: 'HKGN ENTERPRISES', loan: 'ABNGPSTS000000855330', orderDate: '2025-08-16', description: 'BILL FOR SEC.14 FILING', rate: 7500 },
      { borrower: 'HKGN ENTERPRISES', loan: 'ABNGPSTS000000855330', orderDate: '2025-08-30', description: 'BILL FOR SEC.14 ORDER', rate: 7500 },
      { description: 'BILL FOR A/C REGULARIZED DURING POSSESSION', orderDate: '2025-09-24', rate: 50000 },
    ],
  },
  {
    invoiceNumber: 'SS/DEC/02/2025',
    date: '2025-12-02',
    advocate: 'Samrin Saniyal',
    companyKey: 'aditya-birla',
    templateConfig: templateConfigForCompany('aditya-birla'),
    metadata: { taxMode: 'none', taxRate: 0, identityConflictConfirmed: true, sample: true },
    items: [
      { borrower: 'HKGN ENTERPRISES', loan: 'ABNGPSTS000000855330', description: 'BILL FOR POLICE RECEIPT', rate: 23665 },
      { borrower: 'HKGN ENTERPRISES', loan: 'ABNGPSTS000000855330', description: 'BILL FOR BAILIFF RECEIPT', rate: 1551 },
    ],
  },
]

export function seedDatabase(db: Database): void {
  const timestamp = SEEDED_AT

  const advocateIds = new Map<string, number>()
  const advocateRows: [string, string, string, string, string, string][] = [
    [
      'Noor Mohammad',
      'B.A., LL.B., LL.M.',
      'Flat No. 506 & 507, Panchminar Apartment, Byramji Town, Nagpur – 440013.',
      '7620144709, 8975890867',
      'advnoor5@gmail.com',
      'EMAPM8667R',
    ],
    [
      'Samrin Saniyal',
      'B.A., LL.B.',
      '86, Nasir Colony, Uppalwadi, Kamptee Road, Nagpur – 440026.',
      '7620144709, 8975890867',
      'advocatesamreensaniyal@gmail.com',
      'JFTPS4148G',
    ],
  ]
  for (const [name, qualification, address, phone, email, pan] of advocateRows) {
    const id = insert(
      db,
      `INSERT INTO advocates (name, qualification, address, phone, email, pan_number, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [name, qualification, address, phone, email, pan, timestamp, timestamp],
    )
    advocateIds.set(name, id)
  }

  const companyIds = new Map<string, number>()
  const templateIds = new Map<string, { id: number; config: TemplateConfig }[]>()

  for (const spec of seedCompanies) {
    const companyId = insert(
      db,
      `INSERT INTO companies (name, short_name, category, address, contact_details, gstin, template_key, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [spec.name, spec.shortName, spec.category, spec.address, spec.contactDetails, spec.gstin, spec.templateKey, timestamp, timestamp],
    )
    companyIds.set(spec.key, companyId)

    for (const advocateName of spec.advocates) {
      const advocateId = advocateIds.get(advocateName)
      if (advocateId) {
        insert(db, 'INSERT INTO advocate_companies (advocate_id, company_id, created_at) VALUES (?, ?, ?)', [advocateId, companyId, timestamp])
      }
    }

    const primaryConfig = templateConfigForCompany(spec.templateKey)
    const primaryId = insert(
      db,
      `INSERT INTO invoice_templates (company_id, template_name, template_configuration, is_default, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
      [companyId, primaryConfig.label, JSON.stringify(primaryConfig), timestamp, timestamp],
    )
    const templateList: { id: number; config: TemplateConfig }[] = [{ id: primaryId, config: primaryConfig }]

    for (const extra of spec.extraTemplates ?? []) {
      const config = templateConfigForCompany(extra.configKey, { reimbursement: extra.reimbursement })
      const id = insert(
        db,
        `INSERT INTO invoice_templates (company_id, template_name, template_configuration, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [companyId, extra.name, JSON.stringify(config), extra.isDefault ? 1 : 0, timestamp, timestamp],
      )
      templateList.push({ id, config })
    }
    templateIds.set(spec.key, templateList)
  }

  const defaultSettings: AppSettings = {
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
      defaultPaymentTerms: 'Payment due within 15 days from the date of invoice.',
      defaultFooter: 'This is a computer-generated invoice.',
      defaultNotes: '',
    },
    bank: {
      accountHolder: 'AdvocateDesk (Demo)',
      accountNumber: '000000000000',
      bankName: 'Demo Bank – Current Account',
      ifsc: 'DEMO0000001',
      branch: 'Nagpur (Demo)',
    },
    security: {
      lockEnabled: false,
      hasPin: false,
    },
  }
  for (const section of ['general', 'numbering', 'invoice', 'bank', 'security'] as const) {
    const value: unknown = section === 'security' ? { lockEnabled: false } : settingValue(defaultSettings, section)
    insert(db, 'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [section, JSON.stringify(value), timestamp])
  }
  insert(db, 'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', ['seed.version', JSON.stringify(1), timestamp])
  insert(db, 'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', ['seed.initializedAt', JSON.stringify(new Date().toISOString()), timestamp])

  const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  for (const sample of sampleInvoices) {
    const advocateId = advocateIds.get(sample.advocate)
    const companyId = companyIds.get(sample.companyKey)
    const template = templateIds.get(sample.companyKey)?.[0]
    if (!advocateId || !companyId || !template) throw new Error(`Unable to seed sample invoice ${sample.invoiceNumber}`)
    const advocateRow = db.exec('SELECT * FROM advocates WHERE id = ?', [advocateId])
    const companyRow = db.exec('SELECT * FROM companies WHERE id = ?', [companyId])
    const advocate = rowToObject(advocateRow)
    const company = rowToObject(companyRow)
    const snapshot = buildInvoiceSnapshot({
      advocate: {
        name: String(advocate.name ?? ''),
        qualification: String(advocate.qualification ?? ''),
        address: String(advocate.address ?? ''),
        phone: String(advocate.phone ?? ''),
        email: String(advocate.email ?? ''),
        panNumber: String(advocate.pan_number ?? ''),
      },
      company: {
        name: String(company.name ?? ''),
        shortName: String(company.short_name ?? ''),
        address: String(company.address ?? ''),
        contactDetails: String(company.contact_details ?? ''),
        gstin: String(company.gstin ?? ''),
      },
      template: sample.templateConfig,
      bank: defaultSettings.bank,
      paymentTerms: defaultSettings.invoice.defaultPaymentTerms,
      footer: defaultSettings.invoice.defaultFooter,
      generatedAt: `${sample.date}T09:00:00.000Z`,
    })

    const typedItems: Pick<InvoiceItem, 'quantity' | 'rate' | 'extraFields'>[] = sample.items.map((item) => ({
      quantity: item.quantity ?? 1,
      rate: item.rate,
      extraFields: item.extraFields ?? {},
    }))
    const totals = computeInvoiceTotals(sample.templateConfig, typedItems, sample.metadata)

    const invoiceId = insert(
      db,
      `INSERT INTO invoices (
        invoice_number, advocate_id, company_id, template_id, invoice_date, billing_period, reference_number,
        subtotal, tax_amount, total_amount, amount_received, document_status, payment_status, notes,
        metadata, snapshot_json, is_sample, last_pdf_path, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, '', '', ?, ?, ?, 0, 'finalized', 'unpaid', '', ?, ?, 1, '', ?, ?)`,
      [
        sample.invoiceNumber,
        advocateId,
        companyId,
        template.id,
        sample.date,
        totals.subtotal,
        totals.taxAmount,
        totals.totalAmount,
        JSON.stringify(sample.metadata),
        JSON.stringify(snapshot),
        `${sample.date}T09:00:00.000Z`,
        `${sample.date}T09:00:00.000Z`,
      ],
    )

    sample.items.forEach((item, index) => {
      const amount = computeItemAmount(sample.templateConfig.format, {
        quantity: item.quantity ?? 1,
        rate: item.rate,
        extraFields: item.extraFields ?? {},
      })
      insert(
        db,
        `INSERT INTO invoice_items (
          invoice_id, position, serial_number, borrower_name, loan_number, case_number, order_date, location,
          description, quantity, rate, amount, extra_fields
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoiceId,
          index + 1,
          index + 1,
          item.borrower ?? '',
          item.loan ?? '',
          item.caseNumber ?? '',
          item.orderDate ?? '',
          item.location ?? '',
          item.description,
          item.quantity ?? 1,
          item.rate,
          amount,
          JSON.stringify(item.extraFields ?? {}),
        ],
      )
    })

    insert(
      db,
      'INSERT INTO invoice_audit_logs (invoice_id, action, previous_value, new_value, created_at) VALUES (?, ?, ?, ?, ?)',
      [
        invoiceId,
        'created',
        null,
        JSON.stringify({ note: 'Initial sample record based on the supplied source invoice document.', isSample: true }),
        `${sample.date}T09:00:00.000Z`,
      ],
    )

    const date = new Date(`${sample.date}T00:00:00.000Z`)
    updateSequence(db, {
      advocateId,
      companyId,
      year: date.getUTCFullYear(),
      month: monthNames[date.getUTCMonth()],
      prefix: `${sample.advocate.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}/${monthNames[date.getUTCMonth()]}`,
      sequence: Number(sample.invoiceNumber.split('/')[2] ?? 1) || 1,
    })
  }
}

function rowToObject(result: { columns: string[]; values: unknown[][] }[]): Record<string, unknown> {
  if (!result.length || !result[0].values.length) return {}
  const columns = result[0].columns
  const row: Record<string, unknown> = {}
  columns.forEach((column, index) => {
    row[column] = result[0].values[0][index]
  })
  return row
}

function updateSequence(
  db: Database,
  values: { advocateId: number; companyId: number; year: number; month: string; prefix: string; sequence: number },
): void {
  const existing = db.exec(
    'SELECT id, current_sequence FROM invoice_sequences WHERE advocate_id = ? AND company_id = ? AND year = ? AND month = ? AND prefix = ?',
    [values.advocateId, values.companyId, values.year, values.month, values.prefix],
  )
  if (existing.length && existing[0].values.length) {
    const current = Number(existing[0].values[0][1])
    if (values.sequence > current) {
      db.run('UPDATE invoice_sequences SET current_sequence = ? WHERE id = ?', [values.sequence, Number(existing[0].values[0][0])])
    }
  } else {
    db.run(
      'INSERT INTO invoice_sequences (advocate_id, company_id, year, month, prefix, current_sequence) VALUES (?, ?, ?, ?, ?, ?)',
      [values.advocateId, values.companyId, values.year, values.month, values.prefix, values.sequence],
    )
  }
}
