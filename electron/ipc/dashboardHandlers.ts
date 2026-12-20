import type { IpcMain } from 'electron'
import { handle } from './register'
import { getDashboardData } from '../database/repositories/dashboardRepository'

export function registerDashboardHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'dashboard:get', () => getDashboardData())
}
