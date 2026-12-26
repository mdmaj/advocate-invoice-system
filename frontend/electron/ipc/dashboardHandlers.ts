import type { IpcMain } from 'electron'
import { handle } from './register'
import { getDashboardData } from '@advocatedesk/backend/services/dashboard.service'

export function registerDashboardHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'dashboard:get', () => getDashboardData())
}
