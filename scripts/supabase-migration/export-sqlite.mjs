#!/usr/bin/env node
/**
 * Offline-only SQLite -> target-shaped JSON exporter and validator.
 * It never connects to Supabase and never modifies the source SQLite file.
 *
 * Usage:
 *   node scripts/supabase-migration/export-sqlite.mjs --db <sqlite-copy> [--out <local-private-json>]
 *
 * The optional --out payload contains sensitive business/banking data. Keep it
 * local/private (for example inside the migration backup directory); never
 * commit it, upload it, or print it.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  canonicalJson,
  openReadOnlySqlite,
  queryAll,
  queryOne,
  sha256,
} from './lib/source.mjs'

const ALLOWED_SETTINGS = new Set(['general', 'numbering', 'invoice', 'bank'])

function parseJson(value, label) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    throw new Error(`Invalid JSON in ${label}`)
  }
}

const args = process.argv.slice(2)
const argValue = (flag) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : ''
}
const dbPath = argValue('--db')
const outPath = argValue('--out')
const historicalPdfPath = argValue('--historical-pdf')
const historicalInvoiceIdRaw = argValue('--historical-invoice-id')
if (!dbPath) {
  console.error(
    'Usage: node scripts/supabase-migration/export-sqlite.mjs --db <sqlite-copy> [--out <local-private-json>] [--historical-pdf <pdf> --historical-invoice-id <id>]',
  )
  process.exit(2)
}
if ((historicalPdfPath && !historicalInvoiceIdRaw) || (!historicalPdfPath && historicalInvoiceIdRaw)) {
  console.error('--historical-pdf and --historical-invoice-id must be provided together.')
  process.exit(2)
}

const { db, dbPath: resolved, bytes } = await openReadOnlySqlite(dbPath)
const sourceSha256 = sha256(bytes)
const integrity = queryOne(db, 'PRAGMA integrity_check')
if (!integrity || Object.values(integrity)[0] !== 'ok') throw new Error('SQLite integrity_check failed')

const expectedCounts = {
  advocates: 2,
  companies: 23,
  advocate_companies: 25,
  invoice_templates: 46,
  invoices: 7,
  invoice_items: 37,
  invoice_audit_logs: 16,
  invoice_sequences: 5,
  expenses: 0,
  settings: 7,
  schema_migrations: 1,
}
for (const [table, expected] of Object.entries(expectedCounts)) {
  const row = queryOne(db, `SELECT COUNT(*) AS n FROM "${table}"`)
  if (!row || Number(row.n) !== expected) {
    throw new Error(`Unexpected baseline count for ${table}: expected ${expected}, found ${row?.n}`)
  }
}

const rawInvoices = queryAll(db, 'SELECT * FROM invoices ORDER BY id')

const TABLES_WITH_SEQUENCES = [
  'advocates',
  'companies',
  'advocate_companies',
  'invoice_templates',
  'invoices',
  'invoice_items',
  'invoice_audit_logs',
  'invoice_sequences',
  'expenses',
]
const sequenceRows = queryAll(db, 'SELECT name, seq FROM sqlite_sequence ORDER BY name')
const sequenceByName = new Map(sequenceRows.map((row) => [String(row.name), Number(row.seq)]))
const sqliteHighWater = {}
for (const table of TABLES_WITH_SEQUENCES) {
  const maxRow = queryOne(db, `SELECT COALESCE(MAX(id), 0) AS max_id FROM "${table}"`)
  const maxId = Number(maxRow.max_id)
  const recorded = sequenceByName.has(table) ? Number(sequenceByName.get(table)) : maxId
  if (!Number.isInteger(recorded) || recorded < maxId) {
    throw new Error(`Invalid sqlite_sequence high-water mark for ${table}: ${recorded} < max(id) ${maxId}`)
  }
  sqliteHighWater[table] = recorded
}

let historicalPdfArtifacts = []
if (historicalPdfPath) {
  const invoiceId = Number(historicalInvoiceIdRaw)
  if (!Number.isInteger(invoiceId) || invoiceId <= 0) throw new Error('Invalid --historical-invoice-id')
  const invoice = rawInvoices.find((row) => Number(row.id) === invoiceId)
  if (!invoice) throw new Error(`Historical PDF invoice ${invoiceId} was not found`)
  const resolvedPdf = path.resolve(historicalPdfPath)
  if (!fs.existsSync(resolvedPdf)) throw new Error(`Historical PDF not found: ${resolvedPdf}`)
  const pdfBytes = fs.readFileSync(resolvedPdf)
  const pdfText = pdfBytes.toString('latin1')
  if (!pdfText.startsWith('%PDF-')) throw new Error('Historical PDF file is not a valid PDF')
  const fileName = path.basename(resolvedPdf)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/i.test(fileName)) {
    throw new Error('Historical PDF file name contains unsupported characters')
  }
  const sourceLocalBase = String(invoice.last_pdf_path ?? '').split(/[\\/]/).pop()
  if (sourceLocalBase !== fileName) {
    throw new Error('Historical PDF file name does not match invoices.last_pdf_path basename')
  }
  const exportAudit = queryOne(
    db,
    "SELECT created_at FROM invoice_audit_logs WHERE invoice_id = ? AND action = 'pdf_exported' ORDER BY created_at DESC, id DESC LIMIT 1",
    [invoiceId],
  )
  const pageMatches = pdfText.match(/\/Type\s*\/Page\b/g) || []
  historicalPdfArtifacts = [
    {
      invoice_id: invoiceId,
      bucket_id: 'invoice-pdfs',
      storage_path: `advocatedesk/invoices/${invoiceId}/historical/${fileName}`,
      sha256: sha256(pdfBytes),
      size_bytes: pdfBytes.length,
      page_count: pageMatches.length > 0 ? pageMatches.length : null,
      kind: 'historical_export',
      exported_at: exportAudit?.created_at ?? null,
      created_by_firebase_uid: null,
      source: 'legacy_migration',
    },
  ]
}

const payload = {
  meta: {
    sourceSha256,
    exportedAt: new Date().toISOString(),
    schemaMigration: queryOne(db, 'SELECT version, name, applied_at FROM schema_migrations ORDER BY version'),
    noWritesPerformed: true,
    sqliteSequence: sqliteHighWater,
    note: 'Contains sensitive business data. Local migration use only. Never commit or upload this JSON file.',
  },
  advocates: queryAll(db, 'SELECT * FROM advocates ORDER BY id'),
  companies: queryAll(db, 'SELECT * FROM companies ORDER BY id'),
  advocate_companies: queryAll(db, 'SELECT * FROM advocate_companies ORDER BY id'),
  invoice_templates: queryAll(db, 'SELECT * FROM invoice_templates ORDER BY id').map((row) => ({
    ...row,
    template_configuration: parseJson(row.template_configuration, `invoice_templates[${row.id}].template_configuration`),
    is_default: Boolean(row.is_default),
  })),
  invoices: rawInvoices.map((row) => {
    const { last_pdf_path: _localOnlyPdfPath, ...rest } = row
    return {
      ...rest,
      metadata: parseJson(row.metadata, `invoices[${row.id}].metadata`),
      snapshot_json: parseJson(row.snapshot_json, `invoices[${row.id}].snapshot_json`),
      is_sample: Boolean(row.is_sample),
    }
  }),
  invoice_items: queryAll(db, 'SELECT * FROM invoice_items ORDER BY id').map((row) => ({
    ...row,
    order_date: row.order_date === '' ? null : row.order_date,
    extra_fields: parseJson(row.extra_fields, `invoice_items[${row.id}].extra_fields`),
  })),
  invoice_audit_logs: queryAll(db, 'SELECT * FROM invoice_audit_logs ORDER BY id').map((row) => ({
    id: row.id,
    invoice_id: row.invoice_id,
    action: row.action,
    previous_value: parseJson(row.previous_value, `invoice_audit_logs[${row.id}].previous_value`),
    new_value: parseJson(row.new_value, `invoice_audit_logs[${row.id}].new_value`),
    created_at: row.created_at,
    actor_firebase_uid: null,
    source: 'legacy_sqlite',
  })),
  invoice_sequences: queryAll(db, 'SELECT * FROM invoice_sequences ORDER BY id'),
  expenses: queryAll(db, 'SELECT * FROM expenses ORDER BY id'),
  settings: queryAll(db, 'SELECT * FROM settings ORDER BY key')
    .filter((row) => ALLOWED_SETTINGS.has(row.key))
    .map((row) => ({
      key: row.key,
      value: parseJson(row.value, `settings[${row.key}].value`),
      updated_at: row.updated_at,
    })),
  historical_pdf_artifacts: historicalPdfArtifacts,
}

const excludedSettings = queryAll(db, 'SELECT key FROM settings ORDER BY key')
  .map((row) => row.key)
  .filter((key) => !ALLOWED_SETTINGS.has(key))

// Integrity validations
const invoiceIds = new Set(payload.invoices.map((row) => row.id))
const itemSumByInvoice = new Map()
for (const item of payload.invoice_items) {
  if (!invoiceIds.has(item.invoice_id)) throw new Error(`Orphan invoice item ID ${item.id}`)
  itemSumByInvoice.set(item.invoice_id, (itemSumByInvoice.get(item.invoice_id) ?? 0) + Number(item.amount))
}
for (const invoice of payload.invoices) {
  const itemSum = Number((itemSumByInvoice.get(invoice.id) ?? 0).toFixed(2))
  if (Math.abs(itemSum - Number(invoice.subtotal)) > 0.01) {
    throw new Error(`Invoice ${invoice.id} item sum does not match subtotal`)
  }
  if (!invoiceIds.has(invoice.id)) throw new Error(`Invoice ${invoice.id} missing`)
}
for (const audit of payload.invoice_audit_logs) {
  if (!invoiceIds.has(audit.invoice_id)) throw new Error(`Orphan audit log ID ${audit.id}`)
  if (audit.actor_firebase_uid !== null || audit.source !== 'legacy_sqlite') {
    throw new Error(`Legacy audit log ID ${audit.id} must keep NULL actor and legacy_sqlite source`)
  }
}
for (const item of payload.invoice_items) {
  if (item.order_date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(item.order_date))) {
    throw new Error(`Invoice item ID ${item.id} has invalid order_date`)
  }
}
for (const artifact of payload.historical_pdf_artifacts) {
  if (!invoiceIds.has(artifact.invoice_id)) throw new Error('Historical PDF artifact references missing invoice')
  const expectedPrefix = `advocatedesk/invoices/${artifact.invoice_id}/historical/`
  if (!artifact.storage_path.startsWith(expectedPrefix) || !/\.pdf$/.test(artifact.storage_path)) {
    throw new Error('Historical PDF artifact storage path is invalid')
  }
  if (!/^[0-9a-f]{64}$/.test(artifact.sha256)) throw new Error('Historical PDF artifact SHA-256 is invalid')
}
const numbers = payload.invoices.map((row) => String(row.invoice_number).trim().toLowerCase())
if (new Set(numbers).size !== numbers.length) throw new Error('Case-insensitive duplicate invoice number detected')

const summary = {
  sourceDb: resolved,
  sourceSha256,
  integrity: 'ok',
  counts: Object.fromEntries(Object.keys(expectedCounts).map((table) => [table, queryOne(db, `SELECT COUNT(*) AS n FROM "${table}"`).n])),
  importedSettings: payload.settings.map((row) => row.key),
  excludedLocalOnlySettings: excludedSettings,
  excludedLocalPaths: ['invoices.last_pdf_path (retained only in backup manifest; cloud artifact uses private Storage path/hash)'],
  auditRows: payload.invoice_audit_logs.length,
  unknownLegacyAuditActors: payload.invoice_audit_logs.filter((row) => row.actor_firebase_uid === null).length,
  normalizedEmptyOrderDatesToNull: payload.invoice_items.filter((row) => row.order_date === null).length,
  syntheticSequenceRowsInserted: 0,
  sqliteSequenceHighWater: sqliteHighWater,
  historicalPdfArtifacts: payload.historical_pdf_artifacts.map((artifact) => ({
    invoiceId: artifact.invoice_id,
    storagePath: artifact.storage_path,
    sha256: artifact.sha256,
    sizeBytes: artifact.size_bytes,
    pageCount: artifact.page_count,
    exportedAt: artifact.exported_at,
  })),
  payloadSha256: sha256(Buffer.from(canonicalJson(payload))),
}
if (summary.importedSettings.length !== 4) throw new Error('Expected exactly 4 cloud-eligible settings')
if (summary.excludedLocalOnlySettings.some((key) => !['security', 'seed.initializedAt', 'seed.version'].includes(key))) {
  throw new Error('Unexpected excluded settings set')
}
if (outPath) {
  const resolvedOut = path.resolve(outPath)
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true })
  fs.writeFileSync(resolvedOut, `${JSON.stringify(payload, null, 2)}\n`, { flag: 'wx' })
  summary.payloadWrittenTo = resolvedOut
}
console.log(JSON.stringify(summary, null, 2))
