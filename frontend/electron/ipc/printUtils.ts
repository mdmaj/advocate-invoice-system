import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'

const currentDir = path.dirname(fileURLToPath(import.meta.url))

function rendererDist(): string {
  return path.join(process.env.APP_ROOT ?? path.join(currentDir, '..'), 'dist')
}

function preloadPath(): string {
  return path.join(currentDir, 'preload.cjs')
}

function createHiddenWindow(): BrowserWindow {
  return new BrowserWindow({
    show: false,
    width: 1000,
    height: 1400,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })
}

const debugPrint = (...args: unknown[]) => {
  if (process.env.ADVOCATEDESK_DEBUG_PRINT) console.log('[print]', ...args)
}

function waitForPrintReady(win: BrowserWindow, timeoutMs = 30000): Promise<void> {
  return new Promise((resolve, reject) => {
    debugPrint('waiting for print:ready')
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('Timed out while preparing the print document.'))
    }, timeoutMs)
    const onReady = (event: Electron.IpcMainEvent) => {
      if (event.sender !== win.webContents) return
      debugPrint('received print:ready')
      cleanup()
      resolve()
    }
    const onClosed = () => {
      cleanup()
      reject(new Error('The print window was closed before the document was ready.'))
    }
    const cleanup = () => {
      clearTimeout(timer)
      ipcMain.removeListener('print:ready', onReady)
      win.removeListener('closed', onClosed)
    }
    ipcMain.on('print:ready', onReady)
    win.on('closed', onClosed)
  })
}

async function openPrintWindow(query: string): Promise<BrowserWindow> {
  const win = createHiddenWindow()
  if (process.env.ADVOCATEDESK_DEBUG_PRINT) {
    win.webContents.on('console-message', (_e, level, message) => debugPrint('console', level, message))
    win.webContents.on('did-fail-load', (_e, code, desc) => debugPrint('did-fail-load', code, desc))
    win.webContents.on('render-process-gone', (_e, details) => debugPrint('render-process-gone', details))
  }
  const ready = waitForPrintReady(win)
  try {
    const devUrl = process.env.VITE_DEV_SERVER_URL
    if (devUrl) {
      const url = new URL(devUrl)
      url.search = query
      debugPrint('loadURL', url.toString())
      await win.loadURL(url.toString())
    } else {
      const params: Record<string, string> = {}
      new URLSearchParams(query).forEach((value, key) => {
        params[key] = value
      })
      debugPrint('loadFile', query)
      await win.loadFile(path.join(rendererDist(), 'index.html'), { query: params })
    }
    debugPrint('load finished, waiting for ready')
    await ready
    debugPrint('ready received')
    await new Promise((resolve) => setTimeout(resolve, 180))
    return win
  } catch (error) {
    if (!win.isDestroyed()) win.destroy()
    throw error
  }
}

function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim()
}

function todayStamp(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
}

export async function generatePdfFromRoute(query: string, options: { landscape?: boolean } = {}): Promise<Buffer> {
  const win = await openPrintWindow(query)
  try {
    debugPrint('printToPDF start')
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      landscape: Boolean(options.landscape),
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      preferCSSPageSize: true,
    })
    debugPrint('printToPDF done', pdf.length)
    return pdf
  } finally {
    if (!win.isDestroyed()) win.destroy()
    debugPrint('print window destroyed')
  }
}

export async function printRoute(query: string): Promise<{ success: boolean; failureReason?: string }> {
  const win = await openPrintWindow(query)
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: { success: boolean; failureReason?: string }) => {
      if (settled) return
      settled = true
      if (!win.isDestroyed()) win.destroy()
      resolve(result)
    }
    win.webContents.print({ silent: false, printBackground: true }, (success, failureReason) => {
      finish({ success, failureReason })
    })
    win.on('closed', () => finish({ success: false, failureReason: 'Print window was closed.' }))
  })
}

export function parentWindowOf(event: IpcMainInvokeEvent): BrowserWindow | undefined {
  const fromEvent = BrowserWindow.fromWebContents(event.sender)
  if (fromEvent && !fromEvent.isDestroyed()) return fromEvent
  const windows = BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed() && win.isVisible())
  return windows[0]
}

export async function showSaveDialog(
  event: IpcMainInvokeEvent,
  options: Electron.SaveDialogOptions,
): Promise<Electron.SaveDialogReturnValue> {
  const parent = parentWindowOf(event)
  return parent ? dialog.showSaveDialog(parent, options) : dialog.showSaveDialog(options)
}

export async function showOpenDialog(
  event: IpcMainInvokeEvent,
  options: Electron.OpenDialogOptions,
): Promise<Electron.OpenDialogReturnValue> {
  const parent = parentWindowOf(event)
  return parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options)
}

export function invoicePdfQuery(invoiceId: number): string {
  return `printInvoice=${encodeURIComponent(String(invoiceId))}`
}

export function reportPdfQuery(type: string, filters: unknown): string {
  const params = new URLSearchParams()
  params.set('printReport', '1')
  params.set('type', type)
  params.set('filters', JSON.stringify(filters ?? {}))
  return params.toString()
}

export function defaultInvoicePdfPath(invoiceNumber: string, documentsDir: string): string {
  return path.join(documentsDir, 'AdvocateDesk', 'Invoices', `${safeFileName(invoiceNumber)}.pdf`)
}

export function defaultReportPdfPath(reportTitle: string, documentsDir: string): string {
  return path.join(documentsDir, 'AdvocateDesk', 'Reports', `${safeFileName(reportTitle)}-${todayStamp()}.pdf`)
}

export function ensureDirectoryForFile(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
}
