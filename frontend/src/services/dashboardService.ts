import type { DashboardData } from '@advocatedesk/shared'
import { getApi } from './api'

export const dashboardService = {
  get: (): Promise<DashboardData> => getApi().dashboard.get(),
}
