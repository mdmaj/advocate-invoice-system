import type { IpcMain } from 'electron'
import { handle } from './register'
import { reqId } from '@advocatedesk/backend/validation/validate'
import {
  cancelExpense,
  createExpense,
  listExpenses,
  restoreExpense,
  updateExpense,
} from '@advocatedesk/backend/services/expense.service'
import type { ExpenseFilters } from '@advocatedesk/shared'

export function registerExpenseHandlers(ipcMain: IpcMain): void {
  handle(ipcMain, 'expenses:list', (_event, filters?: ExpenseFilters) => listExpenses(filters ?? {}))
  handle(ipcMain, 'expenses:create', (_event, payload: unknown) => createExpense(payload))
  handle(ipcMain, 'expenses:update', (_event, id: unknown, payload: unknown) => updateExpense(reqId(id, 'Expense ID'), payload))
  handle(ipcMain, 'expenses:cancel', (_event, id: unknown) => cancelExpense(reqId(id, 'Expense ID')))
  handle(ipcMain, 'expenses:restore', (_event, id: unknown) => restoreExpense(reqId(id, 'Expense ID')))
}
