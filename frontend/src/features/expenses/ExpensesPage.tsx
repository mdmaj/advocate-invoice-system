import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  CalendarDays,
  FilterX,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Wallet,
  XCircle,
} from 'lucide-react'
import type { Advocate, Expense, ExpenseListResult, ExpensePayload, ExpenseStatus } from '@advocatedesk/shared'
import { expenseService } from '../../services/expenseService'
import { advocateService } from '../../services/advocateService'
import { errorMessage } from '../../services/api'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog, Modal } from '../../components/ui/Modal'
import { EmptyState, ErrorState, FormField, InlineNotice, LoadingState } from '../../components/ui/Feedback'
import { useToast } from '../../components/ui/Toast'
import { formatCurrency, formatDateShort, todayIso } from '../../utils/format'

const CATEGORY_SUGGESTIONS = [
  'Court Fees',
  'Filing Fees',
  'Travel',
  'Printing & Stationery',
  'Courier & Postage',
  'Stamp Duty',
  'Professional Services',
  'Miscellaneous',
]

const PAYMENT_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Card', 'Other']

const emptyForm: ExpensePayload = {
  title: '',
  category: '',
  expenseDate: todayIso(),
  amount: 0,
  paymentMethod: 'UPI',
  description: '',
  advocateId: null,
}

interface FilterState {
  search: string
  category: string
  advocateId: string
  startDate: string
  endDate: string
  status: ExpenseStatus | 'all'
}

const emptyFilters: FilterState = {
  search: '',
  category: '',
  advocateId: 'all',
  startDate: '',
  endDate: '',
  status: 'active',
}

