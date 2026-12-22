import type { Database } from 'sql.js'
import { reimbursementTemplateConfigForCompany } from '../../src/shared/invoiceTemplates'
import type { TemplateConfig } from '../../src/types'

function companyHasReimbursementTemplate(db: Database, companyId: number): boolean {
  const result = db.exec('SELECT template_configuration FROM invoice_templates WHERE company_id = ?', [companyId])
  const rows = result[0]?.values ?? []
  return rows.some((row) => {
    try {
      const config = JSON.parse(String(row[0] ?? '{}')) as Partial<TemplateConfig>
      if (config.documentType === 'reimbursement') return true
      return /reimburs/i.test(String(config.title ?? ''))
    } catch {
      return false
    }
  })
}

/**
 * Ensures every existing company has a companion Reimbursement Invoice template.
 * Idempotent: safe to run on every application start after migrations and seed.
 */
export function ensureCompanionInvoiceTemplates(db: Database): void {
  const result = db.exec('SELECT id, template_key FROM companies ORDER BY id')
  const companies = result[0]?.values ?? []
  if (companies.length === 0) return
  const now = new Date().toISOString()

  for (const row of companies) {
    const companyId = Number(row[0])
    const templateKey = String(row[1] ?? 'standard')
    if (!Number.isFinite(companyId) || companyHasReimbursementTemplate(db, companyId)) continue
    const config = reimbursementTemplateConfigForCompany(templateKey)
    db.run(
      `INSERT INTO invoice_templates (company_id, template_name, template_configuration, is_default, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)`,
      [companyId, config.label, JSON.stringify(config), now, now],
    )
  }
}
