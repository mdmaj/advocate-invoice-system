import { useEffect, useState } from 'react'
import {
  BadgeIndianRupee,
  BookOpenCheck,
  Building2,
  CircleHelp,
  Database,
  FileText,
  FolderOpen,
  Info,
  Keyboard,
  Lock,
  Phone,
  Receipt,
  ShieldCheck,
  Workflow,
} from 'lucide-react'
import type { AppInfo } from '@advocatedesk/shared'
import { getApi, errorMessage, isCloudWorkspaceMode } from '../../services/api'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'

const HELP_TOPICS = [
  {
    icon: Workflow,
    title: 'Typical invoice workflow',
    points: [
      'Create or review the advocate and the company/bank under Advocates and Banks & Companies.',
      'Open Invoices → New Invoice, choose the advocate and company, and confirm the company-specific template.',
      'Enter invoice details and line entries. The application recalculates every amount on save.',
      'Use Preview to review the formatted document, then Save as Draft or Save & Finalize.',
      'After finalizing, record full or partial payments from the invoice preview. Document status and payment status are tracked independently.',
    ],
  },
  {
    icon: FileText,
    title: 'Company-specific invoice templates',
    points: [
      'Each company uses a template derived from its supplied invoice format: ACRE, Aditya Birla, AU Bank, Home Credit, IndusInd Bank or the standard tax invoice.',
      'Every company also has a companion Reimbursement Invoice template for court commissioner, police, bailiff and other out-of-pocket receipts.',
      'Standard Tax Invoice and Vastu Tax Invoice templates include quick-add presets for Article 14 Order, Possession, Seizure and Property services.',
      'The Home Credit template prints a covering letter followed by Annexure A and requires a billing period.',
      'The Aditya Birla template has a stationery & identity conflict in the source document; you must explicitly confirm the advocate identity before saving.',
      'Vastu additionally offers a Reimbursement template. A company’s template can be changed from its Edit Company dialog.',
    ],
  },
  {
    icon: BadgeIndianRupee,
    title: 'Document status vs payment status',
    points: [
      'Draft invoices can be edited freely. They do not count as finalized documents.',
      'Finalized invoices can still be revised with Edit Invoice; revisions recalculate totals and are recorded in the audit history.',
      'Payment status (Unpaid, Partially Paid, Paid) tracks money received and never changes the document status.',
      'Cancelled invoices keep their invoice number for audit purposes, are excluded from totals and reports, and cannot be edited or paid.',
      'Duplicating any invoice creates a fresh editable draft with a new invoice number.',
    ],
  },
  {
    icon: Receipt,
    title: 'Expenses',
    points: [
      'Record court fees, filing fees, travel, printing, courier and other professional expenses from the Expenses module.',
      'Expenses can optionally be linked to an advocate. Cancelled expenses are kept for audit but excluded from totals and reports.',
      'The Expenses summary shows active totals for the current month and a category breakdown.',
    ],
  },
  {
    icon: Building2,
    title: 'Advocates and companies',
    points: [
      'Advocates and companies can be deactivated without deleting historical invoices. Inactive records are hidden from new invoice creation.',
      'A company can be associated with one or more advocates, and one advocate can be associated with many companies.',
      'Tax, bank details and invoice defaults are configured in Settings. The default bank details are placeholders — replace them with real account details before issuing invoices.',
    ],
  },
  {
    icon: Database,
    title: 'Data, backups and offline use',
    points: [
      'In the desktop app, all data is stored in a local SQLite database on this computer and works fully offline. In Browser Demo mode, data is stored only in this browser’s localStorage on this device and is not shared cloud data. In opt-in Shared Cloud mode, records are stored in Supabase PostgreSQL and private PDFs in Supabase Storage.',
      'Use Settings → Data & Backup to create a backup file, restore from a backup, export tables as JSON, or (in the desktop app) open the local data folder. Browser backups and JSON exports are downloaded files; cloud restore is disabled in this release.',
      'In the desktop app, exported PDFs and backups are saved only to locations you choose; cloud-generated PDFs are also stored privately in Supabase Storage and can be downloaded from the invoice preview.',
    ],
  },
  {
    icon: Lock,
    title: 'PIN lock and security',
    points: [
      'Optionally enable a 4–8 digit administrator PIN from Settings → Security. The PIN is stored only as a salted scrypt hash.',
      'When the lock is enabled, the workspace asks for the PIN on every launch and whenever you lock it.',
      'If the PIN is forgotten, the workspace can only be recovered by restoring a backup from before the PIN was set.',
    ],
  },
]

