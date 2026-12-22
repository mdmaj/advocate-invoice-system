import { execute, persistDatabase, queryAll, queryOne, transaction } from '../connection'
import { asRecord, optString, reqId, reqString } from '../../ipc/validate'
import {
  getTemplateConfig,
  reimbursementTemplateConfigForCompany,
  templateConfigForCompany,
  TEMPLATE_CONFIGS,
} from '../../../src/shared/invoiceTemplates'
import type {
  Company,
  InvoiceTemplate,
  LinkedAdvocate,
  TemplateConfig,
} from '../../../src/types'

interface CompanyRow {
  id: number
  name: string
  short_name: string
  category: string
  address: string
  contact_details: string
  gstin: string
  template_key: string
  status: 'active' | 'inactive'
  created_at: string
  updated_at: string
  invoice_count: number
  total_billed: number
}

interface TemplateRow {
  id: number
  company_id: number
  template_name: string
  template_configuration: string
  is_default: number
  created_at: string
  updated_at: string
}

const COMPANY_SELECT = `
  SELECT c.id, c.name, c.short_name, c.category, c.address, c.contact_details, c.gstin, c.template_key, c.status,
    c.created_at, c.updated_at,
    COALESCE((SELECT COUNT(*) FROM invoices i WHERE i.company_id = c.id AND i.document_status != 'cancelled'), 0) AS invoice_count,
    COALESCE((SELECT SUM(i.total_amount) FROM invoices i WHERE i.company_id = c.id AND i.document_status != 'cancelled'), 0) AS total_billed
  FROM companies c
`

