import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  FileText,
  Landmark,
  Pencil,
  Plus,
  Power,
  Search,
  Users,
} from 'lucide-react'
import type { Advocate, Company } from '@advocatedesk/shared'
import { companyService } from '../../services/companyService'
import { advocateService } from '../../services/advocateService'
import { errorMessage } from '../../services/api'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/Modal'
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/Feedback'
import { EntityStatusBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/ui/Toast'
import CompanyFormModal from './CompanyFormModal'

type StatusFilter = 'active' | 'inactive' | 'all'

export default function CompaniesPage({ initialCreateOpen = false }: { initialCreateOpen?: boolean }) {
  const navigation = useNavigation()
  const toast = useToast()
  const [companies, setCompanies] = useState<Company[]>([])
  const [advocates, setAdvocates] = useState<Advocate[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active')
  const [advocateFilter, setAdvocateFilter] = useState<string>('all')
  const [formOpen, setFormOpen] = useState(initialCreateOpen)
  const [editing, setEditing] = useState<Company | null>(null)
  const [toggleTarget, setToggleTarget] = useState<Company | null>(null)
  const [toggling, setToggling] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [companyList, advocateList] = await Promise.all([companyService.list(), advocateService.list()])
      setCompanies(companyList)
      setAdvocates(advocateList)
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
    return companies.filter((company) => {
      const matchesStatus = statusFilter === 'all' || company.status === statusFilter
      const matchesAdvocate =
        advocateFilter === 'all' || company.advocates.some((advocate) => String(advocate.id) === advocateFilter)
      const matchesSearch =
        !term ||
        [company.name, company.shortName, company.category, company.gstin].join(' ').toLowerCase().includes(term)
      return matchesStatus && matchesAdvocate && matchesSearch
    })
  }, [companies, search, statusFilter, advocateFilter])

  const activeCount = companies.filter((company) => company.status === 'active').length
  const inactiveCount = companies.length - activeCount

  function openAdd() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(company: Company) {
    setEditing(company)
    setFormOpen(true)
  }

  async function confirmToggle() {
    if (!toggleTarget) return
    setToggling(true)
    try {
      const next = await companyService.toggleStatus(toggleTarget.id)
      toast.success(`${next.shortName} is now ${next.status}.`)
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
          <p className="mb-1 text-sm text-slate-500">Business Directory</p>
          <h1 className="text-2xl font-bold text-slate-900 md:text-3xl">Banks &amp; Companies</h1>
          <p className="mt-1 text-sm text-slate-500">Manage banks, financial institutions and advocate associations.</p>
        </div>
        <Button className="w-full sm:w-auto" onClick={openAdd} icon={<Plus size={18} />}>
          Add Company
        </Button>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <SummaryCard title="Total Companies" value={companies.length} icon={<Building2 size={20} />} color="blue" />
        <SummaryCard title="Active Companies" value={activeCount} icon={<CheckCircle2 size={20} />} color="emerald" />
        <SummaryCard title="Inactive Companies" value={inactiveCount} icon={<Landmark size={20} />} color="orange" />
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 p-5 lg:flex-row lg:items-center">
          <div>
            <h2 className="font-bold text-slate-900">Registered Companies</h2>
            <p className="mt-1 text-xs text-slate-500">Manage company details, invoice templates and linked advocates.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <select
              value={advocateFilter}
              onChange={(event) => setAdvocateFilter(event.target.value)}
              className="form-input w-full py-2 text-xs sm:w-auto"
              aria-label="Filter by advocate"
            >
              <option value="all">All advocates</option>
              {advocates.map((advocate) => (
                <option key={advocate.id} value={String(advocate.id)}>
                  {advocate.name}
                </option>
              ))}
            </select>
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
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="border-b border-slate-100 p-4">
          <div className="relative">
            <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search company name, short name, category or GSTIN…"
              aria-label="Search companies"
              className="form-input pl-10"
            />
          </div>
        </div>

        {loading && companies.length === 0 ? (
          <LoadingState label="Loading companies…" />
        ) : error ? (
          <div className="p-5">
            <ErrorState message={error} onRetry={() => void load()} />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Building2 size={34} />}
            title="No companies found"
            message="Try another search, change the status filter or add a new company."
          />
        ) : (
          <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((company) => (
              <div
                key={company.id}
                className="flex flex-col rounded-xl border border-slate-200 p-5 transition hover:border-slate-300 hover:shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                      <Building2 size={23} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate font-bold text-slate-900" title={company.shortName}>{company.shortName}</h3>
                      <p className="truncate text-xs text-slate-500">{company.category || 'Uncategorised'}</p>
                    </div>
                  </div>
                  <EntityStatusBadge status={company.status} />
                </div>

                <p className="mt-4 min-h-10 break-words text-sm leading-relaxed text-slate-600">{company.name}</p>

                <div className="mt-4 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <FileText size={14} className="shrink-0 text-slate-400" />
                  <span className="truncate font-medium">{company.templates[0]?.templateName ?? 'Standard template'}</span>
                </div>

                <div className="mt-4 flex-1 border-t border-slate-100 pt-4">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <Users size={15} /> Associated Advocates
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {company.advocates.length > 0 ? (
                      company.advocates.map((advocate) => (
                        <button
                          key={advocate.id}
                          type="button"
                          onClick={() => navigation.openAdvocate(advocate.id)}
                          className="max-w-full truncate rounded-lg bg-violet-50 px-2.5 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-100"
                          title={advocate.name}
                        >
                          {advocate.name}
                        </button>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400">No advocate assigned</span>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                  <span>{company.invoiceCount} invoice{company.invoiceCount === 1 ? '' : 's'}</span>
                  <span className="font-semibold text-slate-700">₹{company.totalBilled.toLocaleString('en-IN')}</span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:grid-cols-3">
                  <button
                    type="button"
                    onClick={() => navigation.openCompany(company.id)}
                    className="col-span-2 flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 sm:col-span-1"
                  >
                    View <ArrowUpRight size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(company)}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <Pencil size={14} className="shrink-0" /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setToggleTarget(company)}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-2 py-2 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
                  >
                    <Power size={14} className="shrink-0" /> {company.status === 'active' ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <CompanyFormModal
        open={formOpen}
        company={editing}
        advocates={advocates}
        onClose={() => setFormOpen(false)}
        onSaved={(saved) => {
          toast.success(editing ? `${saved.shortName} updated.` : `${saved.shortName} added.`)
          setFormOpen(false)
          navigation.bumpDataVersion()
        }}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.status === 'active' ? 'Deactivate company?' : 'Activate company?'}
        message={
          toggleTarget?.status === 'active'
            ? `${toggleTarget?.shortName} will be marked inactive and hidden from new invoice creation. Existing invoices are not changed.`
            : `${toggleTarget?.shortName} will be marked active and available again for new invoices.`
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

function SummaryCard({
  title,
  value,
  icon,
  color,
}: {
  title: string
  value: number
  icon: React.ReactNode
  color: 'blue' | 'emerald' | 'orange'
}) {
  const colors = {
    blue: 'bg-blue-50 text-blue-700',
    emerald: 'bg-emerald-50 text-emerald-700',
    orange: 'bg-orange-50 text-orange-700',
  }
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{title}</p>
        <div className={`rounded-xl p-2.5 ${colors[color]}`}>{icon}</div>
      </div>
      <p className="mt-4 text-2xl font-bold text-slate-900">{value}</p>
    </div>
  )
}
