import type { IpcMain } from 'electron'
import { handle } from './register'
import {
  disableLock,
  getAuthStatus,
  lockApp,
  setPin,
  unlockApp,
} from '@advocatedesk/backend/services/auth.service'

export function registerAuthHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'auth:status', () => getAuthStatus(), { publicChannel: true })
  handle(ipcMain, 'auth:unlock', (_event, pin: unknown) => unlockApp(pin), { publicChannel: true })
  handle(ipcMain, 'auth:lock', () => lockApp())
  handle(ipcMain, 'auth:setPin', (_event, pin: unknown, currentPin?: unknown) => setPin(pin, currentPin))
  handle(ipcMain, 'auth:disableLock', (_event, currentPin: unknown) => disableLock(currentPin))
}
