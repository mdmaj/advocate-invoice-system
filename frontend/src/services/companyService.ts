import type { Company, CompanyPayload, InvoiceTemplate } from '@advocatedesk/shared'
import { getApi } from './api'

export const companyService = {
  list: (): Promise<Company[]> => getApi().companies.list(),
  listByAdvocate: (advocateId: number): Promise<Company[]> => getApi().companies.listByAdvocate(advocateId),
  get: (id: number): Promise<Company> => getApi().companies.get(id),
  create: (payload: CompanyPayload): Promise<Company> => getApi().companies.create(payload),
  update: (id: number, payload: CompanyPayload): Promise<Company> => getApi().companies.update(id, payload),
  toggleStatus: (id: number): Promise<Company> => getApi().companies.toggleStatus(id),
  templates: (companyId: number): Promise<InvoiceTemplate[]> => getApi().companies.templates(companyId),
}