function mapTemplate(row: TemplateRow): InvoiceTemplate {
  let config: TemplateConfig
  try {
    config = JSON.parse(row.template_configuration) as TemplateConfig
  } catch {
    config = getTemplateConfig('standard')
  }
  return {
    id: row.id,
    companyId: row.company_id,
    templateName: row.template_name,
    templateConfiguration: config,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listTemplates(companyId: number): InvoiceTemplate[] {
  return queryAll<TemplateRow>(
    'SELECT * FROM invoice_templates WHERE company_id = ? ORDER BY is_default DESC, id ASC',
    [companyId],
  ).map(mapTemplate)
}

export function getTemplateById(templateId: number): InvoiceTemplate | null {
  const row = queryOne<TemplateRow>('SELECT * FROM invoice_templates WHERE id = ?', [templateId])
  return row ? mapTemplate(row) : null
}

function advocatesForCompany(companyId: number): LinkedAdvocate[] {
  return queryAll<LinkedAdvocate>(
    `SELECT a.id, a.name, a.qualification
     FROM advocates a
     INNER JOIN advocate_companies ac ON ac.advocate_id = a.id
     WHERE ac.company_id = ?
     ORDER BY a.id ASC`,
    [companyId],
  )
}

function mapCompany(row: CompanyRow): Company {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name,
    category: row.category,
    address: row.address,
    contactDetails: row.contact_details,
    gstin: row.gstin,
    templateKey: row.template_key,
    status: row.status,
    invoiceCount: Number(row.invoice_count),
    totalBilled: Number(row.total_billed),
    advocates: advocatesForCompany(row.id),
    templates: listTemplates(row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listCompanies(options?: { activeOnly?: boolean }): Company[] {
  const where = options?.activeOnly ? "WHERE c.status = 'active'" : ''
  return queryAll<CompanyRow>(`${COMPANY_SELECT} ${where} ORDER BY c.short_name COLLATE NOCASE`).map(mapCompany)
}

export function listCompaniesByAdvocate(advocateId: number): Company[] {
  return queryAll<CompanyRow>(
    `${COMPANY_SELECT}
     INNER JOIN advocate_companies ac ON ac.company_id = c.id
     WHERE ac.advocate_id = ? AND c.status = 'active'
     ORDER BY c.short_name COLLATE NOCASE`,
    [advocateId],
  ).map(mapCompany)
}

export function getCompany(id: number): Company | null {
  const row = queryOne<CompanyRow>(`${COMPANY_SELECT} WHERE c.id = ?`, [id])
  return row ? mapCompany(row) : null
}

interface ValidatedCompany {
  name: string
  shortName: string
  category: string
  address: string
  contactDetails: string
  gstin: string
  advocateIds: number[]
  templateKey: string
}

function validateCompany(payload: unknown): ValidatedCompany {
  const data = asRecord(payload, 'Company details')
  const rawIds = Array.isArray(data.advocateIds) ? data.advocateIds : []
  const advocateIds = Array.from(new Set(rawIds.map((id) => reqId(id, 'Advocate'))))
  for (const advocateId of advocateIds) {
    const exists = queryOne<{ id: number }>('SELECT id FROM advocates WHERE id = ?', [advocateId])
    if (!exists) throw new Error('One of the selected advocates no longer exists.')
  }
  const templateKey = optString(data.templateKey, 'Template', 60) || 'standard'
  if (!TEMPLATE_CONFIGS[templateKey]) throw new Error('Selected invoice template is invalid.')
  return {
    name: reqString(data.name, 'Company name', 200),
    shortName: reqString(data.shortName, 'Short name', 60),
    category: optString(data.category, 'Category', 100),
    address: optString(data.address, 'Address', 800),
    contactDetails: optString(data.contactDetails, 'Contact details', 400),
    gstin: optString(data.gstin, 'GSTIN / Registration number', 40).toUpperCase(),
    advocateIds,
    templateKey,
  }
}

function ensureUniqueCompany(name: string, shortName: string, excludeId?: number): void {
  const dupName = queryOne<{ id: number }>(
    'SELECT id FROM companies WHERE lower(name) = lower(?) AND id != ?',
    [name, excludeId ?? 0],
  )
  if (dupName) throw new Error('A company with this name already exists.')
  const dupShort = queryOne<{ id: number }>(
    'SELECT id FROM companies WHERE lower(short_name) = lower(?) AND id != ?',
    [shortName, excludeId ?? 0],
  )
  if (dupShort) throw new Error('A company with this short name already exists.')
}

function replaceAssociations(companyId: number, advocateIds: number[]): void {
  execute('DELETE FROM advocate_companies WHERE company_id = ?', [companyId])
  const now = new Date().toISOString()
  for (const advocateId of advocateIds) {
    execute(
      'INSERT OR IGNORE INTO advocate_companies (advocate_id, company_id, created_at) VALUES (?, ?, ?)',
      [advocateId, companyId, now],
    )
  }
}

function hasReimbursementTemplate(companyId: number): boolean {
  return queryAll<TemplateRow>('SELECT * FROM invoice_templates WHERE company_id = ?', [companyId]).some((row) => {
    try {
      const config = JSON.parse(row.template_configuration) as Partial<TemplateConfig>
      if (config.documentType === 'reimbursement') return true
      return /reimburs/i.test(String(config.title ?? ''))
    } catch {
      return false
    }
  })
}

function ensureCompanionReimbursementTemplate(companyId: number, templateKey: string, now: string): void {
  if (hasReimbursementTemplate(companyId)) return
  const config = reimbursementTemplateConfigForCompany(templateKey)
  execute(
    `INSERT INTO invoice_templates (company_id, template_name, template_configuration, is_default, created_at, updated_at)
     VALUES (?, ?, ?, 0, ?, ?)`,
    [companyId, config.label, JSON.stringify(config), now, now],
  )
}

export function createCompany(payload: unknown): Company {
  const data = validateCompany(payload)
  ensureUniqueCompany(data.name, data.shortName)
  const now = new Date().toISOString()
  const companyId = transaction(() => {
    const result = execute(
      `INSERT INTO companies (name, short_name, category, address, contact_details, gstin, template_key, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [data.name, data.shortName, data.category, data.address, data.contactDetails, data.gstin, data.templateKey, now, now],
    )
    const id = result.lastInsertId
    replaceAssociations(id, data.advocateIds)
    const config = templateConfigForCompany(data.templateKey)
    execute(
      `INSERT INTO invoice_templates (company_id, template_name, template_configuration, is_default, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
      [id, config.label, JSON.stringify(config), now, now],
    )
    ensureCompanionReimbursementTemplate(id, data.templateKey, now)
    return id
  })
  const created = getCompany(companyId)
  if (!created) throw new Error('Unable to load the newly created company.')
  return created
}

export function updateCompany(id: number, payload: unknown): Company {
  const existing = getCompany(id)
  if (!existing) throw new Error('Company not found.')
  const data = validateCompany(payload)
  ensureUniqueCompany(data.name, data.shortName, id)
  transaction(() => {
    execute(
      `UPDATE companies SET name = ?, short_name = ?, category = ?, address = ?, contact_details = ?, gstin = ?, template_key = ?, updated_at = ?
       WHERE id = ?`,
      [data.name, data.shortName, data.category, data.address, data.contactDetails, data.gstin, data.templateKey, new Date().toISOString(), id],
    )
    replaceAssociations(id, data.advocateIds)
    if (existing.templateKey !== data.templateKey) {
      const now = new Date().toISOString()
      const usage = queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM invoices WHERE company_id = ?', [id])
      const templateConfig = templateConfigForCompany(data.templateKey)
      if (Number(usage?.count ?? 0) === 0) {
        execute('DELETE FROM invoice_templates WHERE company_id = ?', [id])
      } else {
        execute('UPDATE invoice_templates SET is_default = 0 WHERE company_id = ?', [id])
      }
      execute(
        `INSERT INTO invoice_templates (company_id, template_name, template_configuration, is_default, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?)`,
        [id, templateConfig.label, JSON.stringify(templateConfig), now, now],
      )
      ensureCompanionReimbursementTemplate(id, data.templateKey, now)
    }
  })
  const updated = getCompany(id)
  if (!updated) throw new Error('Unable to load the updated company.')
  return updated
}

export function toggleCompanyStatus(id: number): Company {
  const existing = getCompany(id)
  if (!existing) throw new Error('Company not found.')
  const nextStatus = existing.status === 'active' ? 'inactive' : 'active'
  transaction(() => {
    execute('UPDATE companies SET status = ?, updated_at = ? WHERE id = ?', [nextStatus, new Date().toISOString(), id])
  })
  const updated = getCompany(id)
  if (!updated) throw new Error('Unable to load the updated company.')
  return updated
}

export function companyExists(id: number): boolean {
  return Boolean(queryOne<{ id: number }>('SELECT id FROM companies WHERE id = ?', [id]))
}

export function getDefaultTemplateForCompany(companyId: number): InvoiceTemplate | null {
  const row = queryOne<TemplateRow>(
    'SELECT * FROM invoice_templates WHERE company_id = ? ORDER BY is_default DESC, id ASC LIMIT 1',
    [companyId],
  )
  return row ? mapTemplate(row) : null
}

export function refreshPersisted(): void {
  persistDatabase()
}
