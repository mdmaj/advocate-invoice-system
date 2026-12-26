import fs from 'node:fs'
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { closeDatabase, initDatabase } from '@advocatedesk/backend/db/connection'
import { initializeLockState } from '@advocatedesk/backend/services/auth.service'
import { registerAdvocateHandlers } from './ipc/advocateHandlers'
import { registerAppHandlers } from './ipc/appHandlers'
import { registerAuthHandlers } from './ipc/authHandlers'
import { registerCompanyHandlers } from './ipc/companyHandlers'
import { registerDashboardHandlers } from './ipc/dashboardHandlers'
import { registerExpenseHandlers } from './ipc/expenseHandlers'
import { registerInvoiceHandlers } from './ipc/invoiceHandlers'
import { registerReportHandlers } from './ipc/reportHandlers'
import { registerSettingsHandlers } from './ipc/settingsHandlers'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// The built directory structure
//
// ├─┬─┬ dist
// │ │ └── index.html
// │ │
// │ ├─┬ dist-electron
// │ │ ├── main.js
// │ │ └── preload.mjs
// │
process.env.APP_ROOT = path.join(__dirname, '..')

// 🚧 Use ['ENV_NAME'] avoid vite:define plugin - Vite@2.x
export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST

app.setName('AdvocateDesk')
if (process.platform === 'win32') app.setAppUserModelId('com.advocatedesk.app')

let mainWindow: BrowserWindow | null = null
let handlersRegistered = false

function registerIpcHandlers(): void {
  if (handlersRegistered) return
  handlersRegistered = true
  registerAuthHandlers(ipcMain)
  registerAppHandlers(ipcMain)
  registerDashboardHandlers(ipcMain)
  registerAdvocateHandlers(ipcMain)
  registerCompanyHandlers(ipcMain)
  registerInvoiceHandlers(ipcMain)
  registerExpenseHandlers(ipcMain)
  registerReportHandlers(ipcMain)
  registerSettingsHandlers(ipcMain)
}

function hardenWebContents(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (!devUrl && url.startsWith('file://')) return
    event.preventDefault()
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'AdvocateDesk',
    backgroundColor: '#f8fafc',
    icon: path.join(process.env.VITE_PUBLIC ?? '', 'advocatedesk.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  hardenWebContents(mainWindow)

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(VITE_DEV_SERVER_URL)
  } else {
    void mainWindow.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  // Quit when all windows are closed, except on macOS.
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && handlersRegistered) {
      createWindow()
    }
  })

  app.on('before-quit', () => {
    closeDatabase()
  })

  app
    .whenReady()
    .then(async () => {
      // Optional override used by automated tests to keep generated PDFs out of a synced Documents folder.
      if (process.env.ADVOCATEDESK_DOCUMENTS_DIR) {
        fs.mkdirSync(process.env.ADVOCATEDESK_DOCUMENTS_DIR, { recursive: true })
        app.setPath('documents', process.env.ADVOCATEDESK_DOCUMENTS_DIR)
      }
      const dataDirectory =
        process.env.ADVOCATEDESK_DATA_DIR ||
        path.join(app.getPath('userData'), 'data')
      await initDatabase(dataDirectory)
      initializeLockState()
      registerIpcHandlers()
      createWindow()
    })
    .catch((error: unknown) => {
      console.error('Failed to start AdvocateDesk:', error)
      app.quit()
    })
}
