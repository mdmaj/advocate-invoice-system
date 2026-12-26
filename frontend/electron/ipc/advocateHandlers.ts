import type { IpcMain } from 'electron'
import { handle } from './register'
import { reqId } from '@advocatedesk/backend/validation/validate'
import {
  createAdvocate,
  getAdvocate,
  listAdvocates,
  toggleAdvocateStatus,
  updateAdvocate,
} from '@advocatedesk/backend/services/advocate.service'

export function registerAdvocateHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'advocates:list', () => listAdvocates())
  handle(ipcMain, 'advocates:get', (_event, id: unknown) => getAdvocate(reqId(id, 'Advocate ID')))
  handle(ipcMain, 'advocates:create', (_event, payload: unknown) => createAdvocate(payload))
  handle(ipcMain, 'advocates:update', (_event, id: unknown, payload: unknown) => updateAdvocate(reqId(id, 'Advocate ID'), payload))
  handle(ipcMain, 'advocates:toggleStatus', (_event, id: unknown) => toggleAdvocateStatus(reqId(id, 'Advocate ID')))
}