export default function ExpensesPage() {
  const navigation = useNavigation()
  const toast = useToast()
  const [filters, setFilters] = useState<FilterState>({ ...emptyFilters })
  const [result, setResult] = useState<ExpenseListResult | null>(null)
  const [advocates, setAdvocates] = useState<Advocate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Expense | null>(null)
  const [cancelTarget, setCancelTarget] = useState<Expense | null>(null)
  const [busy, setBusy] = useState(false)

  const query = useMemo(
    () => ({
      search: filters.search.trim() || undefined,
      category: filters.category || undefined,
      advocateId: filters.advocateId === 'all' ? null : Number(filters.advocateId),
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      status: filters.status,
    }),
    [filters],
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [expenseResult, advocateList] = await Promise.all([expenseService.list(query), advocateService.list()])
      setResult(expenseResult)
      setAdvocates(advocateList)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [query])

  useEffect(() => {
    void load()
  }, [load, navigation.dataVersion])

  const activeFilterCount =
    (filters.search.trim() ? 1 : 0) +
    (filters.category ? 1 : 0) +
    (filters.advocateId !== 'all' ? 1 : 0) +
    (filters.startDate ? 1 : 0) +
    (filters.endDate ? 1 : 0) +
    (filters.status !== 'active' ? 1 : 0)

  const dateError = Boolean(filters.startDate && filters.endDate && filters.startDate > filters.endDate)

  async function handleCancel() {
    if (!cancelTarget) return
    setBusy(true)
    try {
      await expenseService.cancel(cancelTarget.id)
      toast.success(`“${cancelTarget.title}” cancelled. It is excluded from expense totals.`)
      setCancelTarget(null)
      navigation.bumpDataVersion()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function handleRestore(expense: Expense) {
    try {
      await expenseService.restore(expense.id)
      toast.success(`“${expense.title}” restored.`)
      navigation.bumpDataVersion()
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const summary = result?.summary
  const maxCategory = Math.max(1, ...(summary?.byCategory.map((item) => item.amount) ?? [0]))

  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm text-slate-500">Workspace / Expenses</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Expense Tracking</h1>
          <p className="mt-1 text-sm text-slate-500">Record professional expenses such as court fees, travel and filing costs.</p>
        </div>
        <Button
          onClick={() => {
            setEditing(null)
            setFormOpen(true)
          }}
          icon={<Plus size={18} />}
        >
          Add Expense
        </Button>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <SummaryTile label="Total Expenses" value={formatCurrency(summary?.total ?? 0, { decimals: (summary?.total ?? 0) % 1 !== 0 })} detail="All active expenses" icon={<Wallet size={20} />} tone="blue" />
        <SummaryTile label="This Month" value={formatCurrency(summary?.thisMonth ?? 0, { decimals: (summary?.thisMonth ?? 0) % 1 !== 0 })} detail="Active expenses in the current month" icon={<CalendarDays size={20} />} tone="emerald" />
        <SummaryTile label="Expense Entries" value={String(summary?.count ?? 0)} detail="Active entries recorded" icon={<Receipt size={20} />} tone="violet" />
      </section>

      {summary && summary.byCategory.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-bold text-slate-900">Expenses by Category</h2>
          <p className="mt-1 text-xs text-slate-500">Share of active expenses across categories.</p>
          <div className="mt-4 grid gap-x-8 gap-y-3 md:grid-cols-2">
            {summary.byCategory.map((item) => (
              <div key={item.category}>
                <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, category: prev.category === item.category ? '' : item.category }))}
                    className="font-semibold text-slate-700 hover:text-blue-700"
                    title="Filter expenses by this category"
                  >
                    {item.category}
                  </button>
                  <span className="text-slate-500">
                    {formatCurrency(item.amount)} · {item.count} {item.count === 1 ? 'entry' : 'entries'}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-[#172746]" style={{ width: `${Math.max(3, (item.amount / maxCategory) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-slate-900">Expense Register</h2>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => setFilters({ ...emptyFilters })}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900"
              >
                <FilterX size={14} /> Clear {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'}
              </button>
            )}
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <div className="relative md:col-span-2">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={filters.search}
                onChange={(event) => setFilters((prev) => ({ ...prev, search: event.target.value }))}
                placeholder="Search title, category, description or advocate…"
                className="form-input pl-9"
                aria-label="Search expenses"
              />
            </div>
            <select
              value={filters.category}
              onChange={(event) => setFilters((prev) => ({ ...prev, category: event.target.value }))}
              className="form-input bg-white"
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {Array.from(new Set([...CATEGORY_SUGGESTIONS, ...(summary?.byCategory.map((c) => c.category) ?? [])])).map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
            <select
              value={filters.advocateId}
              onChange={(event) => setFilters((prev) => ({ ...prev, advocateId: event.target.value }))}
              className="form-input bg-white"
              aria-label="Filter by advocate"
            >
              <option value="all">All advocates</option>
              {advocates.map((advocate) => (
                <option key={advocate.id} value={String(advocate.id)}>
                  {advocate.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <span>From</span>
              <input
                type="date"
                value={filters.startDate}
                onChange={(event) => setFilters((prev) => ({ ...prev, startDate: event.target.value }))}
                className="form-input"
                aria-label="Start date"
              />
            </label>
            <div className="grid grid-cols-2 gap-3 md:col-span-2 xl:col-span-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <span>To</span>
                <input
                  type="date"
                  value={filters.endDate}
                  onChange={(event) => setFilters((prev) => ({ ...prev, endDate: event.target.value }))}
                  className="form-input"
                  aria-label="End date"
                />
              </label>
              <select
                value={filters.status}
                onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value as FilterState['status'] }))}
                className="form-input bg-white"
                aria-label="Filter by status"
              >
                <option value="active">Active only</option>
                <option value="cancelled">Cancelled only</option>
                <option value="all">All statuses</option>
              </select>
            </div>
          </div>
          {dateError && (
            <div className="mt-3">
              <InlineNotice tone="danger">The start date cannot be after the end date.</InlineNotice>
            </div>
          )}
        </div>

        {loading && !result ? (
          <LoadingState label="Loading expenses…" />
        ) : error ? (
          <div className="p-5">
            <ErrorState message={error} onRetry={() => void load()} />
          </div>
        ) : !result || result.expenses.length === 0 ? (
          <EmptyState
            icon={<Receipt size={34} />}
            title={activeFilterCount > 0 ? 'No expenses match these filters' : 'No expenses recorded yet'}
            message={
              activeFilterCount > 0
                ? 'Try adjusting or clearing the filters.'
                : 'Record court fees, travel, printing and other professional expenses here.'
            }
            action={
              activeFilterCount > 0 ? (
                <Button size="sm" variant="secondary" onClick={() => setFilters({ ...emptyFilters })} icon={<FilterX size={14} />}>
                  Clear Filters
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditing(null)
                    setFormOpen(true)
                  }}
                  icon={<Plus size={14} />}
                >
                  Add Expense
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Expense</th>
                  <th className="px-5 py-3.5 font-semibold">Category</th>
                  <th className="px-5 py-3.5 font-semibold">Date</th>
                  <th className="px-5 py-3.5 font-semibold">Advocate</th>
                  <th className="px-5 py-3.5 font-semibold">Payment method</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Amount</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.expenses.map((expense) => (
                  <tr key={expense.id} className={`transition hover:bg-slate-50/70 ${expense.status === 'cancelled' ? 'opacity-70' : ''}`}>
                    <td className="px-5 py-3.5">
                      <p className={`text-sm font-semibold ${expense.status === 'cancelled' ? 'text-slate-500 line-through' : 'text-slate-800'}`}>
                        {expense.title}
                      </p>
                      {expense.description && <p className="mt-0.5 max-w-xs truncate text-xs text-slate-400" title={expense.description}>{expense.description}</p>}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{expense.category}</span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-sm text-slate-500">{formatDateShort(expense.expenseDate)}</td>
                    <td className="px-5 py-3.5 text-sm text-slate-600">{expense.advocateName || <span className="text-slate-400">General</span>}</td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-sm text-slate-600">{expense.paymentMethod || '—'}</td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right text-sm font-semibold text-slate-900">
                      {formatCurrency(expense.amount, { decimals: expense.amount % 1 !== 0 })}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          expense.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {expense.status === 'active' ? 'Active' : 'Cancelled'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right">
                      {expense.status === 'active' ? (
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            title="Edit expense"
                            aria-label={`Edit ${expense.title}`}
                            onClick={() => {
                              setEditing(expense)
                              setFormOpen(true)
                            }}
                            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            title="Cancel expense"
                            aria-label={`Cancel ${expense.title}`}
                            onClick={() => setCancelTarget(expense)}
                            className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <XCircle size={15} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleRestore(expense)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          <RotateCcw size={13} /> Restore
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-slate-100 px-5 py-3.5 text-xs text-slate-500">
          Showing {result?.expenses.length ?? 0} expense{(result?.expenses.length ?? 0) === 1 ? '' : 's'}
          {activeFilterCount > 0 ? ' matching the current filters' : ''}. Totals above include all active expenses.
        </div>
      </section>

      <ExpenseFormModal
        open={formOpen}
        expense={editing}
        advocates={advocates}
        onClose={() => setFormOpen(false)}
        onSaved={(saved) => {
          toast.success(editing ? `“${saved.title}” updated.` : `Expense “${saved.title}” added.`)
          setFormOpen(false)
          setEditing(null)
          navigation.bumpDataVersion()
        }}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel this expense?"
        message={
          cancelTarget
            ? `“${cancelTarget.title}” (${formatCurrency(cancelTarget.amount)}) will be marked cancelled and excluded from expense totals and reports. You can restore it later.`
            : ''
        }
        confirmLabel="Cancel Expense"
        cancelLabel="Keep Expense"
        tone="danger"
        busy={busy}
        onConfirm={() => void handleCancel()}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  )
}

function ExpenseFormModal({
  open,
  expense,
  advocates,
  onClose,
  onSaved,
}: {
  open: boolean
  expense: Expense | null
  advocates: Advocate[]
  onClose: () => void
  onSaved: (expense: Expense) => void
}) {
  const [form, setForm] = useState<ExpensePayload>(emptyForm)
  const [amountText, setAmountText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    if (expense) {
      setForm({
        title: expense.title,
        category: expense.category,
        expenseDate: expense.expenseDate,
        amount: expense.amount,
        paymentMethod: expense.paymentMethod,
        description: expense.description,
        advocateId: expense.advocateId,
      })
      setAmountText(String(expense.amount))
    } else {
      setForm({ ...emptyForm, expenseDate: todayIso() })
      setAmountText('')
    }
  }, [open, expense])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form.title.trim()) {
      setError('Expense title is required.')
      return
    }
    if (!form.category.trim()) {
      setError('Category is required.')
      return
    }
    const amount = Number(amountText)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter an expense amount greater than zero.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const payload: ExpensePayload = { ...form, amount }
      const saved = expense ? await expenseService.update(expense.id, payload) : await expenseService.create(payload)
      onSaved(saved)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={expense ? 'Edit Expense' : 'Add Expense'}
      subtitle="Record a professional expense. Cancelled expenses are kept for audit but excluded from totals."
      size="md"
      footer={null}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <InlineNotice tone="danger">{error}</InlineNotice>}

        <FormField label="Expense Title" required>
          <input
            required
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="e.g. Court fee for Sec. 14 order — Nagpur"
            className="form-input"
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Category" required>
            <input
              required
              list="expense-categories"
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
              placeholder="e.g. Court Fees"
              className="form-input"
            />
            <datalist id="expense-categories">
              {CATEGORY_SUGGESTIONS.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
          </FormField>
          <FormField label="Expense Date" required>
            <input
              type="date"
              required
              value={form.expenseDate}
              onChange={(event) => setForm({ ...form, expenseDate: event.target.value })}
              className="form-input"
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Amount (₹)" required>
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              placeholder="0.00"
              className="form-input"
            />
          </FormField>
          <FormField label="Payment Method">
            <select
              value={form.paymentMethod}
              onChange={(event) => setForm({ ...form, paymentMethod: event.target.value })}
              className="form-input bg-white"
            >
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
              {!PAYMENT_METHODS.includes(form.paymentMethod) && form.paymentMethod && (
                <option value={form.paymentMethod}>{form.paymentMethod}</option>
              )}
            </select>
          </FormField>
        </div>

        <FormField label="Related Advocate" hint="Optional. Leave as ‘General’ if the expense is not tied to an advocate.">
          <select
            value={form.advocateId ? String(form.advocateId) : ''}
            onChange={(event) => setForm({ ...form, advocateId: event.target.value ? Number(event.target.value) : null })}
            className="form-input bg-white"
          >
            <option value="">General (no specific advocate)</option>
            {advocates.map((advocate) => (
              <option key={advocate.id} value={String(advocate.id)}>
                {advocate.name}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="Description / Notes">
          <textarea
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            rows={3}
            placeholder="Optional details, receipt number, case reference…"
            className="form-input resize-none"
          />
        </FormField>

        <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {expense ? 'Save Changes' : 'Add Expense'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function SummaryTile({
  label,
  value,
  detail,
  icon,
  tone,
}: {
  label: string
  value: string
  detail: string
  icon: React.ReactNode
  tone: 'blue' | 'emerald' | 'violet'
}) {
  const tones = {
    blue: 'bg-blue-50 text-blue-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    violet: 'bg-violet-50 text-violet-700',
  }
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <div className={`rounded-xl p-2.5 ${tones[tone]}`}>{icon}</div>
      </div>
      <p className="mt-4 text-2xl font-bold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{detail}</p>
    </div>
  )
}
