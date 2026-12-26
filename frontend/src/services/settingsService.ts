import type { AppSettings } from '@advocatedesk/shared'
import type { RestoreResult } from '@advocatedesk/shared'
import { getApi } from './api'

export const settingsService = {
  get: (): Promise<AppSettings> => getApi().settings.get(),
  update: (
    payload: Partial<Pick<AppSettings, 'general' | 'numbering' | 'invoice' | 'bank'>>,
  ): Promise<AppSettings> => getApi().settings.update(payload),
  backup: () => getApi().settings.backup(),
  restore: (): Promise<RestoreResult> => getApi().settings.restore(),
  exportData: () => getApi().settings.exportData(),
  openDataFolder: () => getApi().settings.openDataFolder(),
}
