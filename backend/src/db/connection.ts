/// <reference path="../types/sql-wasm-inline.d.ts" />
import fs from 'node:fs'
import path from 'node:path'
import initSqlJs from 'sql.js/dist/sql-wasm-inline.js'
import type { Database, SqlJsStatic } from 'sql.js'
import { ensureCompanionInvoiceTemplates } from './backfill.js'
import { runMigrations } from './migrations/index.js'
import { seedDatabase } from './seed.js'

export type DbParam = string | number | null | Uint8Array

let sqlStatic: SqlJsStatic | null = null
let database: Database | null = null
let databasePath = ''
let dataDirectory = ''

async function loadSql(): Promise<SqlJsStatic> {
  if (!sqlStatic) sqlStatic = await initSqlJs()
  return sqlStatic
}

function normalizeParams(params: DbParam[]): DbParam[] {
  return params.map((param) => (param === undefined ? null : param))
}

function writeFileAtomic(target: string, data: Uint8Array): void {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temp = `${target}.tmp-${process.pid}`
  fs.writeFileSync(temp, data)
  try {
    fs.renameSync(temp, target)
  } catch {
    fs.copyFileSync(temp, target)
    try {
      fs.unlinkSync(temp)
    } catch {
      // ignore temp cleanup failure
    }
  }
}

export async function initDatabase(dir: string): Promise<void> {
  dataDirectory = dir
  fs.mkdirSync(dataDirectory, { recursive: true })
  databasePath = path.join(dataDirectory, 'advocatedesk.sqlite')
  const SQL = await loadSql()
  const isNew = !fs.existsSync(databasePath)
  const bytes = isNew ? new Uint8Array() : new Uint8Array(fs.readFileSync(databasePath))
  database = isNew ? new SQL.Database() : new SQL.Database(bytes)
  database.run('PRAGMA foreign_keys = ON')
  runMigrations(database)
  if (isNew) {
    database.run('BEGIN TRANSACTION')
    try {
      seedDatabase(database)
      database.run('COMMIT')
    } catch (error) {
      database.run('ROLLBACK')
      throw error
    }
  }
  database.run('BEGIN TRANSACTION')
  try {
    ensureCompanionInvoiceTemplates(database)
    database.run('COMMIT')
  } catch (error) {
    database.run('ROLLBACK')
    throw error
  }
  persistDatabase()
}

export function getDatabase(): Database {
  if (!database) throw new Error('Database has not been initialized')
  return database
}

export function getDatabasePath(): string {
  return databasePath
}

export function getDataDirectory(): string {
  return dataDirectory
}

export function persistDatabase(): void {
  if (!database || !databasePath) return
  const bytes = database.export()
  writeFileAtomic(databasePath, bytes)
}

export function queryAll<T>(sql: string, params: DbParam[] = []): T[] {
  const stmt = getDatabase().prepare(sql)
  try {
    stmt.bind(normalizeParams(params))
    const rows: T[] = []
    while (stmt.step()) rows.push(stmt.getAsObject() as T)
    return rows
  } finally {
    stmt.free()
  }
}

export function queryOne<T>(sql: string, params: DbParam[] = []): T | null {
  const rows = queryAll<T>(sql, params)
  return rows.length > 0 ? rows[0] : null
}

export function execute(sql: string, params: DbParam[] = []): { changes: number; lastInsertId: number } {
  const db = getDatabase()
  db.run(sql, normalizeParams(params))
  const changes = db.getRowsModified()
  const row = queryOne<{ id: number }>('SELECT last_insert_rowid() AS id')
  return { changes, lastInsertId: Number(row?.id ?? 0) }
}

export function transaction<T>(fn: () => T): T {
  const db = getDatabase()
  db.run('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.run('COMMIT')
    persistDatabase()
    return result
  } catch (error) {
    try {
      db.run('ROLLBACK')
    } catch {
      // transaction may already be closed
    }
    throw error
  }
}

export function exportDatabaseBytes(): Uint8Array {
  persistDatabase()
  return getDatabase().export()
}

export async function validateSqliteBytes(bytes: Uint8Array): Promise<void> {
  const SQL = await loadSql()
  let candidate: Database | null = null
  try {
    candidate = new SQL.Database(bytes)
    const integrity = candidate.exec('PRAGMA integrity_check')
    const result = integrity[0]?.values?.[0]?.[0]
    if (result !== 'ok') throw new Error('The selected file failed the SQLite integrity check.')
    const tables = candidate.exec("SELECT name FROM sqlite_master WHERE type = 'table'")
    const names = new Set((tables[0]?.values ?? []).map((row) => String(row[0])))
    for (const required of ['advocates', 'companies', 'invoices', 'invoice_items', 'expenses', 'settings', 'schema_migrations']) {
      if (!names.has(required)) throw new Error('The selected file is not an AdvocateDesk database backup.')
    }
  } finally {
    candidate?.close()
  }
}

export async function restoreDatabaseFromBytes(bytes: Uint8Array): Promise<{ safetyBackupPath: string }> {
  await validateSqliteBytes(bytes)
  const SQL = await loadSql()
  persistDatabase()
  const backupsDir = path.join(dataDirectory, 'backups')
  fs.mkdirSync(backupsDir, { recursive: true })
  const safetyBackupPath = path.join(backupsDir, `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`)
  if (fs.existsSync(databasePath)) fs.copyFileSync(databasePath, safetyBackupPath)
  writeFileAtomic(databasePath, bytes)
  const next = new SQL.Database(bytes)
  next.run('PRAGMA foreign_keys = ON')
  runMigrations(next)
  database?.close()
  database = next
  persistDatabase()
  return { safetyBackupPath }
}

export function closeDatabase(): void {
  if (database) {
    try {
      persistDatabase()
    } finally {
      database.close()
      database = null
    }
  }
}
