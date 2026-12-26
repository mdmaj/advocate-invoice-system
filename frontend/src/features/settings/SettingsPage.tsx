import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import {
  Archive,
  Building2,
  CheckCircle2,
  Database,
  FileCog,
  FolderOpen,
  Hash,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Upload,
  Download,
  UserRound,
} from 'lucide-react'
import type {
  AppInfo,
  AppSettings,
  AuthStatus,
  BankSettings,
  GeneralSettings,
  InvoiceSettings,
  NumberingSettings,
  TaxMode,
} from '@advocatedesk/shared'
import { useFirebaseAuth } from '../../auth/FirebaseAuthContext'
import { settingsService } from '../../services/settingsService'
import { getApi, errorMessage, isCloudWorkspaceMode, isWebPreviewMode } from '../../services/api'
import { useNavigation, type SettingsSection } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/Modal'
import { ErrorState, FormField, InlineNotice, LoadingState } from '../../components/ui/Feedback'
import { useToast } from '../../components/ui/Toast'
import CloudStatusIndicator from './CloudStatusIndicator'

const SECTIONS: { key: SettingsSection; label: string; description: string; icon: typeof Settings2 }[] = [
  { key: 'general', label: 'General', description: 'Application and business identity', icon: Settings2 },
  { key: 'numbering', label: 'Numbering', description: 'Invoice number pattern and manual entry', icon: Hash },
  { key: 'invoice', label: 'Invoice Defaults', description: 'Default tax, terms, footer and notes', icon: FileCog },
  { key: 'bank', label: 'Bank Details', description: 'Account details printed on invoices', icon: Building2 },
  { key: 'data', label: 'Data & Backup', description: 'Backup, restore and local data folder', icon: Database },
  { key: 'security', label: 'Security', description: 'Firebase account and local PIN lock', icon: ShieldCheck },
]

const NUMBER_TOKENS = [
  { token: '{advocate}', hint: 'Advocate initials (e.g. NM)' },
  { token: '{company}', hint: 'Company short code (falls back to advocate initials)' },
  { token: '{month}', hint: 'Month short name (e.g. OCT)' },
  { token: '{seq:2}', hint: 'Sequence number padded to width' },
  { token: '{year}', hint: 'Four-digit invoice year' },
]

const PATTERN_PRESETS = [
  { label: 'Advocate / Month / Seq / Year', pattern: '{advocate}/{month}/{seq:2}/{year}' },
  { label: 'Advocate / Seq / Year', pattern: '{advocate}/{seq:2}/{year}' },
  { label: 'Company / Month / Seq / Year', pattern: '{company}/{month}/{seq:2}/{year}' },
]

const TAX_MODES: { value: TaxMode; label: string }[] = [
  { value: 'none', label: 'No tax (GST not applicable / NA)' },
  { value: 'cgst_sgst', label: 'GST — CGST + SGST (intra-state)' },
  { value: 'igst', label: 'GST — IGST (inter-state)' },
]

