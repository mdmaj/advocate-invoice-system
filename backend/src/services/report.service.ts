import * as reportRepository from '../db/repositories/reportRepository.js'
import type { ReportResult } from '@advocatedesk/shared'

export { isReportType, REPORT_TITLES } from '../db/repositories/reportRepository.js'

export function getReport(type: unknown, filters: unknown): ReportResult {
  if (!reportRepository.isReportType(type)) throw new Error('Unknown report type.')
  return reportRepository.getReport(type, filters)
}
