import type { IpcMain } from 'electron'
import { handle } from './register'
import { reqId } from './validate'
import {
  createAdvocate,
  getAdvocate,
  listAdvocates,
  toggleAdvocateStatus,
  updateAdvocate,
} from '../database/repositories/advocateRepository'

export function registerAdvocateHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'advocates:list', () => listAdvocates())
  handle(ipcMain, 'advocates:get', (_event, id: unknown) => {
    const advocate = getAdvocate(reqId(id, 'Advocate ID'))
    if (!advocate) throw new Error('Advocate not found.')
    return advocate
  })
  handle(ipcMain, 'advocates:create', (_event, payload: unknown) => createAdvocate(payload))
  handle(ipcMain, 'advocates:update', (_event, id: unknown, payload: unknown) => updateAdvocate(reqId(id, 'Advocate ID'), payload))
  handle(ipcMain, 'advocates:toggleStatus', (_event, id: unknown) => toggleAdvocateStatus(reqId(id, 'Advocate ID')))
}