export default function SettingsPage({
  initialSection,
  onAuthChanged,
  onLock,
}: {
  initialSection?: SettingsSection
  onAuthChanged?: (status: AuthStatus) => void
  onLock?: () => void
}) {
  const navigation = useNavigation()
  const toast = useToast()
  const firebaseAuth = useFirebaseAuth()
  const webPreview = isWebPreviewMode()
  const cloudMode = isCloudWorkspaceMode()
  const [section, setSection] = useState<SettingsSection>(initialSection ?? 'general')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [general, setGeneral] = useState<GeneralSettings | null>(null)
  const [numbering, setNumbering] = useState<NumberingSettings | null>(null)
  const [invoice, setInvoice] = useState<InvoiceSettings | null>(null)
  const [bank, setBank] = useState<BankSettings | null>(null)
  const [saving, setSaving] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const [restoreConfirm, setRestoreConfirm] = useState(false)
  const [dataBusy, setDataBusy] = useState<string | null>(null)

  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [disablePin, setDisablePin] = useState('')
  const [pinBusy, setPinBusy] = useState<string | null>(null)
  const [pinError, setPinError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [settingsData, infoData, authStatus] = await Promise.all([
        settingsService.get(),
        getApi().app.getInfo(),
        getApi().auth.status(),
      ])
      setSettings(settingsData)
      setInfo(infoData)
      setAuth(authStatus)
      setGeneral(settingsData.general)
      setNumbering(settingsData.numbering)
      setInvoice(settingsData.invoice)
      setBank(settingsData.bank)
    } catch (err) {
      setLoadError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function selectSection(next: SettingsSection) {
    setSection(next)
    setFormError(null)
    setPinError(null)
    navigation.navigate({ name: 'settings', settingsSection: next }, { replace: true })
  }

  async function saveSection(key: 'general' | 'numbering' | 'invoice' | 'bank', payload: Record<string, unknown>) {
    setFormError(null)
    setSaving(key)
    try {
      const updated = await settingsService.update({ [key]: payload } as Parameters<typeof settingsService.update>[0])
      setSettings(updated)
      setGeneral(updated.general)
      setNumbering(updated.numbering)
      setInvoice(updated.invoice)
      setBank(updated.bank)
      toast.success(`${SECTIONS.find((item) => item.key === key)?.label ?? 'Settings'} saved.`)
      navigation.bumpDataVersion()
    } catch (err) {
      setFormError(errorMessage(err))
    } finally {
      setSaving(null)
    }
  }

  const dirty =
    settings &&
    ((section === 'general' && JSON.stringify(general) !== JSON.stringify(settings.general)) ||
      (section === 'numbering' && JSON.stringify(numbering) !== JSON.stringify(settings.numbering)) ||
      (section === 'invoice' && JSON.stringify(invoice) !== JSON.stringify(settings.invoice)) ||
      (section === 'bank' && JSON.stringify(bank) !== JSON.stringify(settings.bank)))

  function resetCurrent() {
    if (!settings) return
    if (section === 'general') setGeneral(settings.general)
    if (section === 'numbering') setNumbering(settings.numbering)
    if (section === 'invoice') setInvoice(settings.invoice)
    if (section === 'bank') setBank(settings.bank)
    setFormError(null)
  }

  async function handleBackup() {
    setDataBusy('backup')
    try {
      const result = await settingsService.backup()
      if (!result.canceled) toast.success(`Backup saved to ${result.path}`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setDataBusy(null)
    }
  }

  async function handleExport() {
    setDataBusy('export')
    try {
      const result = await settingsService.exportData()
      if (!result.canceled) toast.success(`Data exported to ${result.path}`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setDataBusy(null)
    }
  }

  async function handleOpenFolder() {
    setDataBusy('folder')
    try {
      const result = await settingsService.openDataFolder()
      if (!result.opened) toast.error(result.error || 'Unable to open the data folder.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setDataBusy(null)
    }
  }

  async function handleRestore() {
    setDataBusy('restore')
    setRestoreConfirm(false)
    try {
      const result = await settingsService.restore()
      if (!result.restored) {
        setDataBusy(null)
        return
      }
      toast.success(
        result.safetyBackupPath
          ? `Backup restored. A safety copy of the previous data was saved to ${result.safetyBackupPath}`
          : 'Backup restored successfully.',
      )
      navigation.bumpDataVersion()
      const [settingsData, authStatus] = await Promise.all([settingsService.get(), getApi().auth.status()])
      setSettings(settingsData)
      setGeneral(settingsData.general)
      setNumbering(settingsData.numbering)
      setInvoice(settingsData.invoice)
      setBank(settingsData.bank)
      setAuth(authStatus)
      onAuthChanged?.(authStatus)
      if (!authStatus.locked) window.location.reload()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setDataBusy(null)
    }
  }

  async function handleSetPin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPinError(null)
    if (!/^\d{4,8}$/.test(newPin)) {
      setPinError('PIN must be 4 to 8 digits.')
      return
    }
    if (newPin !== confirmPin) {
      setPinError('The new PIN and confirmation do not match.')
      return
    }
    if (auth?.hasPin && !/^\d{4,8}$/.test(currentPin)) {
      setPinError('Enter your current administrator PIN.')
      return
    }
    setPinBusy('set')
    try {
      const status = await getApi().auth.setPin(newPin, auth?.hasPin ? currentPin : undefined)
      setAuth(status)
      onAuthChanged?.(status)
      setCurrentPin('')
      setNewPin('')
      setConfirmPin('')
      toast.success(auth?.lockEnabled ? 'Administrator PIN updated.' : 'PIN lock enabled. The workspace will ask for this PIN when locked or restarted.')
    } catch (err) {
      setPinError(errorMessage(err))
    } finally {
      setPinBusy(null)
    }
  }

  async function handleDisablePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPinError(null)
    if (!/^\d{4,8}$/.test(disablePin)) {
      setPinError('Enter your current administrator PIN.')
      return
    }
    setPinBusy('disable')
    try {
      const status = await getApi().auth.disableLock(disablePin)
      setAuth(status)
      onAuthChanged?.(status)
      setDisablePin('')
      toast.success('PIN lock disabled. The workspace will open without a PIN.')
    } catch (err) {
      setPinError(errorMessage(err))
    } finally {
      setPinBusy(null)
    }
  }

  async function handleLockNow() {
    setPinBusy('lock')
    try {
      const status = await getApi().auth.lock()
      onAuthChanged?.(status)
      onLock?.()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setPinBusy(null)
    }
  }

  async function handleFirebaseSignOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      await firebaseAuth.signOut()
    } finally {
      setSigningOut(false)
    }
  }

  if (loading) return <LoadingState label="Loading settings…" />
  if (loadError) return <ErrorState message={loadError} onRetry={() => void load()} />
  if (!settings || !general || !numbering || !invoice || !bank) return null

  const activeSection = SECTIONS.find((item) => item.key === section) ?? SECTIONS[0]

  return (
    <div className="space-y-7">
      <section>
        <p className="text-sm text-slate-500">Workspace / Settings</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Configure numbering, invoice defaults, bank details, backups and administrator security.
        </p>
      </section>

      <div className="grid gap-6 xl:grid-cols-[260px_minmax(0,1fr)]">
        <nav className="h-fit rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" aria-label="Settings sections">
          <div className="space-y-1">
            {SECTIONS.map((item) => {
              const Icon = item.icon
              const active = item.key === section
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => selectSection(item.key)}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition ${
                    active ? 'bg-[#172746] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon size={17} className={`mt-0.5 shrink-0 ${active ? 'text-amber-400' : 'text-slate-400'}`} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{item.label}</span>
                    <span className={`mt-0.5 block text-[11px] leading-snug ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                      {item.description}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </nav>

        <div className="min-w-0 space-y-5">
          {webPreview && (
            <InlineNotice tone="warning" title="Browser Demo — local to this browser only">
              Changes you save are stored in this browser (localStorage) on this device and are not shared cloud data.
              Backups, JSON exports and reports are downloaded as files from the browser. PIN lock/security settings are
              available only in the AdvocateDesk desktop application.
            </InlineNotice>
          )}
          {cloudMode && (
            <InlineNotice tone="info" title="Shared cloud workspace (Supabase)">
              Records are saved to Supabase PostgreSQL and shared between workspace owners. Saving requires a live
              Firebase sign-in and internet connection. PDFs are generated in the browser and stored in private Supabase
              Storage. Local-only PIN lock and seed metadata are not stored in the cloud, and cloud restore is disabled.
            </InlineNotice>
          )}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-5 border-b border-slate-100 pb-4">
              <h2 className="text-lg font-bold text-slate-900">{activeSection.label}</h2>
              <p className="mt-0.5 text-sm text-slate-500">{activeSection.description}</p>
            </div>

            {formError && section !== 'security' && (
              <div className="mb-4">
                <InlineNotice tone="danger" title="Could not save settings">
                  {formError}
                </InlineNotice>
              </div>
            )}

            {section === 'general' && (
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveSection('general', general as unknown as Record<string, unknown>)
                }}
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField label="Application Name" required hint="Shown in the sidebar and window title.">
                    <input
                      value={general.applicationName}
                      onChange={(event) => setGeneral({ ...general, applicationName: event.target.value })}
                      required
                      maxLength={80}
                      className="form-input"
                    />
                  </FormField>
                  <FormField label="Business / Practice Name" hint="Used as the default business identity.">
                    <input
                      value={general.businessName}
                      onChange={(event) => setGeneral({ ...general, businessName: event.target.value })}
                      maxLength={160}
                      className="form-input"
                    />
                  </FormField>
                  <FormField label="Tagline">
                    <input
                      value={general.tagline}
                      onChange={(event) => setGeneral({ ...general, tagline: event.target.value })}
                      maxLength={120}
                      className="form-input"
                    />
                  </FormField>
                  <FormField label="Currency" hint="All amounts are stored and displayed in Indian Rupees.">
                    <input value="INR — Indian Rupee (₹)" disabled className="form-input bg-slate-50 text-slate-400" />
                  </FormField>
                  <FormField label="Date Format" hint="Dates throughout the application use this format.">
                    <input value={general.dateFormat || 'DD/MM/YYYY'} disabled className="form-input bg-slate-50 text-slate-400" />
                  </FormField>
                </div>
                <SectionActions dirty={Boolean(dirty)} saving={saving === 'general'} onReset={resetCurrent} />
              </form>
            )}

            {section === 'numbering' && (
              <form
                className="space-y-5"
                onSubmit={(event) => {
                  event.preventDefault()
                  setFormError(null)
                  if (!/\{seq(?::\d+)?\}/i.test(numbering.pattern)) {
                    setFormError('Invoice numbering pattern must include a sequence token such as {seq:2}.')
                    return
                  }
                  if (!numbering.pattern.includes('{advocate}') && !numbering.pattern.includes('{company}')) {
                    setFormError('Invoice numbering pattern must include {advocate} or {company}.')
                    return
                  }
                  void saveSection('numbering', {
                    pattern: numbering.pattern,
                    manualEntryEnabled: numbering.manualEntryEnabled,
                    sequenceStart: Number(numbering.sequenceStart),
                  })
                }}
              >
                <FormField
                  label="Invoice Numbering Pattern"
                  required
                  hint="Numbers are allocated automatically per advocate, company, year, month and sequence."
                >
                  <input
                    value={numbering.pattern}
                    onChange={(event) => setNumbering({ ...numbering, pattern: event.target.value })}
                    required
                    className="form-input font-mono"
                    placeholder="{advocate}/{month}/{seq:2}/{year}"
                  />
                </FormField>

                <div className="rounded-xl bg-slate-50 p-4">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Available tokens</p>
                  <div className="flex flex-wrap gap-2">
                    {NUMBER_TOKENS.map((item) => (
                      <button
                        key={item.token}
                        type="button"
                        title={item.hint}
                        onClick={() => setNumbering({ ...numbering, pattern: `${numbering.pattern}${item.token}` })}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                      >
                        {item.token}
                      </button>
                    ))}
                  </div>
                  <ul className="mt-3 grid gap-1 text-[11px] leading-relaxed text-slate-500 sm:grid-cols-2">
                    {NUMBER_TOKENS.map((item) => (
                      <li key={item.token}>
                        <span className="font-mono font-semibold text-slate-700">{item.token}</span> — {item.hint}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200 p-4">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pattern presets</p>
                  <div className="flex flex-wrap gap-2">
                    {PATTERN_PRESETS.map((preset) => (
                      <button
                        key={preset.pattern}
                        type="button"
                        onClick={() => setNumbering({ ...numbering, pattern: preset.pattern })}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-[#172746] hover:bg-slate-50"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2.5 text-xs text-slate-500">
                    Example:{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      {numbering.pattern
                        .replace(/\{advocate\}/gi, 'NM')
                        .replace(/\{company\}/gi, 'HDFC')
                        .replace(/\{month\}/gi, 'OCT')
                        .replace(/\{seq(?::(\d+))?\}/gi, (_m, width: string | undefined) =>
                          String(numbering.sequenceStart || 1).padStart(width ? Number(width) : 2, '0'),
                        )
                        .replace(/\{year\}/gi, String(new Date().getFullYear()))}
                    </span>
                  </p>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <FormField label="Sequence Start" required hint="The first sequence number used for each new numbering period.">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={numbering.sequenceStart}
                      onChange={(event) => setNumbering({ ...numbering, sequenceStart: Number(event.target.value) })}
                      className="form-input"
                    />
                  </FormField>
                  <div className="rounded-xl border border-slate-200 p-4">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={numbering.manualEntryEnabled}
                        onChange={(event) => setNumbering({ ...numbering, manualEntryEnabled: event.target.checked })}
                        className="mt-0.5 h-4 w-4 accent-[#172746]"
                      />
                      <span>
                        <span className="block text-sm font-semibold text-slate-800">Allow manual invoice number entry</span>
                        <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                          When enabled, the invoice generator offers a Manual entry option. Duplicate invoice numbers are
                          always rejected by the application.
                        </span>
                      </span>
                    </label>
                  </div>
                </div>

                <InlineNotice tone="info">
                  Changing the pattern affects only invoices created afterwards. Existing invoice numbers and allocated
                  sequences are never altered.
                </InlineNotice>

                <SectionActions dirty={Boolean(dirty)} saving={saving === 'numbering'} onReset={resetCurrent} />
              </form>
            )}

            {section === 'invoice' && (
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveSection('invoice', {
                    defaultTaxMode: invoice.defaultTaxMode,
                    defaultTaxRate: Number(invoice.defaultTaxRate),
                    defaultPaymentTerms: invoice.defaultPaymentTerms,
                    defaultFooter: invoice.defaultFooter,
                    defaultNotes: invoice.defaultNotes,
                  })
                }}
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField label="Default Tax Treatment" hint="Pre-selected in the invoice generator.">
                    <select
                      value={invoice.defaultTaxMode}
                      onChange={(event) => {
                        const mode = event.target.value as TaxMode
                        setInvoice({
                          ...invoice,
                          defaultTaxMode: mode,
                          defaultTaxRate: mode !== 'none' && Number(invoice.defaultTaxRate) === 0 ? 18 : invoice.defaultTaxRate,
                        })
                      }}
                      className="form-input bg-white"
                    >
                      {TAX_MODES.map((mode) => (
                        <option key={mode.value} value={mode.value}>
                          {mode.label}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Default Tax Rate (%)" hint="Used when the default tax treatment is not ‘No tax’.">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={invoice.defaultTaxMode === 'none' ? 0 : invoice.defaultTaxRate}
                      disabled={invoice.defaultTaxMode === 'none'}
                      onChange={(event) => setInvoice({ ...invoice, defaultTaxRate: Number(event.target.value) })}
                      className="form-input disabled:bg-slate-50 disabled:text-slate-400"
                    />
                  </FormField>
                </div>
                <FormField label="Default Payment Terms" hint="Printed on invoices that do not override payment terms.">
                  <textarea
                    value={invoice.defaultPaymentTerms}
                    onChange={(event) => setInvoice({ ...invoice, defaultPaymentTerms: event.target.value })}
                    rows={2}
                    maxLength={1000}
                    className="form-input resize-none"
                  />
                </FormField>
                <FormField label="Default Invoice Footer" hint="Printed at the bottom of every invoice.">
                  <textarea
                    value={invoice.defaultFooter}
                    onChange={(event) => setInvoice({ ...invoice, defaultFooter: event.target.value })}
                    rows={2}
                    maxLength={1000}
                    className="form-input resize-none"
                  />
                </FormField>
                <FormField label="Default Notes" hint="Pre-filled in the notes field when creating a new invoice.">
                  <textarea
                    value={invoice.defaultNotes}
                    onChange={(event) => setInvoice({ ...invoice, defaultNotes: event.target.value })}
                    rows={2}
                    maxLength={2000}
                    className="form-input resize-none"
                  />
                </FormField>
                <SectionActions dirty={Boolean(dirty)} saving={saving === 'invoice'} onReset={resetCurrent} />
              </form>
            )}

            {section === 'bank' && (
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault()
                  void saveSection('bank', bank as unknown as Record<string, unknown>)
                }}
              >
                <InlineNotice tone="warning" title="Demo bank details">
                  The defaults below are placeholder details for demonstration. Replace them with your real practice bank
                  account before issuing invoices to clients.
                </InlineNotice>
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField label="Account Holder Name" required>
                    <input
                      value={bank.accountHolder}
                      onChange={(event) => setBank({ ...bank, accountHolder: event.target.value })}
                      required
                      maxLength={160}
                      className="form-input"
                    />
                  </FormField>
                  <FormField label="Bank Name" required>
                    <input
                      value={bank.bankName}
                      onChange={(event) => setBank({ ...bank, bankName: event.target.value })}
                      required
                      maxLength={160}
                      className="form-input"
                    />
                  </FormField>
                  <FormField label="Account Number" required>
                    <input
                      value={bank.accountNumber}
                      onChange={(event) => setBank({ ...bank, accountNumber: event.target.value })}
                      required
                      maxLength={60}
                      className="form-input font-mono"
                    />
                  </FormField>
                  <FormField label="IFSC Code" required hint="Uppercase letters and digits, e.g. DEMO0000001.">
                    <input
                      value={bank.ifsc}
                      onChange={(event) => setBank({ ...bank, ifsc: event.target.value.toUpperCase() })}
                      required
                      maxLength={20}
                      className="form-input font-mono uppercase"
                    />
                  </FormField>
                  <FormField label="Branch" required>
                    <input
                      value={bank.branch}
                      onChange={(event) => setBank({ ...bank, branch: event.target.value })}
                      required
                      maxLength={160}
                      className="form-input"
                    />
                  </FormField>
                </div>
                <SectionActions dirty={Boolean(dirty)} saving={saving === 'bank'} onReset={resetCurrent} />
              </form>
            )}

            {section === 'data' && (
              <div className="space-y-5">
                <CloudStatusIndicator />

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-center gap-2">
                      <Archive size={18} className="text-blue-700" />
                      <h3 className="font-semibold text-slate-900">Backup Database</h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                      {webPreview
                        ? 'Download a JSON snapshot of this browser demo — advocates, companies, invoices, expenses, settings and audit history — to a file on this device.'
                        : cloudMode
                          ? 'Download a JSON snapshot of the shared cloud workspace — advocates, companies, invoices, expenses, audit history and cloud-eligible settings — to a file on this device.'
                          : 'Save a complete snapshot of the local database — advocates, companies, invoices, expenses, settings and audit history — to a file you choose.'}
                    </p>
                    <Button className="mt-4" loading={dataBusy === 'backup'} onClick={() => void handleBackup()} icon={<Download size={16} />}>
                      Create Backup
                    </Button>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-center gap-2">
                      <RotateCcw size={18} className="text-amber-700" />
                      <h3 className="font-semibold text-slate-900">Restore from Backup</h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                      {webPreview
                        ? 'Replace the current browser demo data with a previously downloaded browser backup file. A safety copy of the current data is saved in this browser’s localStorage first.'
                        : cloudMode
                          ? 'Cloud restore is disabled in this release to protect the shared workspace. Use Supabase backups or contact a workspace owner; Browser Demo restore is not used in cloud mode.'
                          : 'Replace the current workspace data with a previously saved backup file. A safety copy of the current database is created before restoring.'}
                    </p>
                    <Button
                      className="mt-4"
                      variant="secondary"
                      loading={dataBusy === 'restore'}
                      disabled={cloudMode}
                      onClick={() => setRestoreConfirm(true)}
                      icon={<Upload size={16} />}
                    >
                      Restore Backup
                    </Button>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-center gap-2">
                      <RefreshCw size={18} className="text-violet-700" />
                      <h3 className="font-semibold text-slate-900">Export Data as JSON</h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                      {webPreview
                        ? 'Export the browser demo tables (localStorage data) to a readable JSON file for archival or inspection. PIN data is not present in the browser demo and is excluded.'
                        : cloudMode
                          ? 'Export the shared cloud workspace tables to a readable JSON file for archival or inspection. Local-only PIN data and seed metadata are excluded.'
                          : 'Export all database tables to a readable JSON file for archival or inspection. Security PIN data is excluded from the export.'}
                    </p>
                    <Button className="mt-4" variant="secondary" loading={dataBusy === 'export'} onClick={() => void handleExport()} icon={<FileCog size={16} />}>
                      Export JSON
                    </Button>
                  </div>

                  <div className="rounded-xl border border-slate-200 p-4">
                    <div className="flex items-center gap-2">
                      <FolderOpen size={18} className="text-emerald-700" />
                      <h3 className="font-semibold text-slate-900">Open Data Folder</h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                      {webPreview
                        ? 'Browser demo data is stored inside this browser (localStorage) and has no system folder to open. Use Create Backup or Export JSON to save a file.'
                        : cloudMode
                          ? 'Cloud workspace data is stored in Supabase PostgreSQL with private PDFs in Supabase Storage; there is no local data folder to open. Use Export JSON to download a copy.'
                          : 'Open the local folder where AdvocateDesk stores its database and automatic backups.'}
                    </p>
                    <Button
                      className="mt-4"
                      variant="secondary"
                      loading={dataBusy === 'folder'}
                      disabled={webPreview || cloudMode}
                      onClick={() => void handleOpenFolder()}
                      icon={<FolderOpen size={16} />}
                    >
                      Open Folder
                    </Button>
                  </div>
                </div>

                {info && (
                  <div className="rounded-xl bg-slate-50 p-4">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {cloudMode ? 'Shared workspace storage' : webPreview ? 'Browser storage' : 'Local storage locations'}
                    </p>
                    <dl className="space-y-2 text-xs">
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                        <dt className="w-32 shrink-0 font-semibold text-slate-600">Data directory</dt>
                        <dd className="break-all font-mono text-slate-600">{info.dataDirectory}</dd>
                      </div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                        <dt className="w-32 shrink-0 font-semibold text-slate-600">Database file</dt>
                        <dd className="break-all font-mono text-slate-600">{info.databasePath}</dd>
                      </div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                        <dt className="w-32 shrink-0 font-semibold text-slate-600">Default PDF folder</dt>
                        <dd className="break-all font-mono text-slate-600">{info.pdfDirectory}</dd>
                      </div>
                      <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-2">
                        <dt className="w-32 shrink-0 font-semibold text-slate-600">Application version</dt>
                        <dd className="text-slate-600">
                          {info.isDesktop
                            ? `${info.version} · Electron ${info.electronVersion}`
                            : `${info.version} · Web browser`}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                {cloudMode ? (
                  <InlineNotice tone="info" title="Shared cloud workspace — Supabase PostgreSQL and private Storage">
                    Records are stored in Supabase PostgreSQL and shared between workspace owners. Every read and write
                    requires a live Firebase sign-in and an internet connection. Generated PDFs are stored in the private
                    Supabase Storage bucket <span className="font-mono">invoice-pdfs</span>; local-only PIN lock and seed
                    metadata stay out of the cloud, and cloud restore is disabled.
                  </InlineNotice>
                ) : webPreview ? (
                  <InlineNotice tone="warning" title="Browser Demo data stays in this browser">
                    Records are stored in this browser’s localStorage on this device only and are not shared or synced to
                    any cloud workspace. Download a backup from Data &amp; Backup to keep a copy.
                  </InlineNotice>
                ) : (
                  <InlineNotice tone="info" title="Your invoice data stays on this computer">
                    After your first online sign-in, AdvocateDesk works offline. Firebase Authentication verifies your
                    account; invoice and client data stays in the local SQLite database on this computer. PDFs and
                    backups are saved only to the locations you choose.
                  </InlineNotice>
                )}
              </div>
            )}

            {section === 'security' && (
              <div className="space-y-6">
                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="rounded-xl bg-blue-50 p-2.5 text-blue-700">
                        <UserRound size={20} />
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">Firebase account</p>
                        <p className="truncate text-xs text-slate-500">
                          {firebaseAuth.user?.email || 'Signed-in user'}
                        </p>
                        <p className="text-xs text-slate-400">
                          {firebaseAuth.mode === 'offline-cache'
                            ? 'Offline session saved on this computer'
                            : firebaseAuth.isOnline
                              ? 'Signed in with Firebase Authentication'
                              : 'Signed in — currently offline'}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      loading={signingOut}
                      onClick={() => void handleFirebaseSignOut()}
                      icon={<LogOut size={15} />}
                    >
                      Sign Out
                    </Button>
                  </div>
                  <p className="mt-3 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
                    Firebase Authentication verifies your cloud account before the workspace opens. The administrator PIN
                    lock below is a separate local lock for this computer; it is not stored in Firebase and does not
                    replace Firebase sign-in.
                  </p>
                </div>

                {webPreview ? (
                  <InlineNotice tone="info" title="Local PIN lock is available only in the desktop application">
                    In the Browser Demo your workspace is protected by your Firebase sign-in. PIN lock is a local
                    desktop security feature and is not used in the browser.
                  </InlineNotice>
                ) : cloudMode ? (
                  <InlineNotice tone="info" title="Local PIN lock is not available in the shared cloud workspace">
                    Cloud access is protected by Firebase Authentication and workspace membership. The security PIN stays
                    local to the desktop application and is not stored in Supabase.
                  </InlineNotice>
                ) : (
                  <>
                <div className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className={`rounded-xl p-2.5 ${auth?.lockEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        <Lock size={20} />
                      </div>
                      <div>
                        <p className="font-semibold text-slate-900">
                          Local PIN lock {auth?.lockEnabled ? 'is enabled' : auth?.hasPin ? 'is disabled' : 'is not set up'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {auth?.lockEnabled
                            ? 'The workspace requests the administrator PIN on startup and whenever it is locked.'
                            : auth?.hasPin
                              ? 'A PIN is saved but the lock is turned off. Set a PIN again below to re-enable it.'
                              : 'Optionally protect the workspace with a 4–8 digit administrator PIN.'}
                        </p>
                      </div>
                    </div>
                    {auth?.lockEnabled && (
                      <Button variant="secondary" loading={pinBusy === 'lock'} onClick={() => void handleLockNow()} icon={<Lock size={15} />}>
                        Lock Now
                      </Button>
                    )}
                  </div>
                </div>

                {pinError && <InlineNotice tone="danger">{pinError}</InlineNotice>}

                <form onSubmit={handleSetPin} className="space-y-4 rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center gap-2">
                    <KeyRound size={17} className="text-blue-700" />
                    <h3 className="font-semibold text-slate-900">
                      {auth?.lockEnabled ? 'Change Administrator PIN' : auth?.hasPin ? 'Enable PIN Lock' : 'Set Administrator PIN'}
                    </h3>
                  </div>
                  <div className="grid gap-4 md:grid-cols-3">
                    {auth?.hasPin && (
                      <FormField label="Current PIN" required>
                        <input
                          type="password"
                          inputMode="numeric"
                          autoComplete="off"
                          value={currentPin}
                          onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, '').slice(0, 8))}
                          placeholder="Current PIN"
                          className="form-input tracking-[0.3em]"
                        />
                      </FormField>
                    )}
                    <FormField label="New PIN" required hint="4 to 8 digits.">
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        value={newPin}
                        onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 8))}
                        placeholder="New PIN"
                        className="form-input tracking-[0.3em]"
                      />
                    </FormField>
                    <FormField label="Confirm New PIN" required>
                      <input
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        value={confirmPin}
                        onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, '').slice(0, 8))}
                        placeholder="Repeat new PIN"
                        className="form-input tracking-[0.3em]"
                      />
                    </FormField>
                  </div>
                  <Button type="submit" loading={pinBusy === 'set'} icon={<CheckCircle2 size={16} />}>
                    {auth?.lockEnabled ? 'Update PIN' : 'Save PIN & Enable Lock'}
                  </Button>
                </form>

                {auth?.lockEnabled && (
                  <form onSubmit={handleDisablePin} className="space-y-4 rounded-xl border border-rose-200 bg-rose-50/40 p-4">
                    <div>
                      <h3 className="font-semibold text-slate-900">Disable PIN Lock</h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">
                        Confirm your current PIN to turn off the lock. The workspace will open without asking for a PIN
                        until a PIN is enabled again.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="w-full max-w-xs">
                        <FormField label="Current PIN" required>
                          <input
                            type="password"
                            inputMode="numeric"
                            autoComplete="off"
                            value={disablePin}
                            onChange={(event) => setDisablePin(event.target.value.replace(/\D/g, '').slice(0, 8))}
                            placeholder="Current PIN"
                            className="form-input tracking-[0.3em]"
                          />
                        </FormField>
                      </div>
                      <Button type="submit" variant="dangerOutline" loading={pinBusy === 'disable'} icon={<ShieldCheck size={15} />}>
                        Disable Lock
                      </Button>
                    </div>
                  </form>
                )}

                <InlineNotice tone="warning" title="Remember your PIN">
                  The PIN is stored only as a salted scrypt hash on this computer. If you forget it, the workspace can only
                  be recovered by restoring a backup from before the PIN was set.
                </InlineNotice>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={restoreConfirm}
        title="Restore database from backup?"
        message={
          <>
            This replaces <strong>all current data</strong> — advocates, companies, invoices, expenses, settings and audit
            history — with the contents of the backup file you select.{' '}
            {webPreview
              ? 'A safety copy of the current browser data is saved in this browser’s localStorage first.'
              : 'A safety copy of the current database is saved in the data folder first.'}{' '}
            This action cannot be undone from within the app.
          </>
        }
        confirmLabel="Choose Backup & Restore"
        cancelLabel="Cancel"
        tone="danger"
        busy={dataBusy === 'restore'}
        onConfirm={() => void handleRestore()}
        onCancel={() => setRestoreConfirm(false)}
      />
    </div>
  )
}

function SectionActions({
  dirty,
  saving,
  onReset,
}: {
  dirty: boolean
  saving: boolean
  onReset: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
      {dirty && <span className="mr-auto text-xs font-medium text-amber-700">You have unsaved changes.</span>}
      <Button variant="secondary" onClick={onReset} disabled={!dirty || saving}>
        Reset
      </Button>
      <Button type="submit" loading={saving} disabled={!dirty} icon={<Save size={16} />}>
        Save Changes
      </Button>
    </div>
  )
}

export function SettingsHint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-slate-500">{children}</p>
}
