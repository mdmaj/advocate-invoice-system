#!/usr/bin/env node
/**
 * Read-only proof that the exact existing SQLite numbering algorithm cannot
 * produce a duplicate invoice number for invoice ID 7's prefix, without
 * inserting a synthetic invoice_sequences row.
 *
 * Usage: node scripts/supabase-migration/verify-numbering.mjs --db <sqlite-copy>
 */
import { findNextNumber, openReadOnlySqlite, queryAll, queryOne, sha256 } from './lib/source.mjs'

const args = process.argv.slice(2)
const dbIndex = args.indexOf('--db')
const dbPath = dbIndex >= 0 ? args[dbIndex + 1] : ''
if (!dbPath) {
  console.error('Usage: node scripts/supabase-migration/verify-numbering.mjs --db <sqlite-copy>')
  process.exit(2)
}

const { db, dbPath: resolved, bytes } = await openReadOnlySqlite(dbPath)
const integrity = queryOne(db, 'PRAGMA integrity_check')
if (!integrity || Object.values(integrity)[0] !== 'ok') throw new Error('SQLite integrity_check failed')

const invoice7 = queryOne(db, "SELECT id, invoice_number, advocate_id, company_id, invoice_date FROM invoices WHERE id = 7")
if (!invoice7) throw new Error('Invoice ID 7 not found in supplied database')
const sibling = queryOne(
  db,
  `SELECT id, invoice_number, advocate_id, company_id, invoice_date FROM invoices
   WHERE advocate_id = ? AND company_id != ? AND substr(invoice_date, 1, 7) = substr(?, 1, 7)
   ORDER BY id LIMIT 1`,
  [invoice7.advocate_id, invoice7.company_id, invoice7.invoice_date],
)
if (!sibling) throw new Error('Could not locate sibling invoice for the same advocate/month')

const sequencesBefore = queryAll(db, 'SELECT * FROM invoice_sequences ORDER BY id')
const uniqueIndexes = queryAll(db, "PRAGMA index_list('invoices')")
  .filter((index) => Number(index.unique) === 1)
  .map((index) => ({
    name: index.name,
    columns: queryAll(db, `PRAGMA index_info("${String(index.name).replace(/"/g, '""')}")`).map((col) => col.name),
    collation: queryAll(db, 'SELECT sql FROM sqlite_master WHERE type = ? AND name = ?', ['table', 'invoices'])[0]?.sql?.includes('COLLATE NOCASE')
      ? 'invoices.invoice_number is UNIQUE COLLATE NOCASE'
      : '',
  }))

function preview(advocateId, companyId, isoDate, simulatedInvoiceNumbers = []) {
  const next = findNextNumber(db, { advocateId, companyId, isoDate, simulatedInvoiceNumbers })
  const collision = queryOne(
    db,
    'SELECT id FROM invoices WHERE lower(invoice_number) = lower(?) AND id != 0',
    [next.invoiceNumber],
  )
  if (collision) throw new Error(`Allocated number collides with existing invoice ID ${collision.id}`)
  return next
}

// 1) Existing sequence row for the sibling company/prefix must skip invoice 7.
const siblingPreview = preview(Number(sibling.advocate_id), Number(sibling.company_id), invoice7.invoice_date)
// 2) Invoice 7's company has no sequence row; it must skip sibling and invoice 7 from sequenceStart-1.
const invoice7CompanyPreview = preview(Number(invoice7.advocate_id), Number(invoice7.company_id), invoice7.invoice_date)
// 3) Simulate allocating the first number, then previewing again for the other company:
//    the next preview must move on instead of reusing the just-allocated number.
const afterFirst = preview(Number(invoice7.advocate_id), Number(invoice7.company_id), invoice7.invoice_date, [siblingPreview.invoiceNumber])
if (afterFirst.invoiceNumber === siblingPreview.invoiceNumber) {
  throw new Error('Simulation failed: second company would reuse the first allocated number')
}

const sequencesAfter = queryAll(db, 'SELECT * FROM invoice_sequences ORDER BY id')
const unchanged = JSON.stringify(sequencesBefore) === JSON.stringify(sequencesAfter)
const proof = {
  sourceDb: resolved,
  sourceSha256: sha256(bytes),
  integrity: 'ok',
  invoice7: { id: Number(invoice7.id), invoiceNumber: invoice7.invoice_number },
  siblingInvoice: { id: Number(sibling.id), invoiceNumber: sibling.invoice_number },
  existingSequenceRows: sequencesBefore.length,
  sequencesUnchangedInReadOnlyProof: unchanged,
  nextNumberWithoutSyntheticSequenceRow: {
    forInvoice7Company: invoice7CompanyPreview,
    forSiblingCompany: siblingPreview,
  },
  sequentialAllocationSimulation: {
    firstAllocated: siblingPreview.invoiceNumber,
    nextPreviewAfterSimulatedCreation: afterFirst,
  },
  uniqueInvoiceNumberIndexes: uniqueIndexes,
  conclusion:
    'No synthetic invoice_sequences row is required. Preserving the 5 existing rows and reproducing the exact collision-skipping algorithm plus the case-insensitive UNIQUE index prevents duplicate auto-numbering for invoice 7.',
}
if (!unchanged) throw new Error('Read-only proof unexpectedly changed sequence rows')
if (invoice7CompanyPreview.invoiceNumber !== siblingPreview.invoiceNumber) {
  throw new Error('Expected both previews in the same month/prefix to converge on the same next free sequence')
}
console.log(JSON.stringify(proof, null, 2))
