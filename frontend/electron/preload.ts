import { contextBridge, ipcRenderer } from 'electron'
import type { AdvocateDeskApi } from '@advocatedesk/shared'

const invoke = ipcRenderer.invoke.bind(ipcRenderer)

const api: AdvocateDeskApi = {
  app: {
    getInfo: () => invoke('app:getInfo'),
    showItemInFolder: (target) => invoke('app:showItemInFolder', target),
  },
  auth: {
    status: () => invoke('auth:status'),
    unlock: (pin) => invoke('auth:unlock', pin),
    lock: () => invoke('auth:lock'),
    setPin: (pin, currentPin) => invoke('auth:setPin', pin, currentPin),
    disableLock: (currentPin) => invoke('auth:disableLock', currentPin),
  },
  dashboard: {
    get: () => invoke('dashboard:get'),
  },
  advocates: {
    list: () => invoke('advocates:list'),
    get: (id) => invoke('advocates:get', id),
    create: (payload) => invoke('advocates:create', payload),
    update: (id, payload) => invoke('advocates:update', id, payload),
    toggleStatus: (id) => invoke('advocates:toggleStatus', id),
  },
  companies: {
    list: () => invoke('companies:list'),
    listByAdvocate: (advocateId) => invoke('companies:listByAdvocate', advocateId),
    get: (id) => invoke('companies:get', id),
    create: (payload) => invoke('companies:create', payload),
    update: (id, payload) => invoke('companies:update', id, payload),
    toggleStatus: (id) => invoke('companies:toggleStatus', id),
    templates: (companyId) => invoke('companies:templates', companyId),
  },
  invoices: {
    list: (filters) => invoke('invoices:list', filters),
    get: (id) => invoke('invoices:get', id),
    create: (payload) => invoke('invoices:create', payload),
    update: (id, payload) => invoke('invoices:update', id, payload),
    duplicate: (id) => invoke('invoices:duplicate', id),
    finalize: (id) => invoke('invoices:finalize', id),
    cancel: (id, reason) => invoke('invoices:cancel', id, reason),
    recordPayment: (id, payload) => invoke('invoices:recordPayment', id, payload),
    markPaid: (id) => invoke('invoices:markPaid', id),
    markUnpaid: (id) => invoke('invoices:markUnpaid', id),
    nextNumber: (payload) => invoke('invoices:nextNumber', payload),
    exportPdf: (id) => invoke('invoices:exportPdf', id),
    saveInstantPdf: (id) => invoke('invoices:saveInstantPdf', id),
    print: (id) => invoke('invoices:print', id),
  },
  expenses: {
    list: (filters) => invoke('expenses:list', filters),
    create: (payload) => invoke('expenses:create', payload),
    update: (id, payload) => invoke('expenses:update', id, payload),
    cancel: (id) => invoke('expenses:cancel', id),
    restore: (id) => invoke('expenses:restore', id),
  },
  reports: {
    get: (type, filters) => invoke('reports:get', type, filters),
    exportPdf: (type, filters) => invoke('reports:exportPdf', type, filters),
    print: (type, filters) => invoke('reports:print', type, filters),
    saveCsv: (payload) => invoke('reports:saveCsv', payload),
  },
  settings: {
    get: () => invoke('settings:get'),
    update: (payload) => invoke('settings:update', payload),
    backup: () => invoke('settings:backup'),
    restore: () => invoke('settings:restore'),
    exportData: () => invoke('settings:exportData'),
    openDataFolder: () => invoke('settings:openDataFolder'),
  },
  print: {
    ready: () => ipcRenderer.send('print:ready'),
  },
}

contextBridge.exposeInMainWorld('advocateDesk', api)
