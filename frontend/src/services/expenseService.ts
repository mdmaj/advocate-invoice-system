import type {
  Expense,
  ExpenseFilters,
  ExpenseListResult,
  ExpensePayload,
} from '@advocatedesk/shared'
import { getApi } from './api'

export const expenseService = {
  list: (filters?: ExpenseFilters): Promise<ExpenseListResult> => getApi().expenses.list(filters),
  create: (payload: ExpensePayload): Promise<Expense> => getApi().expenses.create(payload),
  update: (id: number, payload: ExpensePayload): Promise<Expense> => getApi().expenses.update(id, payload),
  cancel: (id: number): Promise<Expense> => getApi().expenses.cancel(id),
  restore: (id: number): Promise<Expense> => getApi().expenses.restore(id),
}
