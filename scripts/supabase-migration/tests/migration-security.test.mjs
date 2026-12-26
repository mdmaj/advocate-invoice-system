import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const thisDir = path.dirname(fileURLToPath(import.meta.url))
const migrationsDir = path.resolve(thisDir, '..', '..', '..', 'supabase', 'migrations')
const schemaSql = fs.readFileSync(path.join(migrationsDir, '20261225000001_initial_schema.sql'), 'utf8')
const rpcSql = fs.readFileSync(path.join(migrationsDir, '20261225000002_write_rpcs.sql'), 'utf8')
const allSql = `${schemaSql}\n${rpcSql}`

const APPROVED_OWNERS = [
  'gptNCK1qxdV9JipddeZZJJvcdig2',
  'xUW7KqTF0BTTs0PgNqyN2kyRASK2',
  'Tw9AouwntYdHqzwe2Ds0zDf9dO92',
]

const TABLES = [
  'workspace_members',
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

const CLIENT_GRANTED_FUNCTIONS = new Set([
  'is_active_member',
  'next_invoice_number_preview',
  'cloud_check_access',
  'cloud_create_advocate',
  'cloud_update_advocate',
  'cloud_toggle_advocate_status',
  'cloud_save_company',
  'cloud_toggle_company_status',
  'cloud_create_invoice',
  'cloud_update_invoice',
  'cloud_finalize_invoice',
  'cloud_cancel_invoice',
  'cloud_record_invoice_payment',
  'cloud_mark_invoice_paid',
  'cloud_mark_invoice_unpaid',
  'cloud_register_pdf_artifact',
  'cloud_create_expense',
  'cloud_update_expense',
  'cloud_cancel_expense',
  'cloud_restore_expense',
  'cloud_update_settings',
])

test('migrations seed exactly the three approved owners with identical active owner rows', () => {
  const seedBlocks = [...schemaSql.matchAll(/insert\s+into\s+public\.workspace_members[\s\S]*?;/gi)]
  assert.equal(seedBlocks.length, 1)
  const block = seedBlocks[0][0]
  const rows = [...block.matchAll(/\('advocatedesk',\s*'([^']+)',\s*'([^']+)',\s*(true|false)\)/g)].map(
    (match) => ({ uid: match[1], role: match[2], active: match[3] === 'true' }),
  )
  assert.equal(rows.length, 3)
  assert.deepEqual(
    rows.map((row) => row.uid).sort(),
    [...APPROVED_OWNERS].sort(),
  )
  assert.equal(new Set(rows.map((row) => row.uid)).size, 3)
  for (const row of rows) {
    assert.equal(row.role, 'owner')
    assert.equal(row.active, true)
  }
  assert.match(block, /on conflict \(workspace_id, firebase_uid\) do nothing/i)
  assert.doesNotMatch(allSql, /create policy[^;]*\bon public\.workspace_members for (insert|update|delete)/i)
})

test('all 12 public tables enable RLS, expose member SELECT only, and protect sequences', () => {
  assert.equal([...schemaSql.matchAll(/create table public\./gi)].length, TABLES.length)
  assert.equal([...schemaSql.matchAll(/enable row level security/gi)].length, TABLES.length)
  for (const table of TABLES) {
    assert.match(schemaSql, new RegExp(`create table public\\.${table} \\(`))
    assert.match(schemaSql, new RegExp(`alter table public\\.${table} enable row level security;`))
    assert.match(
      schemaSql,
      new RegExp(`create policy "active_members_read_${table}"[\\s\\S]*?for select to authenticated\\s+using \\(public\\.is_active_member\\(\\)\\);`),
    )
  }
  assert.match(schemaSql, /revoke all on all tables in schema public from anon, authenticated;/i)
  assert.match(schemaSql, /revoke all on all sequences in schema public from anon, authenticated;/i)
  assert.doesNotMatch(allSql, /grant\s+(?:all|insert|update|delete|truncate|references|trigger)\b[^;]*\bon\s+(?:all\s+)?(?:tables|sequences)?[^;]*\bto\s+(?:anon|authenticated|public)\b/i)
  assert.doesNotMatch(allSql, /grant\s+select\b[^;]*\bto\s+(?:anon|public)\b/i)
})

test('migration creates a private invoice-pdfs bucket and immutable member Storage policies', () => {
  assert.match(
    schemaSql,
    /insert into storage\.buckets \(id, name, public, file_size_limit, allowed_mime_types\)\s+values \('invoice-pdfs', 'invoice-pdfs', false, 20971520, array\['application\/pdf'\]\)/i,
  )
  assert.match(schemaSql, /on conflict \(id\) do update\s+set public = false/i)
  assert.doesNotMatch(schemaSql, /set public = true/i)
  const storagePolicies = [...schemaSql.matchAll(/create policy[\s\S]*?\bon storage\.objects\b[\s\S]*?;/gi)].map(
    (match) => match[0],
  )
  assert.equal(storagePolicies.length, 2)
  assert.equal(storagePolicies.filter((policy) => /for select to authenticated/i.test(policy)).length, 1)
  assert.equal(storagePolicies.filter((policy) => /for insert to authenticated/i.test(policy)).length, 1)
  assert.equal(storagePolicies.filter((policy) => /for (update|delete|all)\b/i.test(policy)).length, 0)
  for (const policy of storagePolicies) {
    assert.match(policy, /bucket_id = 'invoice-pdfs'/)
    assert.match(policy, /public\.is_active_member\(\)/)
  }
  assert.match(schemaSql, /name ~ '\^advocatedesk\/invoices\/\[0-9\]\+\/current\/\[0-9\]\+-\[0-9a-f\]\{64\}\\\.pdf\$'/)
})

test('all 30 functions use an empty search_path, explicitly revoke client roles, and grant only the allowlist', () => {
  const declarations = [
    ...allSql.matchAll(/create or replace function public\.([a-z0-9_]+)\s*\(/gi),
  ]
  const names = declarations.map((match) => match[1])
  assert.equal(names.length, 30)
  assert.equal(new Set(names).size, 30)

  for (const match of declarations) {
    const start = match.index ?? 0
    const end = allSql.indexOf('$$;', start)
    assert.ok(end > start, `function ${match[1]} body terminator missing`)
    const body = allSql.slice(start, end + 3)
    assert.match(body, /set search_path = ''/i, `${match[1]} must set an empty search_path`)
    assert.match(
      allSql.slice(end),
      new RegExp(`revoke all on function public\\.${match[1]}\\s*\\([^;]*\\) from public, anon, authenticated;`, 'i'),
      `${match[1]} must explicitly revoke PUBLIC/anon/authenticated`,
    )
  }

  const granted = new Set(
    [...allSql.matchAll(/grant execute on function public\.([a-z0-9_]+)\s*\([^;]*?\) to authenticated;/gi)].map(
      (match) => match[1],
    ),
  )
  assert.deepEqual(granted, CLIENT_GRANTED_FUNCTIONS)
  assert.doesNotMatch(allSql, /grant\s+execute\s+on\s+function[^;]*\bto\s+(?:anon|public)\b/i)

  for (const internal of [
    'cloud_require_member',
    'allocate_invoice_number',
    'advocate_initials',
    'format_invoice_number',
    'cloud_insert_company_templates',
    'cloud_insert_invoice_items',
    'cloud_validate_invoice_refs',
    'cloud_validate_manual_invoice_number',
    'cloud_validate_invoice_totals',
  ]) {
    assert.equal(granted.has(internal), false, `${internal} must remain internal-only`)
  }
})

test('migrations contain no destructive top-level DDL/RLS-disabling statements', () => {
  for (const sql of [schemaSql, rpcSql]) {
    assert.doesNotMatch(sql, /^\s*(?:drop\s+(?:table|schema|function|policy|column)|truncate\b)/im)
    assert.doesNotMatch(sql, /disable\s+row\s+level\s+security/i)
    assert.doesNotMatch(sql, /reset\s+role|set\s+role\s+/i)
  }
  assert.match(schemaSql, /create unique index invoices_invoice_number_ci_uniq on public\.invoices \(lower\(invoice_number\)\);/i)
  assert.match(
    schemaSql,
    /create table public\.settings \([\s\S]*?key text primary key check \(key in \('general', 'numbering', 'invoice', 'bank'\)\)/i,
  )
})
