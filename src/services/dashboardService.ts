import type { DashboardData } from '../types'
import { getApi } from './api'

export const dashboardService = {
  get: (): Promise<DashboardData> => getApi().dashboard.get(),
}
