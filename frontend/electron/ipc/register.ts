import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { isAppLocked } from '@advocatedesk/backend/services/auth.service'

export function handle<T extends unknown[], R>(
  ipcMain: IpcMain,
  channel: string,
  fn: (event: IpcMainInvokeEvent, ...args: T) => R | Promise<R>,
  options?: { publicChannel?: boolean },
): void {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (event, ...args: unknown[]) => {
    if (!options?.publicChannel && isAppLocked()) {
      throw new Error('The application is locked. Unlock with the administrator PIN first.')
    }
    return fn(event, ...(args as T))
  })
}
