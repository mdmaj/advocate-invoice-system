import * as companyRepository from '../db/repositories/companyRepository.js'
import type { Company, InvoiceTemplate } from '@advocatedesk/shared'

export function listCompanies(options?: { activeOnly?: boolean }): Company[] {
  return companyRepository.listCompanies(options)
}

export function listCompaniesByAdvocate(advocateId: number): Company[] {
  return companyRepository.listCompaniesByAdvocate(advocateId)
}

export function getCompany(id: number): Company {
  const company = companyRepository.getCompany(id)
  if (!company) throw new Error('Company not found.')
  return company
}

export function createCompany(payload: unknown): Company {
  return companyRepository.createCompany(payload)
}

export function updateCompany(id: number, payload: unknown): Company {
  return companyRepository.updateCompany(id, payload)
}

export function toggleCompanyStatus(id: number): Company {
  return companyRepository.toggleCompanyStatus(id)
}

export function listTemplates(companyId: number): InvoiceTemplate[] {
  return companyRepository.listTemplates(companyId)
}

export function getTemplateById(templateId: number): InvoiceTemplate | null {
  return companyRepository.getTemplateById(templateId)
}

export function getDefaultTemplateForCompany(companyId: number): InvoiceTemplate | null {
  return companyRepository.getDefaultTemplateForCompany(companyId)
}

export function companyExists(id: number): boolean {
  return companyRepository.companyExists(id)
}
