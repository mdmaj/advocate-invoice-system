import type { ReportFilters, ReportResult, ReportType } from '@advocatedesk/shared'
import type { FileDialogResult, PrintResult } from '@advocatedesk/shared'
import { getApi } from './api'

export const reportService = {
  get: (type: ReportType, filters?: ReportFilters): Promise<ReportResult> => getApi().reports.get(type, filters),
  exportPdf: (type: ReportType, filters?: ReportFilters): Promise<FileDialogResult> =>
    getApi().reports.exportPdf(type, filters),
  print: (type: ReportType, filters?: ReportFilters): Promise<PrintResult> => getApi().reports.print(type, filters),
  saveCsv: (payload: { fileName: string; content: string }): Promise<FileDialogResult> =>
    getApi().reports.saveCsv(payload),
}
