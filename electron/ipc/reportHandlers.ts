import fs from 'node:fs'
import { app, type IpcMain } from 'electron'
import { handle } from './register'
import { asRecord, reqString } from './validate'
import {
  defaultReportPdfPath,
  ensureDirectoryForFile,
  generatePdfFromRoute,
  printRoute,
  reportPdfQuery,
  showSaveDialog,
} from './printUtils'
import { getReport, isReportType } from '../database/repositories/reportRepository'

function requireReport(type: unknown, filters: unknown) {
  if (!isReportType(type)) throw new Error('Unknown report type.')
  return getReport(type, filters)
}

export function registerReportHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'reports:get', (_event, type: unknown, filters: unknown) => requireReport(type, filters))

  handle(ipcMain, 'reports:exportPdf', async (event, type: unknown, filters: unknown) => {
    const report = requireReport(type, filters)
    const dialogResult = await showSaveDialog(event, {
      title: 'Export Report as PDF',
      defaultPath: defaultReportPdfPath(report.title, app.getPath('documents')),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    })
    if (dialogResult.canceled || !dialogResult.filePath) return { canceled: true }
    const filePath = dialogResult.filePath.toLowerCase().endsWith('.pdf')
      ? dialogResult.filePath
      : `${dialogResult.filePath}.pdf`
    const pdf = await generatePdfFromRoute(reportPdfQuery(report.type, report.filters))
    ensureDirectoryForFile(filePath)
    fs.writeFileSync(filePath, pdf)
    return { canceled: false, path: filePath }
  })

  handle(ipcMain, 'reports:print', async (_event, type: unknown, filters: unknown) => {
    const report = requireReport(type, filters)
    return printRoute(reportPdfQuery(report.type, report.filters))
  })

  handle(ipcMain, 'reports:saveCsv', async (event, payload: unknown) => {
    const data = asRecord(payload, 'CSV export')
    const fileName = reqString(data.fileName, 'File name', 180).replace(/[\\/:*?"<>|]+/g, '-')
    const content = typeof data.content === 'string' ? data.content : ''
    const defaultPath = `${app.getPath('documents')}/AdvocateDesk/Reports/${fileName.toLowerCase().endsWith('.csv') ? fileName : `${fileName}.csv`}`
    const dialogResult = await showSaveDialog(event, {
      title: 'Export Report as CSV',
      defaultPath,
      filters: [{ name: 'CSV File', extensions: ['csv'] }],
    })
    if (dialogResult.canceled || !dialogResult.filePath) return { canceled: true }
    const filePath = dialogResult.filePath.toLowerCase().endsWith('.csv') ? dialogResult.filePath : `${dialogResult.filePath}.csv`
    ensureDirectoryForFile(filePath)
    fs.writeFileSync(filePath, `\uFEFF${content}`, 'utf8')
    return { canceled: false, path: filePath }
  })
}
