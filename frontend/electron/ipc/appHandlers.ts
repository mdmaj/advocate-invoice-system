import path from 'node:path'
import { app, type IpcMain } from 'electron'
import { handle } from './register'
import { getDataDirectory, getDatabasePath } from '@advocatedesk/backend/db/connection'
import type { AppInfo } from '@advocatedesk/shared'

export function registerAppHandlers(ipcMain: IpcMain): void {
  handle(
    ipcMain,
    'app:getInfo',
    (): AppInfo => ({
      version: app.getVersion(),
      dataDirectory: getDataDirectory(),
      databasePath: getDatabasePath(),
      pdfDirectory: path.join(app.getPath('documents'), 'AdvocateDesk', 'Invoices'),
      electronVersion: process.versions.electron,
      isDesktop: true,
    }),
    { publicChannel: true },
  )
}