const SAMPLE_DATA_NOTE =
  'The workspace is seeded with demonstration records only: the two advocates, the panel companies from the supplied panel list, and four sample invoices taken from provided reference documents. Sample invoices are finalized, marked as unpaid because no payment evidence was supplied, and labelled Sample in the interface and on printouts.'

export default function HelpPage() {
  const navigation = useNavigation()
  const cloudMode = isCloudWorkspaceMode()
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getApi()
      .app.getInfo()
      .then(setInfo)
      .catch((err) => setError(errorMessage(err)))
  }, [])

  const shortcuts = [
    { keys: 'Ctrl / Cmd + P', action: 'Print the invoice or report currently open in a print view' },
    { keys: 'Click invoice number', action: 'Open the invoice preview, payment summary and audit history' },
    { keys: 'Back button', action: 'Return to the previous page without losing the page history' },
  ]

  return (
    <div className="space-y-7">
      <section>
        <p className="text-sm text-slate-500">Workspace / Help &amp; Support</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Help &amp; Support</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Quick guidance for using AdvocateDesk. The desktop application is a self-contained offline tool — no internet
          connection or external account is required.{' '}
          {cloudMode
            ? 'This web deployment runs in Shared Cloud mode: records are stored in Supabase PostgreSQL with private PDFs in Supabase Storage and require a live Firebase sign-in.'
            : 'When opened in a browser without cloud mode it runs as a Browser Demo whose records are stored only in this browser’s localStorage on this device.'}
        </p>
      </section>

      {info && cloudMode && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
        >
          <Info size={18} className="mt-0.5 shrink-0 text-emerald-700" />
          <p className="leading-relaxed">
            <span className="font-semibold">Shared cloud workspace (Supabase).</span> Records are shared between
            workspace owners in Supabase PostgreSQL. Every read and write requires a live Firebase sign-in and internet
            connection. Generated PDFs are stored in the private <span className="font-mono">invoice-pdfs</span> Storage
            bucket and listed on each invoice preview. Cloud restore is disabled; local PIN lock is desktop-only.
          </p>
        </div>
      )}

      {info && !info.isDesktop && !cloudMode && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <Info size={18} className="mt-0.5 shrink-0 text-amber-700" />
          <p className="leading-relaxed">
            <span className="font-semibold">Browser Demo mode.</span> You can create and edit records, finalize invoices,
            record payments, print or save PDFs and download CSV/backups here. Data is stored only in this browser
            (localStorage) on this device — it is not shared with other users or synchronized to Firebase. PIN lock is
            available only in the AdvocateDesk desktop application.
          </p>
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <QuickLink
          icon={<FileText size={20} />}
          title="Create an invoice"
          description="Open the invoice generator and choose advocate and company."
          action="New Invoice"
          onClick={() => navigation.openInvoiceGenerator()}
        />
        <QuickLink
          icon={<Receipt size={20} />}
          title="Record an expense"
          description="Track court fees, travel and other case costs."
          action="Open Expenses"
          onClick={() => navigation.navigate({ name: 'expenses' })}
        />
        <QuickLink
          icon={<BookOpenCheck size={20} />}
          title="View reports"
          description="Billing, payments, expenses and revenue reports."
          action="Open Reports"
          onClick={() => navigation.navigate({ name: 'reports' })}
        />
        <QuickLink
          icon={<ShieldCheck size={20} />}
          title="Backup and security"
          description="Create backups or configure the administrator PIN."
          action="Open Settings"
          onClick={() => navigation.navigate({ name: 'settings', settingsSection: 'data' })}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          {HELP_TOPICS.map((topic) => {
            const Icon = topic.icon
            return (
              <section key={topic.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="mb-4 flex items-center gap-3">
                  <div className="rounded-xl bg-[#172746] p-2.5 text-amber-400">
                    <Icon size={19} />
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">{topic.title}</h2>
                </div>
                <ul className="space-y-2.5">
                  {topic.points.map((point) => (
                    <li key={point} className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-600">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}

          <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6">
            <div className="flex items-start gap-3">
              <Info size={20} className="mt-0.5 shrink-0 text-amber-700" />
              <div>
                <h2 className="font-bold text-amber-900">About the sample data</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-amber-900/80">{SAMPLE_DATA_NOTE}</p>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <CircleHelp size={18} className="text-blue-700" />
              <h2 className="font-bold text-slate-900">Application Information</h2>
            </div>
            {error ? (
              <p className="text-sm text-rose-700">{error}</p>
            ) : info ? (
              <dl className="space-y-3 text-sm">
                <InfoRow label="Product" value="AdvocateDesk — Advocate Invoice Management" />
                <InfoRow label="Version" value={info.version} />
                <InfoRow label="Runtime" value={info.isDesktop ? `Electron ${info.electronVersion}` : 'Web browser'} />
                <InfoRow
                  label="Mode"
                  value={
                    cloudMode
                      ? 'Shared cloud workspace (Supabase PostgreSQL + private Storage)'
                      : info.isDesktop
                        ? 'Desktop application (offline SQLite)'
                        : 'Browser Demo (localStorage on this device)'
                  }
                />
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Data directory</dt>
                  <dd className="mt-1 break-all rounded-lg bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-600">
                    {info.dataDirectory}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Database file</dt>
                  <dd className="mt-1 break-all rounded-lg bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-600">
                    {info.databasePath}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-sm text-slate-500">Loading application information…</p>
            )}
            <Button
              variant="secondary"
              className="mt-4 w-full"
              icon={<FolderOpen size={15} />}
              disabled={Boolean(info && !info.isDesktop)}
              onClick={() => {
                getApi()
                  .settings.openDataFolder()
                  .catch(() => undefined)
              }}
            >
              {info && !info.isDesktop ? 'Stored in this browser' : 'Open Data Folder'}
            </Button>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <Keyboard size={18} className="text-violet-700" />
              <h2 className="font-bold text-slate-900">Tips &amp; Shortcuts</h2>
            </div>
            <ul className="space-y-3">
              {shortcuts.map((item) => (
                <li key={item.keys} className="text-xs leading-relaxed text-slate-600">
                  <span className="mb-1 inline-block rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-700">
                    {item.keys}
                  </span>
                  <span className="block">{item.action}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <Phone size={18} className="text-emerald-700" />
              <h2 className="font-bold text-slate-900">Support Checklist</h2>
            </div>
            <ol className="list-decimal space-y-2 pl-4 text-xs leading-relaxed text-slate-600">
              <li>Confirm the application version and data directory shown above.</li>
              <li>Create a backup from Settings → Data &amp; Backup before troubleshooting or moving computers.</li>
              <li>If an invoice cannot be edited, check its document status — cancelled invoices are locked.</li>
              <li>If a report looks empty, clear the date range and filters and check for cancelled records.</li>
              <li>If you are locked out, restore a backup created before the PIN was enabled.</li>
            </ol>
          </section>
        </aside>
      </div>
    </div>
  )
}

function QuickLink({
  icon,
  title,
  description,
  action,
  onClick,
}: {
  icon: React.ReactNode
  title: string
  description: string
  action: string
  onClick: () => void
}) {
  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 inline-flex w-fit rounded-xl bg-blue-50 p-2.5 text-blue-700">{icon}</div>
      <h2 className="font-bold text-slate-900">{title}</h2>
      <p className="mt-1 flex-1 text-xs leading-relaxed text-slate-500">{description}</p>
      <button
        type="button"
        onClick={onClick}
        className="mt-4 text-left text-sm font-semibold text-blue-700 hover:text-blue-900"
      >
        {action} →
      </button>
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-800">{value}</dd>
    </div>
  )
}
