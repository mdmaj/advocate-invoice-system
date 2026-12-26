#!/usr/bin/env node
/**
 * Transactional SQLite -> Supabase PostgreSQL data import (gated, offline-tested).
 *
 * NOT run against the real project until Supabase credentials, direct database
 * access and Firebase Third-Party Auth are confirmed and approved.
 *
 * Usage:
 *   SUPABASE_DB_URL="postgresql://..." node scripts/supabase-migration/import-payload.mjs \
 *     --payload "<backup-dir>/import-payload.json" \
 *     --expected-source-sha256 "<sqlite sha256>" \
 *     --confirm-import
 *
 * Safety properties:
 *   - Requires --confirm-import; supports --dry-run (no connection, no writes).
 *   - Never prints the database URL, passwords or business/bank data.
 *   - Refuses unless the schema is applied, all three owners exist and all
 *     business tables are empty (single transaction with table locks).
 *   - Historical PDF artifacts are inserted only after the immutable PDF object
 *     is confirmed to exist in private Storage.
 *   - Restores identity sequence high-water marks from sqlite_sequence so new
 *     rows can never reuse historical IDs (including item ID gaps 35-39).
 *   - Verifies imported rows field-by-field after commit; failures only report
 *     table/column/id.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { canonicalJson, repoRoot, sha256 } from './lib/source.mjs'

const ALLOWED_SETTINGS = ['bank', 'general', 'invoice', 'numbering']
const OWNER_UIDS = [
  'gptNCK1qxdV9JipddeZZJJvcdig2',
  'xUW7KqTF0BTTs0PgNqyN2kyRASK2',
  'Tw9AouwntYdHqzwe2Ds0zDf9dO92',
]
// Existing production advocate rows may only be reconciled on fields that were
// verified in preflight to differ from SQLite. Identity fields (name, address,
// email, PAN, status) must already match exactly and are never overwritten.
const RECONCILIATION_ALLOWED_FIELDS = ['qualification', 'phone', 'created_at', 'updated_at']
const RECONCILIATION_MANIFEST_KIND = 'advocatedesk-advocate-reconciliation'
const RECONCILIATION_MANIFEST_VERSION = 1
const BUSINESS_TABLES = [
  'advocates',
  'companies',
  'advocate_companies',
  'invoice_templates',
  'invoices',
  'invoice_items',
  'invoice_audit_logs',
  'invoice_sequences',
  'expenses',
  'settings',
  'invoice_pdf_artifacts',
]
const SEQUENCE_TABLES = [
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

// Field types used for insert SQL and post-commit verification.
const TABLE_SPECS = {
  advocates: {
    orderBy: 'id',
    fields: {
      id: 'int',
      name: 'str',
      qualification: 'str',
      address: 'str',
      phone: 'str',
      email: 'str',
      pan_number: 'str',
      status: 'str',
      created_at: 'ts',
      updated_at: 'ts',
    },
  },
  companies: {
    orderBy: 'id',
    fields: {
      id: 'int',
      name: 'str',
      short_name: 'str',
      category: 'str',
      address: 'str',
      contact_details: 'str',
      gstin: 'str',
      template_key: 'str',
      status: 'str',
      created_at: 'ts',
      updated_at: 'ts',
    },
  },
  advocate_companies: {
    orderBy: 'id',
    fields: {
      id: 'int',
      advocate_id: 'int',
      company_id: 'int',
      created_at: 'ts',
    },
  },
  invoice_templates: {
    orderBy: 'id',
    fields: {
      id: 'int',
      company_id: 'int',
      template_name: 'str',
      template_configuration: 'json',
      is_default: 'bool',
      created_at: 'ts',
      updated_at: 'ts',
    },
  },
  invoices: {
    orderBy: 'id',
    fields: {
      id: 'int',
      invoice_number: 'str',
      advocate_id: 'int',
      company_id: 'int',
      template_id: 'int',
      invoice_date: 'date',
      billing_period: 'str',
      reference_number: 'str',
      subtotal: 'num',
      tax_amount: 'num',
      total_amount: 'num',
      amount_received: 'num',
      document_status: 'str',
      payment_status: 'str',
      notes: 'str',
      metadata: 'json',
      snapshot_json: 'json',
      is_sample: 'bool',
      created_at: 'ts',
      updated_at: 'ts',
    },
  },
  invoice_items: {
    orderBy: 'id',
    fields: {
      id: 'int',
      invoice_id: 'int',
      position: 'int',
      serial_number: 'int',
      borrower_name: 'str',
      loan_number: 'str',
      case_number: 'str',
      order_date: 'nullableDate',
      location: 'str',
      description: 'str',
      quantity: 'num',
      rate: 'num',
      amount: 'num',
      extra_fields: 'json',
    },
  },
  invoice_audit_logs: {
    orderBy: 'id',
    fields: {
      id: 'int',
      invoice_id: 'int',
      action: 'str',
      previous_value: 'nullableJson',
      new_value: 'nullableJson',
      created_at: 'ts',
      actor_firebase_uid: 'nullableStr',
      source: 'str',
    },
  },
  invoice_sequences: {
    orderBy: 'id',
    fields: {
      id: 'int',
      advocate_id: 'int',
      company_id: 'int',
      year: 'int',
      month: 'str',
      prefix: 'str',
      current_sequence: 'int',
    },
  },
  expenses: {
    orderBy: 'id',
    fields: {
      id: 'int',
      title: 'str',
      category: 'str',
      expense_date: 'date',
      amount: 'num',
      payment_method: 'str',
      description: 'str',
      advocate_id: 'nullableInt',
      status: 'str',
      created_at: 'ts',
      updated_at: 'ts',
    },
  },
  settings: {
    orderBy: 'key',
    fields: {
      key: 'str',
      value: 'json',
      updated_at: 'ts',
    },
  },
}

const args = process.argv.slice(2)
const argValue = (flag) => {
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] ?? '' : ''
}
const hasFlag = (flag) => args.includes(flag)
const payloadPath = argValue('--payload')
const expectedSourceSha = argValue('--expected-source-sha256').trim().toLowerCase()
const dryRun = hasFlag('--dry-run')
const confirmImport = hasFlag('--confirm-import')
const prepareReconciliationFlag = hasFlag('--prepare-reconciliation')
const prepareReconciliationPath = argValue('--prepare-reconciliation')
const reconcileAdvocatesFlag = hasFlag('--reconcile-advocates')
const reconcileAdvocatesPath = argValue('--reconcile-advocates')
const useSupabaseCli = hasFlag('--use-supabase-cli')

function usage(message) {
  if (message) console.error(message)
  console.error(
    'Usage: [SUPABASE_DB_URL=postgresql://... | --use-supabase-cli] node scripts/supabase-migration/import-payload.mjs --payload <private-import-payload.json> --expected-source-sha256 <sha256> [--reconcile-advocates <reconciliation.json>] [--dry-run | --confirm-import]\n' +
      '       node scripts/supabase-migration/import-payload.mjs --payload <private-import-payload.json> --expected-source-sha256 <sha256> --prepare-reconciliation <reconciliation.json>',
  )
  process.exit(2)
}

if (!payloadPath) usage('Missing --payload')
if (!/^[0-9a-f]{64}$/.test(expectedSourceSha)) usage('--expected-source-sha256 must be a 64-character hex SHA-256')
if (prepareReconciliationFlag && !prepareReconciliationPath) usage('Missing path after --prepare-reconciliation')
if (reconcileAdvocatesFlag && !reconcileAdvocatesPath) usage('Missing path after --reconcile-advocates')
if (prepareReconciliationFlag && (dryRun || confirmImport)) {
  usage('Use --prepare-reconciliation alone (not with --dry-run or --confirm-import)')
}
if (dryRun && confirmImport) usage('Use either --dry-run or --confirm-import')
if (!dryRun && !confirmImport && !prepareReconciliationFlag) {
  usage('Refusing to import without --confirm-import (or use --dry-run)')
}

const dbUrl = (process.env.SUPABASE_DB_URL ?? '').trim()
if (confirmImport && !useSupabaseCli) {
  if (!dbUrl) usage('Missing SUPABASE_DB_URL for the target Supabase PostgreSQL database (or pass --use-supabase-cli)')
  if (!/^postgres(?:ql)?:\/\//i.test(dbUrl)) usage('SUPABASE_DB_URL must be a PostgreSQL connection URL')
}

function fail(message) {
  console.error(`Import refused: ${message}`)
  process.exit(1)
}

// ---------------------------------------------------------------------------
// Payload loading and validation
// ---------------------------------------------------------------------------

let payload
let payloadBytes
try {
  payloadBytes = fs.readFileSync(path.resolve(payloadPath))
  payload = JSON.parse(payloadBytes.toString('utf8'))
} catch (error) {
  fail(`unable to read payload JSON (${error.code ?? 'parse error'})`)
}
if (!payload || typeof payload !== 'object' || !payload.meta || typeof payload.meta !== 'object') {
  fail('payload is missing meta')
}
if (payload.meta.noWritesPerformed !== true) fail('payload was not produced by the offline exporter')
if (typeof payload.meta.sourceSha256 !== 'string') fail('payload meta.sourceSha256 is missing')
if (payload.meta.sourceSha256.toLowerCase() !== expectedSourceSha) {
  fail('payload source SQLite SHA-256 does not match --expected-source-sha256')
}
if (!Array.isArray(payload.historical_pdf_artifacts)) fail('payload historical_pdf_artifacts is missing')

const payloadSha = sha256(Buffer.from(canonicalJson(payload)))
const rowsByTable = {}
for (const table of Object.keys(TABLE_SPECS)) {
  if (!Array.isArray(payload[table])) fail(`payload table ${table} is missing or not an array`)
  rowsByTable[table] = payload[table]
}

if (payload.invoice_audit_logs.length !== 16) fail('unexpected legacy audit log count')
for (const audit of payload.invoice_audit_logs) {
  if (audit.actor_firebase_uid !== null) fail(`legacy audit log ${audit.id} has an invented actor`)
  if (audit.source !== 'legacy_sqlite') fail(`legacy audit log ${audit.id} must have source legacy_sqlite`)
}

const settingKeys = payload.settings.map((row) => row.key).sort()
if (JSON.stringify(settingKeys) !== JSON.stringify(ALLOWED_SETTINGS)) {
  fail('settings must contain exactly the four cloud-eligible keys (bank, general, invoice, numbering)')
}

// Generic field/type validation used before any SQL is generated.
function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function isIsoTimestamp(value) {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value))
}

function validateFieldValue(table, row, field, type) {
  const value = row[field]
  const safeLabel = `${table} ${row.id ?? row.key ?? '?'}.${field}`
  switch (type) {
    case 'int':
      if (!Number.isInteger(Number(value))) fail(`${safeLabel} must be an integer`)
      break
    case 'nullableInt':
      if (value !== null && !Number.isInteger(Number(value))) fail(`${safeLabel} must be an integer or null`)
      break
    case 'num':
      if (!Number.isFinite(Number(value))) fail(`${safeLabel} must be a finite number`)
      break
    case 'bool':
      if (typeof value !== 'boolean') fail(`${safeLabel} must be a boolean`)
      break
    case 'str':
      if (typeof value !== 'string') fail(`${safeLabel} must be a string`)
      if (value.includes('\u0000')) fail(`${safeLabel} contains a NUL character`)
      break
    case 'nullableStr':
      if (value !== null && typeof value !== 'string') fail(`${safeLabel} must be a string or null`)
      if (typeof value === 'string' && value.includes('\u0000')) fail(`${safeLabel} contains a NUL character`)
      break
    case 'json':
      if (value === null || value === undefined) fail(`${safeLabel} must be JSON`)
      if (JSON.stringify(value).includes('\\u0000')) fail(`${safeLabel} contains a NUL character`)
      break
    case 'nullableJson':
      if (value !== null && value !== undefined && JSON.stringify(value).includes('\\u0000')) {
        fail(`${safeLabel} contains a NUL character`)
      }
      break
    case 'date':
      if (!isIsoDate(value)) fail(`${safeLabel} must be an ISO date`)
      break
    case 'nullableDate':
      if (value !== null && !isIsoDate(value)) fail(`${safeLabel} must be an ISO date or null`)
      break
    case 'ts':
      if (!isIsoTimestamp(value)) fail(`${safeLabel} must be a timestamp`)
      break
    default:
      fail(`unknown payload field type for ${safeLabel}`)
  }
}

for (const [table, spec] of Object.entries(TABLE_SPECS)) {
  const rows = rowsByTable[table]
  const ids = new Set()
  for (const row of rows) {
    if (!row || typeof row !== 'object') fail(`${table} contains a non-object row`)
    for (const [field, type] of Object.entries(spec.fields)) {
      if (!(field in row)) fail(`${table} row is missing field ${field}`)
      validateFieldValue(table, row, field, type)
    }
    const key = spec.orderBy === 'key' ? row.key : row.id
    if (ids.has(key)) fail(`${table} has a duplicate ${spec.orderBy}`)
    ids.add(key)
  }
}

// Cross-table integrity checks mirroring database constraints.
const invoiceIds = new Set(rowsByTable.invoices.map((row) => Number(row.id)))
const invoiceNumbers = new Set()
for (const invoice of rowsByTable.invoices) {
  const number = String(invoice.invoice_number).trim().toLowerCase()
  if (!number) fail(`invoice ${invoice.id} has an empty number`)
  if (invoiceNumbers.has(number)) fail(`duplicate case-insensitive invoice number on invoice ${invoice.id}`)
  invoiceNumbers.add(number)
  if (!isIsoDate(invoice.invoice_date)) fail(`invoice ${invoice.id} has an invalid invoice_date`)
}
for (const item of rowsByTable.invoice_items) {
  if (!invoiceIds.has(Number(item.invoice_id))) fail(`item ${item.id} references a missing invoice`)
}
for (const audit of rowsByTable.invoice_audit_logs) {
  if (!invoiceIds.has(Number(audit.invoice_id))) fail(`audit ${audit.id} references a missing invoice`)
}
const itemSumByInvoice = new Map()
for (const item of rowsByTable.invoice_items) {
  const key = Number(item.invoice_id)
  itemSumByInvoice.set(key, (itemSumByInvoice.get(key) ?? 0) + Number(item.amount))
}
for (const invoice of rowsByTable.invoices) {
  const sum = Math.round((itemSumByInvoice.get(Number(invoice.id)) ?? 0) * 100) / 100
  if (Math.abs(sum - Number(invoice.subtotal)) > 0.005) {
    fail(`invoice ${invoice.id} item sum does not match subtotal`)
  }
  if (Math.abs(Number(invoice.total_amount) - (Number(invoice.subtotal) + Number(invoice.tax_amount))) > 0.005) {
    fail(`invoice ${invoice.id} total does not match subtotal plus tax`)
  }
}

// Identity high-water marks must cover every existing id so future writes can
// never collide with preserved IDs (e.g. item IDs 1-34, 40-42; high-water 42).
const highWater = payload.meta.sqliteSequence
if (!highWater || typeof highWater !== 'object') fail('payload meta.sqliteSequence is missing; re-export the payload')
const normalizedHighWater = {}
for (const table of SEQUENCE_TABLES) {
  const rows = rowsByTable[table]
  const maxId = rows.reduce((max, row) => Math.max(max, Number(row.id)), 0)
  const recorded = Number(highWater[table] ?? (rows.length === 0 ? 0 : NaN))
  if (!Number.isInteger(recorded) || recorded < maxId || recorded < 0) {
    fail(`invalid sqliteSequence high-water mark for ${table}`)
  }
  normalizedHighWater[table] = recorded
}

const historicalArtifacts = payload.historical_pdf_artifacts
for (const artifact of historicalArtifacts) {
  const invoiceId = Number(artifact.invoice_id)
  if (!invoiceIds.has(invoiceId)) fail('historical PDF artifact references a missing invoice')
  if (artifact.bucket_id !== 'invoice-pdfs') fail('historical PDF artifact bucket must be invoice-pdfs')
  const expectedPrefix = `advocatedesk/invoices/${invoiceId}/historical/`
  if (
    typeof artifact.storage_path !== 'string' ||
    !artifact.storage_path.startsWith(expectedPrefix) ||
    !/^advocatedesk\/invoices\/\d+\/historical\/[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/.test(artifact.storage_path)
  ) {
    fail('historical PDF artifact storage path is invalid')
  }
  if (!/^[0-9a-f]{64}$/.test(String(artifact.sha256))) fail('historical PDF artifact SHA-256 is invalid')
  if (!Number.isInteger(Number(artifact.size_bytes)) || Number(artifact.size_bytes) < 0) {
    fail('historical PDF artifact size is invalid')
  }
  if (artifact.page_count !== null && (!Number.isInteger(Number(artifact.page_count)) || Number(artifact.page_count) <= 0)) {
    fail('historical PDF artifact page count is invalid')
  }
  if (artifact.kind !== 'historical_export') fail('historical PDF artifact kind is invalid')
  if (artifact.created_by_firebase_uid !== null) fail('historical PDF artifact must not invent an actor')
  if (artifact.source !== 'legacy_migration') fail('historical PDF artifact source must be legacy_migration')
  if (artifact.exported_at !== null && !isIsoTimestamp(artifact.exported_at)) {
    fail('historical PDF artifact exported_at is invalid')
  }
}

// ---------------------------------------------------------------------------
// Cloud reconciliation preflight + manifest validation
// ---------------------------------------------------------------------------

function linkedProjectRef() {
  try {
    return fs.readFileSync(path.join(repoRoot, 'supabase', '.temp', 'project-ref'), 'utf8').trim()
  } catch {
    return ''
  }
}

function stripAnsi(text) {
  return String(text ?? '').replace(/\u001b\[[0-9;]*m/g, '')
}

function safeCliError(output, status) {
  const safeLines = stripAnsi(output)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) =>
      /(?:ERROR|FATAL):|unexpected status \d+|failed to run sql query|error running/i.test(line),
    )
    .slice(0, 5)
    .map((line) => line.replace(/\s+/g, ' ').trim().slice(0, 300))
  return `Supabase CLI query exited with status ${status}${safeLines.length ? `: ${safeLines.join(' | ')}` : ''}`
}

function runSupabaseCliQuery(sqlText, { readOnly }) {
  const cliJs = path.join(repoRoot, 'node_modules', 'supabase', 'dist', 'supabase.js')
  if (!fs.existsSync(cliJs)) {
    throw new Error('Supabase CLI package was not found under node_modules/supabase')
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'advocatedesk-sql-'))
  const sqlPath = path.join(tempDir, 'query.sql')
  try {
    fs.writeFileSync(sqlPath, sqlText, { encoding: 'utf8', mode: 0o600 })
    const cliArgs = [cliJs, 'db', 'query', '--remote', '--output', 'json']
    if (readOnly) cliArgs.push('--read-only')
    else cliArgs.push('--yes')
    cliArgs.push('--file', sqlPath)
    const result = spawnSync(process.execPath, cliArgs, {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 128 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1' },
    })
    if (result.error && result.status === null) {
      throw new Error(`Unable to start Supabase CLI query (${result.error.code ?? 'spawn error'})`)
    }
    if (result.status !== 0) {
      throw new Error(safeCliError(result.stderr || result.stdout, result.status ?? 'unknown'))
    }
    if (result.error) {
      throw new Error(`Supabase CLI query failed (${result.error.code ?? 'process error'})`)
    }
    return result.stdout
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

function parseCliResult(output) {
  const text = stripAnsi(output).replace(/^\uFEFF/, '')
  const start = text.indexOf('{')
  if (start < 0) throw new Error('Supabase CLI query returned no JSON result')
  try {
    return JSON.parse(text.slice(start))
  } catch {
    throw new Error('Supabase CLI query returned an unreadable JSON result')
  }
}

function parseSnapshotQueryOutput(output) {
  const outer = parseCliResult(output)
  if (
    !outer ||
    !Array.isArray(outer.rows) ||
    outer.rows.length !== 1 ||
    !outer.rows[0] ||
    typeof outer.rows[0].snapshot !== 'string'
  ) {
    throw new Error('Supabase CLI snapshot query returned an unexpected result shape')
  }
  try {
    return JSON.parse(outer.rows[0].snapshot)
  } catch {
    throw new Error('Supabase CLI snapshot query returned unreadable snapshot JSON')
  }
}

function buildCloudSnapshotQuery() {
  const ownerList = OWNER_UIDS.map((uid) => `'${uid}'`).join(', ')
  const countUnions = BUSINESS_TABLES.map(
    (table) => `select '${table}' as table_name, count(*)::int as row_count from public.${table}`,
  ).join('\n      union all ')
  return `select jsonb_build_object(
    'counts', (select jsonb_object_agg(table_name, row_count) from (
      ${countUnions}
    ) counts),
    'advocates', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id,
        'name', name,
        'qualification', qualification,
        'address', address,
        'phone', phone,
        'email', email,
        'pan_number', pan_number,
        'status', status,
        'created_at', to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'updated_at', to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      ) order by id)
      from public.advocates
    ), '[]'::jsonb),
    'ownerCount', (
      select count(*)::int from public.workspace_members
      where workspace_id = 'advocatedesk' and role = 'owner' and active = true
        and firebase_uid in (${ownerList})
    ),
    'storageObjects', coalesce((
      select jsonb_agg(jsonb_build_object('bucketId', bucket_id, 'name', name) order by name)
      from storage.objects where bucket_id = 'invoice-pdfs'
    ), '[]'::jsonb)
  )::text as snapshot;`
}

function validateCloudCounts(counts) {
  if (!counts || typeof counts !== 'object') throw new Error('cloud snapshot is missing table counts')
  for (const table of BUSINESS_TABLES) {
    if (!Number.isInteger(counts[table]) || counts[table] < 0) {
      throw new Error(`cloud snapshot has an invalid count for ${table}`)
    }
  }
}

function advocateFieldDiff(localRow, cloudRow) {
  if (!cloudRow || typeof cloudRow !== 'object') throw new Error('existing cloud advocate row is missing')
  const mismatched = []
  for (const [field, type] of Object.entries(TABLE_SPECS.advocates.fields)) {
    if (!(field in cloudRow)) {
      throw new Error(`existing cloud advocate id=${localRow.id} is missing field ${field}`)
    }
    const localValue = localRow[field]
    const cloudValue = cloudRow[field]
    let same
    if (type === 'int') same = Number(localValue) === Number(cloudValue)
    else if (type === 'ts') {
      if (!isIsoTimestamp(String(cloudValue))) {
        throw new Error(`existing cloud advocate id=${localRow.id} has invalid timestamp field ${field}`)
      }
      same = new Date(String(localValue)).getTime() === new Date(String(cloudValue)).getTime()
    } else same = String(localValue) === String(cloudValue)
    if (!same) mismatched.push(field)
  }
  const disallowed = mismatched.filter((field) => !RECONCILIATION_ALLOWED_FIELDS.includes(field))
  if (disallowed.length > 0) {
    throw new Error(
      `advocate id=${localRow.id} has unreconciled mismatches outside the approved fields: ${disallowed.join(', ')}`,
    )
  }
  return mismatched
}

function canonicalCloudAdvocateRow(row) {
  const canonical = {}
  for (const [field, type] of Object.entries(TABLE_SPECS.advocates.fields)) {
    const value = row[field]
    if (type === 'int') canonical[field] = Number(value)
    else if (type === 'ts') {
      if (!isIsoTimestamp(String(value))) throw new Error(`cloud advocate row has invalid timestamp field ${field}`)
      canonical[field] = String(value)
    } else canonical[field] = String(value)
  }
  return canonical
}

function buildAdvocateMappings(cloudRows, sourceLabel) {
  const localRows = rowsByTable.advocates
  if (!Array.isArray(cloudRows)) throw new Error(`${sourceLabel} is missing advocate rows`)
  if (cloudRows.length !== localRows.length) {
    throw new Error(
      `${sourceLabel} has ${cloudRows.length} advocate rows, expected ${localRows.length} to preserve/reconcile`,
    )
  }
  const usedCloudIds = new Set()
  const mappings = []
  for (const localRow of [...localRows].sort((a, b) => Number(a.id) - Number(b.id))) {
    const matches = cloudRows.filter((row) => row && String(row.name) === String(localRow.name))
    if (matches.length !== 1) {
      throw new Error(
        `local advocate id=${localRow.id} did not map uniquely to an existing cloud advocate by exact name (matches=${matches.length})`,
      )
    }
    const cloudRow = matches[0]
    if (!Number.isInteger(Number(cloudRow.id))) {
      throw new Error(`existing cloud advocate for local id=${localRow.id} has an invalid id`)
    }
    const cloudId = Number(cloudRow.id)
    if (usedCloudIds.has(cloudId)) {
      throw new Error(`existing cloud advocate id=${cloudId} was matched more than once`)
    }
    usedCloudIds.add(cloudId)
    if (cloudId !== Number(localRow.id)) {
      throw new Error(
        `local advocate id=${localRow.id} maps to cloud advocate id=${cloudId}; non-identity ID remapping is not supported`,
      )
    }
    const canonicalRow = canonicalCloudAdvocateRow(cloudRow)
    const mismatchedFields = advocateFieldDiff(localRow, canonicalRow)
    mappings.push({
      localId: Number(localRow.id),
      cloudId,
      name: localRow.name,
      mismatchedFields,
      existingCloudRow: canonicalRow,
      localRow,
    })
  }
  if (mappings.length !== cloudRows.length || usedCloudIds.size !== cloudRows.length) {
    throw new Error(`${sourceLabel} contains unmapped advocate rows`)
  }
  return mappings
}

function buildExistingNonAdvocateConflicts(counts, sourceLabel) {
  const conflicts = []
  for (const table of BUSINESS_TABLES) {
    if (table === 'advocates') continue
    const count = Number(counts[table] ?? 0)
    if (count > 0) conflicts.push(`${table}=${count}`)
  }
  if (conflicts.length > 0) {
    throw new Error(`${sourceLabel} already has rows in non-advocate business tables: ${conflicts.join(', ')}`)
  }
  return conflicts
}

function prepareReconciliationManifest() {
  const projectRef = linkedProjectRef()
  if (!projectRef) throw new Error('Unable to determine the linked Supabase project ref for preflight')
  const snapshot = parseSnapshotQueryOutput(
    runSupabaseCliQuery(buildCloudSnapshotQuery(), { readOnly: true }),
  )
  validateCloudCounts(snapshot.counts)
  if (Number(snapshot.ownerCount) !== OWNER_UIDS.length) {
    throw new Error(
      `Expected ${OWNER_UIDS.length} active approved owners in cloud snapshot, found ${Number(snapshot.ownerCount) || 0}`,
    )
  }
  if (Number(snapshot.counts.advocates) !== snapshot.advocates.length) {
    throw new Error('cloud snapshot advocate count does not match returned rows')
  }
  buildExistingNonAdvocateConflicts(snapshot.counts, 'cloud snapshot')
  const mappings = buildAdvocateMappings(snapshot.advocates, 'cloud snapshot')

  const manifest = {
    meta: {
      kind: RECONCILIATION_MANIFEST_KIND,
      version: RECONCILIATION_MANIFEST_VERSION,
      generatedAt: new Date().toISOString(),
      projectRef,
      payloadSha256: payloadSha,
      sourceSha256: payload.meta.sourceSha256,
      allowedReconciledFields: RECONCILIATION_ALLOWED_FIELDS,
    },
    snapshot: {
      counts: snapshot.counts,
      ownerCount: Number(snapshot.ownerCount),
      storageObjects: Array.isArray(snapshot.storageObjects) ? snapshot.storageObjects : [],
    },
    mappings: mappings.map((mapping) => ({
      localId: mapping.localId,
      cloudId: mapping.cloudId,
      name: mapping.name,
      mismatchedFields: mapping.mismatchedFields,
      existingCloudRow: mapping.existingCloudRow,
    })),
  }
  const manifestPath = path.resolve(prepareReconciliationPath)
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true })
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  fs.writeFileSync(manifestPath, manifestBytes, { mode: 0o600 })
  const manifestSha = sha256(manifestBytes)
  return {
    status: 'reconciliation-prepared',
    writesPerformed: false,
    projectRef,
    sourceSha256: payload.meta.sourceSha256,
    payloadSha256: payloadSha,
    manifestSha256: manifestSha,
    cloudCounts: snapshot.counts,
    ownerCount: Number(snapshot.ownerCount),
    storageObjectCount: manifest.snapshot.storageObjects.length,
    mapping: mappings.map((mapping) => ({
      localId: mapping.localId,
      cloudId: mapping.cloudId,
      mismatchedFields: mapping.mismatchedFields,
    })),
  }
}

function loadReconciliationManifest() {
  if (!reconcileAdvocatesPath) return null
  let raw
  try {
    raw = fs.readFileSync(path.resolve(reconcileAdvocatesPath))
  } catch (error) {
    fail(`unable to read reconciliation manifest (${error.code ?? 'read error'})`)
  }
  let manifest
  try {
    manifest = JSON.parse(raw.toString('utf8'))
  } catch {
    fail('reconciliation manifest is not valid JSON')
  }
  if (!manifest || typeof manifest !== 'object' || !manifest.meta) fail('reconciliation manifest is missing meta')
  if (manifest.meta.kind !== RECONCILIATION_MANIFEST_KIND || Number(manifest.meta.version) !== RECONCILIATION_MANIFEST_VERSION) {
    fail('reconciliation manifest kind/version is not supported')
  }
  if (String(manifest.meta.sourceSha256).toLowerCase() !== expectedSourceSha) {
    fail('reconciliation manifest source SHA-256 does not match --expected-source-sha256')
  }
  if (manifest.meta.payloadSha256 !== payloadSha) {
    fail('reconciliation manifest payload SHA-256 does not match the supplied payload')
  }
  const allowed = Array.isArray(manifest.meta.allowedReconciledFields)
    ? [...manifest.meta.allowedReconciledFields].sort()
    : []
  if (JSON.stringify(allowed) !== JSON.stringify([...RECONCILIATION_ALLOWED_FIELDS].sort())) {
    fail('reconciliation manifest allowed-field rules do not match this importer')
  }
  if (!manifest.snapshot || !manifest.snapshot.counts) fail('reconciliation manifest is missing cloud snapshot counts')
  validateCloudCounts(manifest.snapshot.counts)
  if (Number(manifest.snapshot.counts.advocates) !== rowsByTable.advocates.length) {
    fail('reconciliation manifest cloud advocate count does not match source payload')
  }
  if (Number(manifest.snapshot.ownerCount) !== OWNER_UIDS.length) {
    fail('reconciliation manifest does not confirm all three active approved owners')
  }
  buildExistingNonAdvocateConflicts(manifest.snapshot.counts, 'reconciliation manifest')
  if (!Array.isArray(manifest.mappings)) fail('reconciliation manifest is missing mappings')
  const cloudRows = manifest.mappings.map((mapping) => {
    if (!mapping || typeof mapping !== 'object' || !mapping.existingCloudRow) {
      fail('reconciliation manifest has a mapping without existingCloudRow')
    }
    const row = { ...mapping.existingCloudRow }
    if (Number(row.id) !== Number(mapping.cloudId)) {
      fail('reconciliation manifest mapping cloud ID does not match existingCloudRow.id')
    }
    return row
  })
  let mappings
  try {
    mappings = buildAdvocateMappings(cloudRows, 'reconciliation manifest')
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
  const byLocalId = new Map(mappings.map((mapping) => [mapping.localId, mapping]))
  for (const manifestMapping of manifest.mappings) {
    const mapping = byLocalId.get(Number(manifestMapping.localId))
    if (!mapping || mapping.cloudId !== Number(manifestMapping.cloudId)) {
      fail('reconciliation manifest local-to-cloud advocate mapping is inconsistent')
    }
    const stored = [...(manifestMapping.mismatchedFields ?? [])].sort()
    const computed = [...mapping.mismatchedFields].sort()
    if (JSON.stringify(stored) !== JSON.stringify(computed)) {
      fail(`reconciliation manifest mismatchedFields for advocate id=${mapping.localId} is stale or inconsistent`)
    }
  }
  return {
    manifestSha256: sha256(raw),
    projectRef: String(manifest.meta.projectRef ?? ''),
    snapshotCounts: manifest.snapshot.counts,
    mappings,
  }
}

function buildTablePlan(reconciliation) {
  const plan = {}
  for (const table of Object.keys(TABLE_SPECS)) {
    const payloadRows = rowsByTable[table].length
    if (table === 'advocates' && reconciliation) {
      plan[table] = {
        payloadRows,
        existingCloudRows: reconciliation.mappings.length,
        insert: 0,
        match: reconciliation.mappings.length,
        skip: 0,
        conflict: 0,
        update: reconciliation.mappings.filter((mapping) => mapping.mismatchedFields.length > 0).length,
      }
    } else {
      plan[table] = {
        payloadRows,
        existingCloudRows: reconciliation ? Number(reconciliation.snapshotCounts[table] ?? 0) : null,
        insert: payloadRows,
        match: 0,
        skip: 0,
        conflict: 0,
        update: 0,
      }
    }
  }
  plan.invoice_pdf_artifacts = {
    payloadRows: historicalArtifacts.length,
    existingCloudRows: reconciliation
      ? Number(reconciliation.snapshotCounts.invoice_pdf_artifacts ?? 0)
      : null,
    insert: historicalArtifacts.length,
    match: 0,
    skip: 0,
    conflict: 0,
    update: 0,
  }
  return plan
}

function reconciliationSummary(reconciliation) {
  if (!reconciliation) return null
  const mappings = [...reconciliation.mappings].sort((a, b) => a.localId - b.localId)
  return {
    manifestSha256: reconciliation.manifestSha256,
    projectRef: reconciliation.projectRef,
    preservedExistingAdvocateIds: mappings.map((mapping) => mapping.cloudId),
    localToCloudAdvocateMap: Object.fromEntries(
      mappings.map((mapping) => [String(mapping.localId), mapping.cloudId]),
    ),
    matchedExistingAdvocates: mappings.length,
    updatedExistingAdvocates: mappings.filter((mapping) => mapping.mismatchedFields.length > 0).length,
    reconciledFields: mappings.map((mapping) => ({
      localId: mapping.localId,
      cloudId: mapping.cloudId,
      fields: mapping.mismatchedFields,
    })),
  }
}

if (prepareReconciliationFlag) {
  try {
    const summary = prepareReconciliationManifest()
    console.log(JSON.stringify(summary, null, 2))
    process.exit(0)
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
}

const reconciliation = loadReconciliationManifest()
if (confirmImport && reconciliation) {
  const currentProjectRef = linkedProjectRef()
  if (!reconciliation.projectRef || currentProjectRef !== reconciliation.projectRef) {
    fail('linked Supabase project ref does not match the reconciliation manifest')
  }
}

// ---------------------------------------------------------------------------
// SQL generation
// ---------------------------------------------------------------------------

function quoteLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

function sqlValue(type, value) {
  switch (type) {
    case 'int':
      return String(Number(value))
    case 'nullableInt':
      return value === null ? 'NULL' : String(Number(value))
    case 'num':
      return Number(value).toFixed(2)
    case 'bool':
      return value ? 'true' : 'false'
    case 'str':
      return quoteLiteral(value)
    case 'nullableStr':
      return value === null ? 'NULL' : quoteLiteral(value)
    case 'json':
      return `${quoteLiteral(JSON.stringify(value))}::jsonb`
    case 'nullableJson':
      return value === null ? 'NULL' : `${quoteLiteral(JSON.stringify(value))}::jsonb`
    case 'date':
      return quoteLiteral(value)
    case 'nullableDate':
      return value === null ? 'NULL' : quoteLiteral(value)
    case 'ts':
      return `${quoteLiteral(value)}::timestamptz`
    default:
      throw new Error(`Unsupported SQL type ${type}`)
  }
}

function insertStatement(table, row) {
  const spec = TABLE_SPECS[table]
  const columns = Object.keys(spec.fields)
  const values = columns.map((column) => sqlValue(spec.fields[column], row[column]))
  return `insert into public.${table} (${columns.join(', ')}) values (${values.join(', ')});`
}

const lines = []
lines.push('-- Generated in memory by scripts/supabase-migration/import-payload.mjs')
lines.push('begin;')
lines.push("set local time zone 'UTC';")
lines.push("set local standard_conforming_strings = on;")
lines.push("set local statement_timeout = '300s';")
lines.push('lock table public.advocates, public.companies, public.advocate_companies,')
lines.push('  public.invoice_templates, public.invoices, public.invoice_items,')
lines.push('  public.invoice_audit_logs, public.invoice_sequences, public.expenses,')
lines.push('  public.settings, public.invoice_pdf_artifacts in access exclusive mode;')

lines.push('do $import_guard$')
lines.push('declare')
lines.push('  v_owners integer;')
lines.push('begin')
lines.push("  if to_regclass('public.workspace_members') is null")
lines.push("     or to_regclass('public.invoices') is null")
lines.push("     or to_regclass('public.invoice_pdf_artifacts') is null")
lines.push("     or to_regclass('storage.objects') is null then")
lines.push("    raise exception 'AdvocateDesk Supabase schema is not fully applied in the target database.';")
lines.push('  end if;')
lines.push(
  `  select count(*) into v_owners from public.workspace_members where workspace_id = 'advocatedesk' and role = 'owner' and active = true and firebase_uid in (${OWNER_UIDS.map(quoteLiteral).join(', ')});`,
)
lines.push(`  if v_owners < ${OWNER_UIDS.length} then`)
lines.push("    raise exception 'All three equal workspace owners must be present as active owners before import.';")
lines.push('  end if;')
if (reconciliation) {
  lines.push(`  if (select count(*) from public.advocates) <> ${reconciliation.mappings.length} then`)
  lines.push("    raise exception 'Existing cloud advocate rows do not match the reviewed reconciliation manifest count.';")
  lines.push('  end if;')
  for (const mapping of reconciliation.mappings) {
    const existing = mapping.existingCloudRow
    const predicates = Object.keys(TABLE_SPECS.advocates.fields).map((field) => {
      const column = field === 'id' ? 'id' : field
      return `${column} = ${sqlValue(TABLE_SPECS.advocates.fields[field], field === 'id' ? mapping.cloudId : existing[field])}`
    })
    lines.push('  if not exists (')
    lines.push('    select 1 from public.advocates')
    lines.push(`    where ${predicates.join(' and ')}`)
    lines.push('  ) then')
    lines.push(
      `    raise exception 'Existing cloud advocate id=${mapping.cloudId} does not match the reviewed preflight snapshot.';`,
    )
    lines.push('  end if;')
  }
  let firstOther = true
  for (const table of BUSINESS_TABLES.slice(1)) {
    lines.push(`${firstOther ? '  if exists' : '     or exists'} (select 1 from public.${table})`)
    firstOther = false
  }
  lines.push('  then')
  lines.push(
    "    raise exception 'Refusing to import: non-advocate business tables must be empty when reconciling existing advocates.';",
  )
  lines.push('  end if;')
} else {
  lines.push('  if exists (select 1 from public.advocates)')
  for (const table of BUSINESS_TABLES.slice(1)) {
    lines.push(`     or exists (select 1 from public.${table})`)
  }
  lines.push('  then')
  lines.push("    raise exception 'Refusing to import into a non-empty workspace. Target business tables must be empty.';")
  lines.push('  end if;')
}
for (const artifact of historicalArtifacts) {
  lines.push(
    `  if not exists (select 1 from storage.objects where bucket_id = 'invoice-pdfs' and name = ${quoteLiteral(artifact.storage_path)}) then`,
  )
  lines.push(
    "    raise exception 'Historical PDF object is missing from private Storage. Upload it before running the data import.';",
  )
  lines.push('  end if;')
}
lines.push('end')
lines.push('$import_guard$;')

for (const table of [
  'advocates',
  'companies',
  'advocate_companies',
  'invoice_templates',
  'invoices',
  'invoice_items',
  'invoice_audit_logs',
  'invoice_sequences',
  'expenses',
  'settings',
]) {
  if (table === 'advocates' && reconciliation) {
    for (const mapping of [...reconciliation.mappings].sort((a, b) => a.localId - b.localId)) {
      if (mapping.mismatchedFields.length === 0) continue
      const assignments = mapping.mismatchedFields.map((field) => {
        const type = TABLE_SPECS.advocates.fields[field]
        return `${field} = ${sqlValue(type, mapping.localRow[field])}`
      })
      lines.push(`update public.advocates set ${assignments.join(', ')} where id = ${mapping.cloudId};`)
    }
    continue
  }
  for (const row of rowsByTable[table]) {
    lines.push(insertStatement(table, row))
  }
}

for (const artifact of historicalArtifacts) {
  lines.push(
    'insert into public.invoice_pdf_artifacts (invoice_id, bucket_id, storage_path, sha256, size_bytes, page_count, kind, exported_at, created_by_firebase_uid, source) values (' +
      [
        Number(artifact.invoice_id),
        quoteLiteral(artifact.bucket_id),
        quoteLiteral(artifact.storage_path),
        quoteLiteral(artifact.sha256),
        Number(artifact.size_bytes),
        artifact.page_count === null ? 'NULL' : Number(artifact.page_count),
        quoteLiteral(artifact.kind),
        artifact.exported_at === null ? 'NULL' : `${quoteLiteral(artifact.exported_at)}::timestamptz`,
        'NULL',
        quoteLiteral(artifact.source),
      ].join(', ') +
      ');',
  )
}

// Restore identity sequences from sqlite_sequence high-water marks.
for (const table of SEQUENCE_TABLES) {
  const mark = normalizedHighWater[table]
  if (mark > 0) {
    lines.push(`select setval(pg_get_serial_sequence('public.${table}', 'id'), ${mark});`)
  } else {
    lines.push(`select setval(pg_get_serial_sequence('public.${table}', 'id'), 1, false);`)
  }
}
lines.push(
  "select setval(pg_get_serial_sequence('public.invoice_pdf_artifacts', 'id'), coalesce((select max(id) from public.invoice_pdf_artifacts), 1), exists (select 1 from public.invoice_pdf_artifacts));",
)

lines.push('do $import_verify$')
lines.push('declare')
lines.push('  v_count integer;')
lines.push('begin')
for (const table of Object.keys(TABLE_SPECS)) {
  lines.push(
    `  select count(*) into v_count from public.${table}; if v_count <> ${rowsByTable[table].length} then raise exception 'Imported row count mismatch for ${table}.'; end if;`,
  )
}
lines.push(
  `  select count(*) into v_count from public.invoice_pdf_artifacts; if v_count <> ${historicalArtifacts.length} then raise exception 'Imported row count mismatch for invoice_pdf_artifacts.'; end if;`,
)
lines.push(
  "  if exists (select 1 from public.invoice_audit_logs where actor_firebase_uid is not null or source <> 'legacy_sqlite') then raise exception 'Legacy audit actor/source invariant failed.'; end if;",
)
lines.push(
  "  if (select count(*) from public.settings) <> 4 or (select count(*) from public.settings where key in ('bank','general','invoice','numbering')) <> 4 then raise exception 'Only the four cloud-eligible settings may be imported.'; end if;",
)
lines.push(
  "  if exists (select 1 from public.invoices i where exists (select 1 from public.invoice_items it where it.invoice_id = i.id) and abs(i.subtotal - (select coalesce(sum(it.amount), 0) from public.invoice_items it where it.invoice_id = i.id)) > 0.01) then raise exception 'Invoice subtotal does not match its imported entries.'; end if;",
)
lines.push(
  `  select count(*) into v_count from public.invoices where is_sample; if v_count <> ${rowsByTable.invoices.filter((row) => row.is_sample).length} then raise exception 'Sample invoice flags mismatch.'; end if;`,
)
lines.push(
  `  select count(*) into v_count from public.invoice_sequences; if v_count <> ${rowsByTable.invoice_sequences.length} then raise exception 'Invoice sequence rows mismatch.'; end if;`,
)
lines.push('end')
lines.push('$import_verify$;')
lines.push('commit;')

const sqlScript = `${lines.join('\n')}\n`

// ---------------------------------------------------------------------------
// psql execution + post-commit field-by-field verification
// ---------------------------------------------------------------------------

function redact(text, dbConnectionUrl) {
  let output = String(text ?? '')
  if (dbConnectionUrl) {
    output = output.split(dbConnectionUrl).join('[redacted-db-url]')
    try {
      const parsed = new URL(dbConnectionUrl)
      if (parsed.password) output = output.split(decodeURIComponent(parsed.password)).join('[redacted]')
    } catch {
      // Ignore unparseable URL fragments in redaction.
    }
  }
  return output
}

function safePsqlError(stderr, dbConnectionUrl, status) {
  const safeLines = redact(stderr, dbConnectionUrl)
    .split(/\r?\n/)
    .filter((line) => /\b(?:ERROR|FATAL):/.test(line) || /^psql: error:/i.test(line.trim()))
    .slice(0, 5)
    .map((line) => line.replace(/\s+/g, ' ').trim().slice(0, 300))
  return `psql exited with status ${status}${safeLines.length ? `: ${safeLines.join(' | ')}` : ''}`
}

const psqlBin = process.env.PSQL_BIN || 'psql'

function runPsql(psqlArgs, input) {
  const result = spawnSync(psqlBin, psqlArgs, {
    input,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...process.env,
      PGCLIENTENCODING: 'UTF8',
      PGCONNECT_TIMEOUT: process.env.PGCONNECT_TIMEOUT || '15',
    },
  })
  if (result.error && result.status === null) {
    if (result.error.code === 'ENOENT') {
      throw new Error('psql executable was not found. Install PostgreSQL client tools or set PSQL_BIN.')
    }
    throw new Error(`Unable to start psql (${result.error.code ?? 'spawn error'})`)
  }
  // On Windows, psql can exit early (e.g. guard refusal) before consuming all
  // stdin, which makes spawnSync report an EOF/EPIPE error alongside the real
  // psql status/stderr. Prefer the sanitized psql error in that case.
  if (result.status !== 0) {
    throw new Error(safePsqlError(result.stderr, dbUrl, result.status ?? (result.error?.code ?? 'unknown')))
  }
  if (result.error) {
    throw new Error(`psql failed (${result.error.code ?? 'process error'})`)
  }
  return result.stdout
}

function buildVerificationSql() {
  const tableQueries = []
  for (const table of Object.keys(TABLE_SPECS)) {
    const spec = TABLE_SPECS[table]
    const fields = Object.keys(spec.fields)
    const selects = fields.map((field) => {
      const type = spec.fields[field]
      const column = `t.${field}`
      if (type === 'ts') {
        return `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${field}`
      }
      if (type === 'date' || type === 'nullableDate') {
        return `case when ${column} is null then null else to_char(${column}, 'YYYY-MM-DD') end as ${field}`
      }
      return `${column} as ${field}`
    })
    tableQueries.push(
      `'${table}', (select coalesce(jsonb_agg(to_jsonb(t) order by t.${spec.orderBy}), '[]'::jsonb) from (select ${selects.join(', ')} from public.${table} t) t)`,
    )
  }
  const sequenceQueries = SEQUENCE_TABLES.map(
    (table) =>
      `'${table}', (select jsonb_build_object('last_value', last_value, 'is_called', is_called) from public.${table}_id_seq)`,
  )
  return [
    'select jsonb_build_object(',
    tableQueries.join(',\n'),
    ", 'invoice_pdf_artifacts', (select coalesce(jsonb_agg(jsonb_build_object(",
    "'id', t.id, 'invoice_id', t.invoice_id, 'bucket_id', t.bucket_id, 'storage_path', t.storage_path,",
    "'sha256', t.sha256, 'size_bytes', t.size_bytes, 'page_count', t.page_count, 'kind', t.kind,",
    "'exported_at', case when t.exported_at is null then null else to_char(t.exported_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') end,",
    "'created_by_firebase_uid', t.created_by_firebase_uid, 'source', t.source) order by t.id), '[]'::jsonb) from public.invoice_pdf_artifacts t)",
    ", 'sequence_state', jsonb_build_object(",
    sequenceQueries.join(',\n'),
    ", 'invoice_pdf_artifacts', (select jsonb_build_object('last_value', last_value, 'is_called', is_called) from public.invoice_pdf_artifacts_id_seq)",
    '))::text as snapshot',
  ].join('\n')
}

function parseVerificationSnapshot(output) {
  // psql output can contain blank lines or status lines depending on client
  // settings/encoding. The verification query emits one compact JSON object on
  // its final result line; scan backwards for a valid JSON object line instead
  // of assuming the very last line is always JSON.
  const lines = String(output ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]
    if (!line.startsWith('{') || !line.endsWith('}')) continue
    try {
      const parsed = JSON.parse(line)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      // Try earlier lines before failing.
    }
  }
  throw new Error('verification query returned no valid JSON snapshot')
}

function canonical(value) {
  return canonicalJson(value)
}

function assertFieldEqual(table, rowKey, field, type, expected, actual) {
  const safeError = `verification failed for ${table} ${rowKey}: ${field} mismatch`
  switch (type) {
    case 'int':
      if (Number(expected) !== Number(actual)) throw new Error(safeError)
      break
    case 'nullableInt':
      if ((expected === null) !== (actual === null)) throw new Error(safeError)
      if (expected !== null && Number(expected) !== Number(actual)) throw new Error(safeError)
      break
    case 'num':
      if (!(Math.abs(Number(expected) - Number(actual)) <= 0.005)) throw new Error(safeError)
      break
    case 'bool':
      if (Boolean(expected) !== Boolean(actual)) throw new Error(safeError)
      break
    case 'str':
      if (String(expected) !== String(actual)) throw new Error(safeError)
      break
    case 'nullableStr':
      if ((expected === null) !== (actual === null)) throw new Error(safeError)
      if (expected !== null && String(expected) !== String(actual)) throw new Error(safeError)
      break
    case 'json':
      if (canonical(expected) !== canonical(actual)) throw new Error(safeError)
      break
    case 'nullableJson': {
      const expNull = expected === null || expected === undefined
      const actNull = actual === null || actual === undefined
      if (expNull !== actNull) throw new Error(safeError)
      if (!expNull && canonical(expected) !== canonical(actual)) throw new Error(safeError)
      break
    }
    case 'date':
      if (String(expected) !== String(actual)) throw new Error(safeError)
      break
    case 'nullableDate':
      if ((expected === null) !== (actual === null)) throw new Error(safeError)
      if (expected !== null && String(expected) !== String(actual)) throw new Error(safeError)
      break
    case 'ts':
      if (new Date(expected).toISOString() !== new Date(actual).toISOString()) throw new Error(safeError)
      break
    default:
      throw new Error(`unsupported verification type for ${table}.${field}`)
  }
}

function verifyImportedSnapshot(snapshot) {
  for (const table of Object.keys(TABLE_SPECS)) {
    const spec = TABLE_SPECS[table]
    const expectedRows = [...rowsByTable[table]].sort((a, b) => {
      if (spec.orderBy === 'key') return String(a.key).localeCompare(String(b.key))
      return Number(a.id) - Number(b.id)
    })
    const actualRows = snapshot[table]
    if (!Array.isArray(actualRows) || actualRows.length !== expectedRows.length) {
      throw new Error(`verification failed for ${table}: row count mismatch`)
    }
    for (let index = 0; index < expectedRows.length; index += 1) {
      const expected = expectedRows[index]
      const actual = actualRows[index]
      const rowKey = spec.orderBy === 'key' ? `key=${expected.key}` : `id=${expected.id}`
      for (const [field, type] of Object.entries(spec.fields)) {
        assertFieldEqual(table, rowKey, field, type, expected[field], actual[field])
      }
    }
  }

  const expectedArtifacts = [...historicalArtifacts].sort((a, b) => Number(a.invoice_id) - Number(b.invoice_id))
  const actualArtifacts = snapshot.invoice_pdf_artifacts
  if (!Array.isArray(actualArtifacts) || actualArtifacts.length !== expectedArtifacts.length) {
    throw new Error('verification failed for invoice_pdf_artifacts: row count mismatch')
  }
  for (let index = 0; index < expectedArtifacts.length; index += 1) {
    const expected = expectedArtifacts[index]
    const actual = actualArtifacts[index]
    const rowKey = `id=${actual.id}`
    assertFieldEqual('invoice_pdf_artifacts', rowKey, 'invoice_id', 'int', expected.invoice_id, actual.invoice_id)
    assertFieldEqual('invoice_pdf_artifacts', rowKey, 'bucket_id', 'str', expected.bucket_id, actual.bucket_id)
    assertFieldEqual('invoice_pdf_artifacts', rowKey, 'storage_path', 'str', expected.storage_path, actual.storage_path)
    assertFieldEqual('invoice_pdf_artifacts', rowKey, 'sha256', 'str', expected.sha256, actual.sha256)
    assertFieldEqual('invoice_pdf_artifacts', rowKey, 'size_bytes', 'int', expected.size_bytes, actual.size_bytes)
    assertFieldEqual(
      'invoice_pdf_artifacts',
      rowKey,
      'page_count',
      'nullableInt',
      expected.page_count,
      actual.page_count,
    )
    assertFieldEqual('invoice_pdf_artifacts', rowKey, 'kind', 'str', expected.kind, actual.kind)
    if (expected.exported_at !== null) {
      assertFieldEqual('invoice_pdf_artifacts', rowKey, 'exported_at', 'ts', expected.exported_at, actual.exported_at)
    } else if (actual.exported_at !== null) {
      throw new Error(`verification failed for invoice_pdf_artifacts ${rowKey}: exported_at mismatch`)
    }
    if (actual.created_by_firebase_uid !== null) {
      throw new Error(`verification failed for invoice_pdf_artifacts ${rowKey}: created_by_firebase_uid mismatch`)
    }
    assertFieldEqual('invoice_pdf_artifacts', rowKey, 'source', 'str', expected.source, actual.source)
  }

  for (const table of SEQUENCE_TABLES) {
    const mark = normalizedHighWater[table]
    const expectedState = mark > 0 ? { last_value: mark, is_called: true } : { last_value: 1, is_called: false }
    const actualState = snapshot.sequence_state[table]
    if (Number(actualState.last_value) !== Number(expectedState.last_value) || actualState.is_called !== expectedState.is_called) {
      throw new Error(`verification failed for ${table} identity sequence state`)
    }
  }
  const artifactState = snapshot.sequence_state.invoice_pdf_artifacts
  const expectedArtifactState =
    actualArtifacts.length > 0
      ? { last_value: Math.max(...actualArtifacts.map((row) => Number(row.id))), is_called: true }
      : { last_value: 1, is_called: false }
  if (
    Number(artifactState.last_value) !== expectedArtifactState.last_value ||
    artifactState.is_called !== expectedArtifactState.is_called
  ) {
    throw new Error('verification failed for invoice_pdf_artifacts identity sequence state')
  }
}

const counts = Object.fromEntries(Object.keys(TABLE_SPECS).map((table) => [table, rowsByTable[table].length]))
const tablePlan = buildTablePlan(reconciliation)
const planSummary = {
  dryRun,
  payloadSha256: payloadSha,
  payloadBytes: payloadBytes.length,
  sourceSha256: payload.meta.sourceSha256,
  counts,
  tablePlan,
  reconciliation: reconciliationSummary(reconciliation),
  sqliteSequenceHighWater: normalizedHighWater,
  cloudEligibleSettings: settingKeys,
  legacyAuditRows: rowsByTable.invoice_audit_logs.length,
  sampleInvoices: rowsByTable.invoices.filter((row) => row.is_sample).length,
  historicalPdfArtifacts: historicalArtifacts.map((artifact) => ({
    invoiceId: artifact.invoice_id,
    storagePath: artifact.storage_path,
    sha256: artifact.sha256,
    sizeBytes: artifact.size_bytes,
  })),
  sqlBytes: Buffer.byteLength(sqlScript, 'utf8'),
}

if (dryRun) {
  console.log(JSON.stringify({ ...planSummary, writesPerformed: false }, null, 2))
  process.exit(0)
}

try {
  let snapshot
  if (useSupabaseCli) {
    runSupabaseCliQuery(sqlScript, { readOnly: false })
    const verificationOutput = runSupabaseCliQuery(buildVerificationSql(), { readOnly: true })
    snapshot = parseSnapshotQueryOutput(verificationOutput)
  } else {
    runPsql(['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', dbUrl, '-f', '-'], sqlScript)
    const verificationOutput = runPsql([
      '-X',
      '-q',
      '-A',
      '-t',
      '-v',
      'ON_ERROR_STOP=1',
      '-d',
      dbUrl,
      '-c',
      buildVerificationSql(),
    ])
    snapshot = parseVerificationSnapshot(verificationOutput)
  }
  verifyImportedSnapshot(snapshot)
  console.log(
    JSON.stringify(
      {
        status: 'imported-and-verified',
        writesPerformed: true,
        ...planSummary,
      },
      null,
      2,
    ),
  )
} catch (error) {
  const message = redact(error instanceof Error ? error.message : String(error), dbUrl)
  console.error(`Import failed (transaction rolled back or verification failed): ${message}`)
  process.exit(1)
}
