import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const repoRoot = path.resolve(here, '..', '..', '..')
const sqlJsDir = path.resolve(repoRoot, 'node_modules', 'sql.js', 'dist')

export async function openReadOnlySqlite(dbPath) {
  const resolved = path.resolve(dbPath)
  if (!fs.existsSync(resolved)) throw new Error(`SQLite source not found: ${resolved}`)
  const initSqlJs = (await import(pathToFileURL(path.join(sqlJsDir, 'sql-wasm.js')).href)).default
  const SQL = await initSqlJs({ locateFile: (file) => path.join(sqlJsDir, file) })
  const bytes = fs.readFileSync(resolved)
  const db = new SQL.Database(new Uint8Array(bytes))
  return { db, dbPath: resolved, bytes }
}

export function queryAll(db, sql, params = []) {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    return rows
  } finally {
    stmt.free()
  }
}

export function queryOne(db, sql, params = []) {
  return queryAll(db, sql, params)[0] ?? null
}

export function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function initialsFromName(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return 'AD'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
}

export function buildInvoiceNumber(pattern, parts) {
  return pattern
    .replace(/\{advocate\}/gi, parts.advocateInitials.toUpperCase())
    .replace(/\{month\}/gi, parts.month.toUpperCase())
    .replace(/\{seq(?::(\d+))?\}/gi, (_match, width) =>
      String(parts.sequence).padStart(width ? Number(width) : 2, '0'),
    )
    .replace(/\{year\}/gi, String(parts.year))
    .replace(/\{company\}/gi, (parts.companyCode ?? parts.advocateInitials).toUpperCase())
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

export function dateParts(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid ISO date: ${isoDate}`)
  return { year: date.getUTCFullYear(), month: MONTHS[date.getUTCMonth()] }
}

/**
 * Mirrors backend/src/db/repositories/invoiceRepository.ts `findNextNumber`
 * (and the Browser Demo equivalent) exactly, including its collision loop
 * against case-insensitive existing invoice numbers.
 */
export function findNextNumber(db, { advocateId, companyId, isoDate, excludeId = 0, simulatedInvoiceNumbers = [] }) {
  const advocate = queryOne(db, 'SELECT name FROM advocates WHERE id = ?', [advocateId])
  const company = queryOne(db, 'SELECT short_name FROM companies WHERE id = ?', [companyId])
  if (!advocate) throw new Error('Selected advocate was not found.')
  if (!company) throw new Error('Selected company was not found.')
  const settings = queryOne(db, 'SELECT value FROM settings WHERE key = ?', ['numbering'])
  if (!settings) throw new Error('Numbering settings not found.')
  const numbering = JSON.parse(settings.value)
  const pattern = numbering.pattern
  const start = Number(numbering.sequenceStart ?? 1)
  const { year, month } = dateParts(isoDate)
  const initials = initialsFromName(advocate.name)
  const companyCode = String(company.short_name ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || initials
  const prefix = `${initials}/${month}`
  const existing = queryOne(
    db,
    `SELECT id, current_sequence FROM invoice_sequences
     WHERE advocate_id = ? AND company_id = ? AND year = ? AND month = ? AND prefix = ?`,
    [advocateId, companyId, year, month, prefix],
  )
  const existingNumbers = new Set(
    queryAll(db, 'SELECT id, invoice_number FROM invoices').map((row) => ({
      id: Number(row.id),
      number: String(row.invoice_number).trim().toLowerCase(),
    }))
      .concat(simulatedInvoiceNumbers.map((number) => ({ id: -1, number: String(number).trim().toLowerCase() })))
      .filter((row) => row.id !== excludeId)
      .map((row) => row.number),
  )
  let sequence = existing ? Number(existing.current_sequence) : start - 1
  let candidate = ''
  const skipped = []
  let guard = 0
  do {
    sequence += 1
    candidate = buildInvoiceNumber(pattern, {
      advocateInitials: initials,
      month,
      year,
      sequence,
      companyCode,
    })
    guard += 1
    if (existingNumbers.has(candidate.toLowerCase())) skipped.push(candidate)
  } while (existingNumbers.has(candidate.toLowerCase()) && guard < 10000)
  if (guard >= 10000) throw new Error('Unable to allocate a unique invoice number. Check the numbering pattern.')
  return {
    invoiceNumber: candidate,
    sequence,
    prefix,
    year,
    month,
    existingSequenceRow: existing ? { id: Number(existing.id), currentSequence: Number(existing.current_sequence) } : null,
    skippedCollisions: skipped,
    algorithm: 'SQLite findNextNumber: increment from company sequence row (or sequenceStart-1), skip any case-insensitive existing invoice number, guard 10000',
  }
}
