import { execute, queryOne, transaction } from '../connection.js'
import type {
  AppSettings,
  BankSettings,
  GeneralSettings,
  InvoiceSettings,
  NumberingSettings,
  SecuritySettings,
} from '@advocatedesk/shared'

export const DEFAULT_SETTINGS: AppSettings = {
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

interface StoredSecurity {
  lockEnabled?: boolean
  pinHash?: string
  pinSalt?: string
}

export interface StoredSettings extends Omit<AppSettings, 'security'> {
  security: StoredSecurity
}

export function readRawSection<T>(key: string, fallback: T): T {
  const row = queryOne<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])
  if (!row) return fallback
  try {
    return { ...(fallback as object), ...(JSON.parse(row.value) as object) } as T
  } catch {
    return fallback
  }
}

export function writeRawSection(key: string, value: unknown): void {
  execute(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), new Date().toISOString()],
  )
}

export function getStoredSettings(): StoredSettings {
  return {
    general: readRawSection<GeneralSettings>('general', DEFAULT_SETTINGS.general),
    numbering: readRawSection<NumberingSettings>('numbering', DEFAULT_SETTINGS.numbering),
    invoice: readRawSection<InvoiceSettings>('invoice', DEFAULT_SETTINGS.invoice),
    bank: readRawSection<BankSettings>('bank', DEFAULT_SETTINGS.bank),
    security: readRawSection<StoredSecurity>('security', { lockEnabled: false }),
  }
}

export function getSettings(): AppSettings {
  const stored = getStoredSettings()
  const security: SecuritySettings = {
    lockEnabled: Boolean(stored.security.lockEnabled && stored.security.pinHash),
    hasPin: Boolean(stored.security.pinHash),
  }
  return {
    general: stored.general,
    numbering: stored.numbering,
    invoice: stored.invoice,
    bank: stored.bank,
    security,
  }
}

function cleanString(value: unknown, field: string, maxLength = 500): string {
  if (typeof value !== 'string') throw new Error(`${field} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw new Error(`${field} is too long.`)
  return trimmed
}

function cleanNumber(value: unknown, field: string): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) throw new Error(`${field} must be a valid number.`)
  return num
}

export interface SettingsUpdate {
  general?: Partial<GeneralSettings>
  numbering?: Partial<NumberingSettings>
  invoice?: Partial<InvoiceSettings>
  bank?: Partial<BankSettings>
}

export function updateSettings(update: SettingsUpdate): AppSettings {
  const current = getStoredSettings()

  transaction(() => {
    if (update.general) {
      const next = { ...current.general, ...update.general }
      next.applicationName = cleanString(next.applicationName, 'Application name', 80) || 'AdvocateDesk'
      next.businessName = cleanString(next.businessName, 'Business name', 160)
      next.tagline = cleanString(next.tagline, 'Tagline', 120)
      next.currency = 'INR'
      next.dateFormat = cleanString(next.dateFormat || 'DD/MM/YYYY', 'Date format', 20)
      writeRawSection('general', next)
    }

    if (update.numbering) {
      const next = { ...current.numbering, ...update.numbering }
      next.pattern = cleanString(next.pattern, 'Invoice numbering pattern', 120)
      if (!next.pattern || !/\{seq(?::\d+)?\}/i.test(next.pattern)) {
        throw new Error('Invoice numbering pattern must include a sequence token such as {seq:2}.')
      }
      if (!next.pattern.includes('{advocate}') && !next.pattern.includes('{company}')) {
        throw new Error('Invoice numbering pattern must include {advocate} or {company}.')
      }
      next.manualEntryEnabled = Boolean(next.manualEntryEnabled)
      next.sequenceStart = Math.max(1, Math.floor(cleanNumber(next.sequenceStart, 'Sequence start')))
      writeRawSection('numbering', next)
    }

    if (update.invoice) {
      const next = { ...current.invoice, ...update.invoice }
      if (!['none', 'cgst_sgst', 'igst'].includes(next.defaultTaxMode)) throw new Error('Invalid default tax mode.')
      next.defaultTaxRate = Math.min(100, Math.max(0, cleanNumber(next.defaultTaxRate, 'Default tax rate')))
      next.defaultPaymentTerms = cleanString(next.defaultPaymentTerms, 'Payment terms', 1000)
      next.defaultFooter = cleanString(next.defaultFooter, 'Footer', 1000)
      next.defaultNotes = cleanString(next.defaultNotes, 'Default notes', 2000)
      writeRawSection('invoice', next)
    }

    if (update.bank) {
      const next = { ...current.bank, ...update.bank }
      next.accountHolder = cleanString(next.accountHolder, 'Account holder', 160)
      next.accountNumber = cleanString(next.accountNumber, 'Account number', 60)
      next.bankName = cleanString(next.bankName, 'Bank name', 160)
      next.ifsc = cleanString(next.ifsc, 'IFSC code', 20).toUpperCase()
      next.branch = cleanString(next.branch, 'Branch', 160)
      writeRawSection('bank', next)
    }
  })

  return getSettings()
}
