import type { IpcMain } from 'electron'
import { handle } from './register'
import { reqId } from './validate'
import {
  createCompany,
  getCompany,
  listCompanies,
  listCompaniesByAdvocate,
  listTemplates,
  toggleCompanyStatus,
  updateCompany,
} from '../database/repositories/companyRepository'

export function registerCompanyHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'companies:list', () => listCompanies())
  handle(ipcMain, 'companies:listByAdvocate', (_event, advocateId: unknown) =>
    listCompaniesByAdvocate(reqId(advocateId, 'Advocate ID')),
  )
  handle(ipcMain, 'companies:get', (_event, id: unknown) => {
    const company = getCompany(reqId(id, 'Company ID'))
    if (!company) throw new Error('Company not found.')
    return company
  })
  handle(ipcMain, 'companies:create', (_event, payload: unknown) => createCompany(payload))
  handle(ipcMain, 'companies:update', (_event, id: unknown, payload: unknown) => updateCompany(reqId(id, 'Company ID'), payload))
  handle(ipcMain, 'companies:toggleStatus', (_event, id: unknown) => toggleCompanyStatus(reqId(id, 'Company ID')))
  handle(ipcMain, 'companies:templates', (_event, companyId: unknown) => listTemplates(reqId(companyId, 'Company ID')))
}
