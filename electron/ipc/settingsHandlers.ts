import fs from 'node:fs'
import path from 'node:path'
import { app, shell, type IpcMain } from 'electron'
import { handle } from './register'
import { asRecord } from './validate'
import { ensureDirectoryForFile, showOpenDialog, showSaveDialog } from './printUtils'
import {
  getSettings,
  updateSettings,
  type SettingsUpdate,
} from '../database/repositories/settingsRepository'
import {
  exportDatabaseBytes,
  getDataDirectory,
  getDatabasePath,
  queryAll,
  restoreDatabaseFromBytes,
} from '../database/connection'

function timestamp(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

function exportTables(): Record<string, unknown> {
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

export function registerSettingsHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'settings:get', () => getSettings())

  handle(ipcMain, 'settings:update', (_event, payload: unknown) => {
    const data = asRecord(payload, 'Settings')
    const update: SettingsUpdate = {}
    if (data.general !== undefined) update.general = asRecord(data.general, 'General settings')
    if (data.numbering !== undefined) update.numbering = asRecord(data.numbering, 'Numbering settings')
    if (data.invoice !== undefined) update.invoice = asRecord(data.invoice, 'Invoice settings')
    if (data.bank !== undefined) update.bank = asRecord(data.bank, 'Bank settings')
    return updateSettings(update)
  })

  handle(ipcMain, 'settings:backup', async (event) => {
    const dialogResult = await showSaveDialog(event, {
      title: 'Backup AdvocateDesk Database',
      defaultPath: path.join(app.getPath('documents'), 'AdvocateDesk', 'Backups', `AdvocateDesk-backup-${timestamp()}.sqlite`),
      filters: [{ name: 'AdvocateDesk Database Backup', extensions: ['sqlite', 'db'] }],
    })
    if (dialogResult.canceled || !dialogResult.filePath) return { canceled: true }
    const filePath = /\.(sqlite|db)$/i.test(dialogResult.filePath) ? dialogResult.filePath : `${dialogResult.filePath}.sqlite`
    ensureDirectoryForFile(filePath)
    const bytes = exportDatabaseBytes()
    fs.writeFileSync(filePath, bytes)
    return { canceled: false, path: filePath }
  })

  handle(ipcMain, 'settings:restore', async (event) => {
    const dialogResult = await showOpenDialog(event, {
      title: 'Restore AdvocateDesk Database',
      properties: ['openFile'],
      filters: [{ name: 'AdvocateDesk Database Backup', extensions: ['sqlite', 'db'] }],
    })
    if (dialogResult.canceled || dialogResult.filePaths.length === 0) return { restored: false }
    const backupPath = dialogResult.filePaths[0]
    const bytes = new Uint8Array(fs.readFileSync(backupPath))
    const result = await restoreDatabaseFromBytes(bytes)
    return { restored: true, backupPath, safetyBackupPath: result.safetyBackupPath }
  })

  handle(ipcMain, 'settings:exportData', async (event) => {
    const dialogResult = await showSaveDialog(event, {
      title: 'Export AdvocateDesk Application Data',
      defaultPath: path.join(app.getPath('documents'), 'AdvocateDesk', 'Exports', `AdvocateDesk-data-${timestamp()}.json`),
      filters: [{ name: 'JSON Data Export', extensions: ['json'] }],
    })
    if (dialogResult.canceled || !dialogResult.filePath) return { canceled: true }
    const filePath = dialogResult.filePath.toLowerCase().endsWith('.json') ? dialogResult.filePath : `${dialogResult.filePath}.json`
    const payload = {
      application: 'AdvocateDesk',
      version: app.getVersion(),
      exportedAt: new Date().toISOString(),
      tables: exportTables(),
    }
    ensureDirectoryForFile(filePath)
    fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8')
    return { canceled: false, path: filePath }
  })

  handle(ipcMain, 'settings:openDataFolder', async () => {
    const error = await shell.openPath(getDataDirectory())
    return { opened: !error, error: error || undefined, dataDirectory: getDataDirectory(), databasePath: getDatabasePath() }
  })

  handle(ipcMain, 'app:showItemInFolder', (_event, target: unknown) => {
    if (typeof target !== 'string' || !target.trim()) return { shown: false }
    const allowedRoots = [getDataDirectory(), path.join(app.getPath('documents'), 'AdvocateDesk')].map((root) =>
      path.resolve(root).toLowerCase(),
    )
    const resolved = path.resolve(target).toLowerCase()
    const isInsideAllowedRoot = allowedRoots.some((root) => resolved === root || resolved.startsWith(`${root}${path.sep}`))
    if (!isInsideAllowedRoot) {
      return { shown: false }
    }
    if (!fs.existsSync(resolved)) return { shown: false }
    shell.showItemInFolder(resolved)
    return { shown: true }
  })
}
