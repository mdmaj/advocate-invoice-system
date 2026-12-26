import * as expenseRepository from '../db/repositories/expenseRepository.js'
import type {
  Expense,
  ExpenseFilters,
  ExpenseListResult,
} from '@advocatedesk/shared'

export function listExpenses(filters: ExpenseFilters = {}): ExpenseListResult {
  return expenseRepository.listExpenses(filters)
}

export function getExpense(id: number): Expense {
  const expense = expenseRepository.getExpense(id)
  if (!expense) throw new Error('Expense not found.')
  return expense
}

export function createExpense(payload: unknown): Expense {
  return expenseRepository.createExpense(payload)
}

export function updateExpense(id: number, payload: unknown): Expense {
  return expenseRepository.updateExpense(id, payload)
}

export function cancelExpense(id: number): Expense {
  return expenseRepository.cancelExpense(id)
}

export function restoreExpense(id: number): Expense {
  return expenseRepository.restoreExpense(id)
}
