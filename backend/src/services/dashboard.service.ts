import * as dashboardRepository from '../db/repositories/dashboardRepository.js'
import type { DashboardData } from '@advocatedesk/shared'

export function getDashboardData(): DashboardData {
  return dashboardRepository.getDashboardData()
}
