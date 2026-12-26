import { execute, persistDatabase, queryAll, queryOne, transaction } from '../connection.js'
import { asRecord, optEmail, optString, reqString } from '../../validation/validate.js'
import type { Advocate, AdvocatePayload, LinkedCompany } from '@advocatedesk/shared'

interface AdvocateRow {
  id: number
  name: string
  qualification: string
  address: string
  phone: string
  email: string
  pan_number: string
  status: 'active' | 'inactive'
  created_at: string
  updated_at: string
  invoice_count: number
  total_billed: number
  amount_received: number
  pending_amount: number
}

const BASE_SELECT = `
  SELECT a.id, a.name, a.qualification, a.address, a.phone, a.email, a.pan_number, a.status, a.created_at, a.updated_at,
    COALESCE((SELECT COUNT(*) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS invoice_count,
    COALESCE((SELECT SUM(i.total_amount) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS total_billed,
    COALESCE((SELECT SUM(i.amount_received) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS amount_received,
    COALESCE((SELECT SUM(i.total_amount - i.amount_received) FROM invoices i WHERE i.advocate_id = a.id AND i.document_status != 'cancelled'), 0) AS pending_amount
  FROM advocates a
`

function companiesForAdvocate(advocateId: number): LinkedCompany[] {
  return queryAll<{ id: number; name: string; shortName: string; category: string }>(
    `SELECT c.id, c.name, c.short_name AS shortName, c.category
     FROM companies c
     INNER JOIN advocate_companies ac ON ac.company_id = c.id
     WHERE ac.advocate_id = ?
     ORDER BY c.short_name COLLATE NOCASE`,
    [advocateId],
  )
}

function mapAdvocate(row: AdvocateRow): Advocate {
  return {
    id: row.id,
    name: row.name,
    qualification: row.qualification,
    address: row.address,
    phone: row.phone,
    email: row.email,
    panNumber: row.pan_number,
    status: row.status,
    invoiceCount: Number(row.invoice_count),
    totalBilled: Number(row.total_billed),
    pendingAmount: Number(row.pending_amount),
    amountReceived: Number(row.amount_received),
    companies: companiesForAdvocate(row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listAdvocates(): Advocate[] {
  return queryAll<AdvocateRow>(`${BASE_SELECT} ORDER BY a.id ASC`).map(mapAdvocate)
}

export function getAdvocate(id: number): Advocate | null {
  const row = queryOne<AdvocateRow>(`${BASE_SELECT} WHERE a.id = ?`, [id])
  return row ? mapAdvocate(row) : null
}

function validateAdvocate(payload: unknown): AdvocatePayload {
  const data = asRecord(payload, 'Advocate details')
  return {
    name: reqString(data.name, 'Advocate name', 160),
    qualification: reqString(data.qualification, 'Qualification', 200),
    address: optString(data.address, 'Office address', 600),
    phone: optString(data.phone, 'Phone number', 80),
    email: optEmail(data.email, 'Email address'),
    panNumber: optString(data.panNumber, 'PAN number', 20).toUpperCase(),
  }
}

export function createAdvocate(payload: unknown): Advocate {
  const data = validateAdvocate(payload)
  const duplicate = queryOne<{ id: number }>('SELECT id FROM advocates WHERE lower(name) = lower(?)', [data.name])
  if (duplicate) throw new Error('An advocate with this name already exists.')
  const now = new Date().toISOString()
  const result = transaction(() =>
    execute(
      `INSERT INTO advocates (name, qualification, address, phone, email, pan_number, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [data.name, data.qualification, data.address, data.phone, data.email, data.panNumber, now, now],
    ),
  )
  const created = getAdvocate(result.lastInsertId)
  if (!created) throw new Error('Unable to load the newly created advocate.')
  return created
}

export function updateAdvocate(id: number, payload: unknown): Advocate {
  const existing = getAdvocate(id)
  if (!existing) throw new Error('Advocate not found.')
  const data = validateAdvocate(payload)
  const duplicate = queryOne<{ id: number }>(
    'SELECT id FROM advocates WHERE lower(name) = lower(?) AND id != ?',
    [data.name, id],
  )
  if (duplicate) throw new Error('An advocate with this name already exists.')
  transaction(() => {
    execute(
      `UPDATE advocates SET name = ?, qualification = ?, address = ?, phone = ?, email = ?, pan_number = ?, updated_at = ?
       WHERE id = ?`,
      [data.name, data.qualification, data.address, data.phone, data.email, data.panNumber, new Date().toISOString(), id],
    )
  })
  const updated = getAdvocate(id)
  if (!updated) throw new Error('Unable to load the updated advocate.')
  return updated
}

export function toggleAdvocateStatus(id: number): Advocate {
  const existing = getAdvocate(id)
  if (!existing) throw new Error('Advocate not found.')
  const nextStatus = existing.status === 'active' ? 'inactive' : 'active'
  transaction(() => {
    execute('UPDATE advocates SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, new Date().toISOString(), id])
  })
  const updated = getAdvocate(id)
  if (!updated) throw new Error('Unable to load the updated advocate.')
  return updated
}

export function advocateExists(id: number): boolean {
  return Boolean(queryOne<{ id: number }>('SELECT id FROM advocates WHERE id = ?', [id]))
}

export function updateAdvocateCompanies(advocateId: number, companyIds: number[]): void {
  transaction(() => {
    execute('DELETE FROM advocate_companies WHERE advocate_id = ?', [advocateId])
    const now = new Date().toISOString()
    for (const companyId of companyIds) {
      execute('INSERT OR IGNORE INTO advocate_companies (advocate_id, company_id, created_at) VALUES (?, ?, ?)', [
        advocateId,
        companyId,
        now,
      ])
    }
  })
  persistDatabase()
}
