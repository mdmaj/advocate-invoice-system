import { execute, queryAll, queryOne, transaction } from '../connection.js'
import { asRecord, optId, optString, reqIsoDate, reqNumber, reqString } from '../../validation/validate.js'
import type { Expense, ExpenseFilters, ExpenseListResult, ExpensePayload, ExpenseSummary } from '@advocatedesk/shared'

interface ExpenseRow {
  id: number
  title: string
  category: string
  expense_date: string
  amount: number
  payment_method: string
  description: string
  advocate_id: number | null
  advocate_name: string | null
  status: 'active' | 'cancelled'
  created_at: string
  updated_at: string
}

const SELECT = `
  SELECT e.id, e.title, e.category, e.expense_date, e.amount, e.payment_method, e.description, e.advocate_id,
    a.name AS advocate_name, e.status, e.created_at, e.updated_at
  FROM expenses e
  LEFT JOIN advocates a ON a.id = e.advocate_id
`

function mapExpense(row: ExpenseRow): Expense {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    expenseDate: row.expense_date,
    amount: Number(row.amount),
    paymentMethod: row.payment_method,
    description: row.description,
    advocateId: row.advocate_id,
    advocateName: row.advocate_name ?? '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

export function listExpenses(filters: ExpenseFilters = {}): ExpenseListResult {
  const clauses: string[] = []
  const params: (string | number)[] = []
  const search = (filters.search ?? '').trim()
  if (search) {
    const like = `%${escapeLike(search)}%`
    clauses.push(`(e.title LIKE ? ESCAPE '\\' OR e.description LIKE ? ESCAPE '\\' OR e.category LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\')`)
    params.push(like, like, like, like)
  }
  if (filters.category && filters.category !== 'all') {
    clauses.push('e.category = ?')
    params.push(filters.category)
  }
  if (filters.advocateId) {
    clauses.push('e.advocate_id = ?')
    params.push(filters.advocateId)
  }
  if (filters.startDate) {
    clauses.push('e.expense_date >= ?')
    params.push(filters.startDate)
  }
  if (filters.endDate) {
    clauses.push('e.expense_date <= ?')
    params.push(filters.endDate)
  }
  if (filters.status && filters.status !== 'all') {
    clauses.push('e.status = ?')
    params.push(filters.status)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const expenses = queryAll<ExpenseRow>(`${SELECT} ${where} ORDER BY e.expense_date DESC, e.id DESC`, params).map(mapExpense)
  return { expenses, summary: getExpenseSummary() }
}

export function getExpenseSummary(): ExpenseSummary {
  const now = new Date()
  const localMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const summaryRow = queryOne<{ total: number; count: number }>(
    "SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count FROM expenses WHERE status = 'active'",
  )
  const monthRow = queryOne<{ total: number }>(
    "SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE status = 'active' AND substr(expense_date, 1, 7) = ?",
    [localMonth],
  )
  const categories = queryAll<{ category: string; amount: number; count: number }>(
    "SELECT category, COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count FROM expenses WHERE status = 'active' GROUP BY category ORDER BY amount DESC",
  )
  return {
    total: Number(summaryRow?.total ?? 0),
    thisMonth: Number(monthRow?.total ?? 0),
    count: Number(summaryRow?.count ?? 0),
    byCategory: categories.map((row) => ({ category: row.category, amount: Number(row.amount), count: Number(row.count) })),
  }
}

export function getExpense(id: number): Expense | null {
  const row = queryOne<ExpenseRow>(`${SELECT} WHERE e.id = ?`, [id])
  return row ? mapExpense(row) : null
}

function validateExpense(payload: unknown): ExpensePayload {
  const data = asRecord(payload, 'Expense details')
  const advocateId = optId(data.advocateId, 'Advocate')
  if (advocateId) {
    const exists = queryOne<{ id: number }>('SELECT id FROM advocates WHERE id = ?', [advocateId])
    if (!exists) throw new Error('Selected advocate was not found.')
  }
  return {
    title: reqString(data.title, 'Expense title', 200),
    category: reqString(data.category, 'Category', 100),
    expenseDate: reqIsoDate(data.expenseDate, 'Expense date'),
    amount: reqNumber(data.amount, 'Amount', { min: 0.01, max: 1000000000000 }),
    paymentMethod: optString(data.paymentMethod, 'Payment method', 80),
    description: optString(data.description, 'Description', 2000),
    advocateId,
  }
}

export function createExpense(payload: unknown): Expense {
  const data = validateExpense(payload)
  const now = new Date().toISOString()
  const id = transaction(() => {
    const result = execute(
      `INSERT INTO expenses (title, category, expense_date, amount, payment_method, description, advocate_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      [data.title, data.category, data.expenseDate, data.amount, data.paymentMethod, data.description, data.advocateId, now, now],
    )
    return result.lastInsertId
  })
  const created = getExpense(id)
  if (!created) throw new Error('Unable to load the newly created expense.')
  return created
}

export function updateExpense(id: number, payload: unknown): Expense {
  const existing = getExpense(id)
  if (!existing) throw new Error('Expense not found.')
  if (existing.status === 'cancelled') throw new Error('Cancelled expenses cannot be edited. Restore the expense first.')
  const data = validateExpense(payload)
  transaction(() => {
    execute(
      `UPDATE expenses SET title = ?, category = ?, expense_date = ?, amount = ?, payment_method = ?, description = ?,
        advocate_id = ?, updated_at = ? WHERE id = ?`,
      [data.title, data.category, data.expenseDate, data.amount, data.paymentMethod, data.description, data.advocateId, new Date().toISOString(), id],
    )
  })
  const updated = getExpense(id)
  if (!updated) throw new Error('Unable to load the updated expense.')
  return updated
}

export function cancelExpense(id: number): Expense {
  const existing = getExpense(id)
  if (!existing) throw new Error('Expense not found.')
  if (existing.status === 'cancelled') return existing
  transaction(() => {
    execute("UPDATE expenses SET status = 'cancelled', updated_at = ? WHERE id = ?", [new Date().toISOString(), id])
  })
  return getExpense(id) as Expense
}

export function restoreExpense(id: number): Expense {
  const existing = getExpense(id)
  if (!existing) throw new Error('Expense not found.')
  if (existing.status === 'active') return existing
  transaction(() => {
    execute("UPDATE expenses SET status = 'active', updated_at = ? WHERE id = ?", [new Date().toISOString(), id])
  })
  return getExpense(id) as Expense
}
