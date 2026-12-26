import type { IpcMain } from 'electron'
import { handle } from './register'
import { reqId } from '@advocatedesk/backend/validation/validate'
import {
  createCompany,
  getCompany,
  listCompanies,
  listCompaniesByAdvocate,
  listTemplates,
  toggleCompanyStatus,
  updateCompany,
} from '@advocatedesk/backend/services/company.service'

export function registerCompanyHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'companies:list', () => listCompanies())
  handle(ipcMain, 'companies:listByAdvocate', (_event, advocateId: unknown) =>
    listCompaniesByAdvocate(reqId(advocateId, 'Advocate ID')),
  )
  handle(ipcMain, 'companies:get', (_event, id: unknown) => getCompany(reqId(id, 'Company ID')))
  handle(ipcMain, 'companies:create', (_event, payload: unknown) => createCompany(payload))
  handle(ipcMain, 'companies:update', (_event, id: unknown, payload: unknown) => updateCompany(reqId(id, 'Company ID'), payload))
  handle(ipcMain, 'companies:toggleStatus', (_event, id: unknown) => toggleCompanyStatus(reqId(id, 'Company ID')))
  handle(ipcMain, 'companies:templates', (_event, companyId: unknown) => listTemplates(reqId(companyId, 'Company ID')))
}
