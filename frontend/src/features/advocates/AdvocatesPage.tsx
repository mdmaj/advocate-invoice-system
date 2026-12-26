import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  IndianRupee,
  Mail,
  Pencil,
  Phone,
  Plus,
  Power,
  Search,
  UserRound,
  Users,
} from 'lucide-react'
import type { Advocate } from '@advocatedesk/shared'
import { advocateService } from '../../services/advocateService'
import { errorMessage } from '../../services/api'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/Modal'
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/Feedback'
import { EntityStatusBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/ui/Toast'
import { formatCurrency, initials } from '../../utils/format'
import AdvocateFormModal from './AdvocateFormModal'

type StatusFilter = 'active' | 'inactive' | 'all'

export default function AdvocatesPage({ initialCreateOpen = false }: { initialCreateOpen?: boolean }) {
  const navigation = useNavigation()
  const toast = useToast()
  const [advocates, setAdvocates] = useState<Advocate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [formOpen, setFormOpen] = useState(initialCreateOpen)
  const [editing, setEditing] = useState<Advocate | null>(null)
  const [toggleTarget, setToggleTarget] = useState<Advocate | null>(null)
  const [toggling, setToggling] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setAdvocates(await advocateService.list())
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, navigation.dataVersion])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    return advocates.filter((advocate) => {
      const matchesStatus = statusFilter === 'all' || advocate.status === statusFilter
      const matchesSearch =
        !term ||
        [advocate.name, advocate.qualification, advocate.email, advocate.panNumber, advocate.phone]
          .join(' ')
          .toLowerCase()
          .includes(term)
      return matchesStatus && matchesSearch
    })
  }, [advocates, search, statusFilter])

  const activeCount = advocates.filter((item) => item.status === 'active').length
  const inactiveCount = advocates.length - activeCount
  const totalBilled = advocates.reduce((sum, item) => sum + item.totalBilled, 0)

  function openAdd() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(advocate: Advocate) {
    setEditing(advocate)
    setFormOpen(true)
  }

  async function confirmToggle() {
    if (!toggleTarget) return
    setToggling(true)
    try {
      const next = await advocateService.toggleStatus(toggleTarget.id)
      toast.success(`${next.name} is now ${next.status}.`)
      setToggleTarget(null)
      navigation.bumpDataVersion()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setToggling(false)
    }
  }

  return (
    <div className="space-y-7">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm text-slate-500">Workspace / Advocates</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Advocate Management</h1>
          <p className="mt-1 text-sm text-slate-500">Manage advocate profiles and their professional information.</p>
        </div>
        <Button className="w-full sm:w-auto" onClick={openAdd} icon={<Plus size={18} />}>
          Add Advocate
        </Button>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <SummaryCard title="Total Advocates" value={String(advocates.length)} icon={<Users size={20} />} />
        <SummaryCard title="Active Advocates" value={String(activeCount)} icon={<Power size={20} />} />
        <SummaryCard title="Total Billed" value={formatCurrency(totalBilled)} icon={<IndianRupee size={20} />} />
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 lg:flex-row lg:items-center">
          <div>
            <h2 className="font-bold text-slate-900">Advocate Directory</h2>
            <p className="mt-1 text-xs text-slate-500">View and manage all advocate profiles.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, PAN, email…"
                aria-label="Search advocates"
                className="form-input pl-9 sm:w-64"
              />
            </div>
            <div className="inline-flex w-full rounded-lg border border-slate-200 bg-slate-50 p-1 sm:w-auto">
              {(['active', 'inactive', 'all'] as StatusFilter[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setStatusFilter(value)}
                  aria-pressed={statusFilter === value}
                  className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:flex-none ${
                    statusFilter === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {value}
                  {value === 'active' ? ` (${activeCount})` : value === 'inactive' ? ` (${inactiveCount})` : ''}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && advocates.length === 0 ? (
          <LoadingState label="Loading advocates…" />
        ) : error ? (
          <div className="p-5">
            <ErrorState message={error} onRetry={() => void load()} />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<UserRound size={34} />}
            title="No advocates found"
            message="Try another search, change the status filter, or add a new advocate."
          />
        ) : (
          <div className="grid gap-4 p-5 xl:grid-cols-2">
            {filtered.map((advocate) => (
              <article
                key={advocate.id}
                className="flex flex-col rounded-xl border border-slate-200 p-5 transition hover:border-slate-300 hover:shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 font-bold text-blue-700">
                      {initials(advocate.name)}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate font-bold text-slate-900">{advocate.name}</h3>
                      <p className="truncate text-xs text-slate-500">{advocate.qualification}</p>
                    </div>
                  </div>
                  <EntityStatusBadge status={advocate.status} />
                </div>

                <div className="mt-5 border-t border-slate-100 pt-4">
                  <p className="text-[11px] font-semibold tracking-wide text-slate-400">OFFICE ADDRESS</p>
                  <p className="mt-1 min-h-10 break-words text-sm leading-relaxed text-slate-600">
                    {advocate.address || 'Address not added'}
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-500">
                  {advocate.phone && (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Phone size={13} className="shrink-0" /> <span className="break-words">{advocate.phone}</span>
                    </span>
                  )}
                  {advocate.email && (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Mail size={13} className="shrink-0" />{' '}
                      <span className="break-all">{advocate.email}</span>
                    </span>
                  )}
                  {advocate.panNumber && (
                    <span className="font-semibold text-slate-600">PAN: {advocate.panNumber}</span>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
                  <div className="min-w-0 rounded-lg bg-slate-50 p-3">
                    <p className="truncate text-[11px] text-slate-500">Invoices</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-slate-900 sm:text-lg">{advocate.invoiceCount}</p>
                  </div>
                  <div className="min-w-0 rounded-lg bg-slate-50 p-3">
                    <p className="truncate text-[11px] text-slate-500">Total billed</p>
                    <p className="mt-1 truncate text-base font-bold tabular-nums text-slate-900 sm:text-lg" title={formatCurrency(advocate.totalBilled)}>{formatCurrency(advocate.totalBilled)}</p>
                  </div>
                  <div className="min-w-0 rounded-lg bg-slate-50 p-3">
                    <p className="truncate text-[11px] text-slate-500">Pending</p>
                    <p className="mt-1 truncate text-base font-bold tabular-nums text-slate-900 sm:text-lg" title={formatCurrency(advocate.pendingAmount)}>{formatCurrency(advocate.pendingAmount)}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    onClick={() => navigation.openAdvocate(advocate.id)}
                    className="inline-flex min-h-[38px] flex-1 basis-32 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    View Panel <ArrowUpRight size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(advocate)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <Pencil size={15} /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setToggleTarget(advocate)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <Power size={15} /> {advocate.status === 'active' ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <AdvocateFormModal
        open={formOpen}
        advocate={editing}
        onClose={() => setFormOpen(false)}
        onSaved={(saved) => {
          toast.success(editing ? `${saved.name} updated.` : `${saved.name} added.`)
          setFormOpen(false)
          navigation.bumpDataVersion()
        }}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.status === 'active' ? 'Deactivate advocate?' : 'Activate advocate?'}
        message={
          toggleTarget?.status === 'active'
            ? `${toggleTarget?.name} will be marked inactive and hidden from active lists and new invoice selection. Existing invoices are not changed.`
            : `${toggleTarget?.name} will be marked active and available again for new invoices.`
        }
        confirmLabel={toggleTarget?.status === 'active' ? 'Deactivate' : 'Activate'}
        tone={toggleTarget?.status === 'active' ? 'danger' : 'primary'}
        busy={toggling}
        onConfirm={() => void confirmToggle()}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  )
}

function SummaryCard({ title, value, icon }: { title: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-slate-500">{title}</p>
        <div className="shrink-0 rounded-xl bg-blue-50 p-2.5 text-blue-700">{icon}</div>
      </div>
      <p className="mt-4 truncate text-2xl font-bold tabular-nums text-slate-900" title={value}>{value}</p>
    </div>
  )
}
