import {
  exportDatabaseBytes,
  queryAll,
  restoreDatabaseFromBytes,
} from '../db/connection.js'
import * as settingsRepository from '../db/repositories/settingsRepository.js'
import { asRecord } from '../validation/validate.js'
import type {
  AppSettings,
  BankSettings,
  GeneralSettings,
  InvoiceSettings,
  NumberingSettings,
} from '@advocatedesk/shared'

export function getSettings(): AppSettings {
  return settingsRepository.getSettings()
}

export function updateSettings(payload: unknown): AppSettings {
  const data = asRecord(payload, 'Settings')
  const update: settingsRepository.SettingsUpdate = {}
  if (data.general !== undefined) {
    update.general = asRecord(data.general, 'General settings') as Partial<GeneralSettings>
  }
  if (data.numbering !== undefined) {
    update.numbering = asRecord(data.numbering, 'Numbering settings') as Partial<NumberingSettings>
  }
  if (data.invoice !== undefined) {
    update.invoice = asRecord(data.invoice, 'Invoice settings') as Partial<InvoiceSettings>
  }
  if (data.bank !== undefined) {
    update.bank = asRecord(data.bank, 'Bank settings') as Partial<BankSettings>
  }
  return settingsRepository.updateSettings(update)
}

export function getExportTables(): Record<string, unknown> {
  const tables = [
    'advocates',
    'companies',
    'advocate_companies',
    'invoice_templates',
    'invoices',
    'invoice_items',
    'invoice_sequences',
    'expenses',
    'invoice_audit_logs',
    'settings',
  ]
  const result: Record<string, unknown> = {}
  for (const table of tables) {
    const rows = queryAll<Record<string, unknown>>(`SELECT * FROM ${table}`)
    if (table === 'settings') {
      result[table] = rows.map((row) => {
        if (row.key !== 'security') return row
        let redacted: Record<string, unknown> = { lockEnabled: false }
        try {
          const parsed = JSON.parse(String(row.value)) as Record<string, unknown>
          redacted = { lockEnabled: Boolean(parsed.lockEnabled) }
        } catch {
          // keep default redacted value
        }
        return { ...row, value: JSON.stringify(redacted) }
      })
    } else {
      result[table] = rows
    }
  }
  return result
}

export function exportBackupBytes(): Uint8Array {
  return exportDatabaseBytes()
}

export async function restoreBackupFromBytes(bytes: Uint8Array): Promise<{ safetyBackupPath: string }> {
  return restoreDatabaseFromBytes(bytes)
}
