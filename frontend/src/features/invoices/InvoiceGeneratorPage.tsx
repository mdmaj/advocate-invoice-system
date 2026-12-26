import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import type {
  Advocate,
  AppSettings,
  Company,
  Invoice,
  InvoiceItemInput,
  InvoiceMetadata,
  InvoicePayload,
  ItemFieldKey,
  InvoiceTemplate,
  ServicePreset,
  TaxMode,
  TemplateConfig,
} from '@advocatedesk/shared'
import { advocateService } from '../../services/advocateService'
import { companyService } from '../../services/companyService'
import { invoiceService } from '../../services/invoiceService'
import { settingsService } from '../../services/settingsService'
import { errorMessage } from '../../services/api'
import {
  ITEM_FIELD_META,
  computeInvoiceTotals,
  computeItemAmount,
  documentTypeForTemplate,
  documentTypeLabel,
} from '@advocatedesk/shared'
import { useNavigation } from '../../components/layout/navigation'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { ErrorState, FormField, InlineNotice, LoadingState } from '../../components/ui/Feedback'
import { useToast } from '../../components/ui/Toast'
import { formatCurrency, formatDateIN, numberToWordsINR, todayIso } from '../../utils/format'
import { buildDraftView } from './invoiceView'
import { InvoiceDocument } from './templates/InvoiceDocument'

const NUMERIC_EXTRA_FIELDS = new Set(['stampDuty', 'payoutGrid', 'campCharges', 'miscExpenses', 'courtFee'])

const previewEditChipClass =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800'

interface ItemDraft {
  key: string
  borrowerName: string
  loanNumber: string
  caseNumber: string
  orderDate: string
  location: string
  description: string
  quantity: string
  rate: string
  extraFields: Record<string, string>
}

function toNumber(value: string | number | undefined, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback
  if (typeof value !== 'string' || value.trim() === '') return fallback
  const parsed = Number(value.replace(/,/g, ''))
  return Number.isFinite(parsed) ? parsed : fallback
}

function emptyExtraFields(): Record<string, string> {
  return {
    dateType: '',
    product: '',
    serviceType: '',
    stampDuty: '',
    payoutGrid: '',
    campCharges: '',
    miscExpenses: '',
    courtFee: '',
    region: '',
    branch: '',
  }
}

let rowCounter = 0
function makeBlankItem(config: TemplateConfig): ItemDraft {
  rowCounter += 1
  return {
    key: `row-${Date.now()}-${rowCounter}`,
    borrowerName: '',
    loanNumber: '',
    caseNumber: '',
    orderDate: '',
    location: '',
    description: config.defaultDescription ?? '',
    quantity: String(config.defaultQuantity || 1),
    rate: config.defaultRate ? String(config.defaultRate) : '',
    extraFields: emptyExtraFields(),
  }
}

function makePresetItem(config: TemplateConfig, preset: ServicePreset): ItemDraft {
  const base = makeBlankItem(config)
  const extra = { ...base.extraFields }
  for (const [key, value] of Object.entries(preset.extraFields ?? {})) {
    if (key in extra) extra[key] = String(value)
  }
  return {
    ...base,
    description: preset.description,
    rate: String(preset.defaultRate ?? config.defaultRate ?? 0),
    extraFields: extra,
  }
}

function isPristineBlank(item: ItemDraft, config: TemplateConfig): boolean {
  const reference = makeBlankItem(config)
  const normalize = (draft: ItemDraft) => JSON.stringify({ ...draft, key: '' })
  return normalize(item) === normalize(reference)
}

function itemFromInvoice(item: Invoice['items'][number]): ItemDraft {
  rowCounter += 1
  const extra = emptyExtraFields()
  for (const [key, value] of Object.entries(item.extraFields ?? {})) {
    extra[key] = value === undefined || value === null ? '' : String(value)
  }
  return {
    key: `row-${Date.now()}-${rowCounter}`,
    borrowerName: item.borrowerName ?? '',
    loanNumber: item.loanNumber ?? '',
    caseNumber: item.caseNumber ?? '',
    orderDate: (item.orderDate ?? '').slice(0, 10),
    location: item.location ?? '',
    description: item.description ?? '',
    quantity: String(item.quantity ?? 1),
    rate: String(item.rate ?? 0),
    extraFields: extra,
  }
}

function toExtraPayload(item: ItemDraft, config: TemplateConfig): Record<string, string | number> {
  const extra: Record<string, string | number> = {}
  for (const field of config.itemFields) {
    if (field === 'payoutGrid') continue
    if (NUMERIC_EXTRA_FIELDS.has(field)) {
      const numeric = toNumber(item.extraFields[field], 0)
      if (numeric > 0) extra[field] = numeric
    } else {
      const text = (item.extraFields[field] ?? '').trim()
      if (text) extra[field] = text
    }
  }
  if (config.format === 'home-credit') {
    extra.payoutGrid = Math.max(0, toNumber(item.rate, 0))
  }
  return extra
}

function itemsToPayload(items: ItemDraft[], config: TemplateConfig): InvoiceItemInput[] {
  return items.map((item, index) => ({
    position: index + 1,
    borrowerName: item.borrowerName.trim() || undefined,
    loanNumber: item.loanNumber.trim() || undefined,
    caseNumber: item.caseNumber.trim() || undefined,
    orderDate: item.orderDate ? item.orderDate.slice(0, 10) : undefined,
    location: item.location.trim() || undefined,
    description: item.description.trim(),
    quantity: Math.max(0, toNumber(item.quantity, 1)),
    rate: Math.max(0, toNumber(item.rate, 0)),
    extraFields: toExtraPayload(item, config),
  }))
}

export default function InvoiceGeneratorPage({
  invoiceId,
  prefill,
}: {
  invoiceId?: number
  prefill?: { advocateId?: number; companyId?: number }
}) {
  const navigation = useNavigation()
  const toast = useToast()
  const editingId = invoiceId ?? null

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [advocates, setAdvocates] = useState<Advocate[]>([])
  const [existing, setExisting] = useState<Invoice | null>(null)
  const [companies, setCompanies] = useState<Company[]>([])
  const [companiesLoading, setCompaniesLoading] = useState(false)

  const [advocateId, setAdvocateId] = useState<number | null>(prefill?.advocateId ?? null)
  const [companyId, setCompanyId] = useState<number | null>(prefill?.companyId ?? null)
  const [templateId, setTemplateId] = useState<number | null>(null)

  const [invoiceDate, setInvoiceDate] = useState(todayIso())
  const [numberMode, setNumberMode] = useState<'auto' | 'manual'>('auto')
  const [manualNumber, setManualNumber] = useState('')
  const [nextNumber, setNextNumber] = useState<string | null>(null)
  const [nextNumberLoading, setNextNumberLoading] = useState(false)

  const [billingPeriod, setBillingPeriod] = useState('')
  const [referenceNumber, setReferenceNumber] = useState('')
  const [notes, setNotes] = useState('')
  const [taxMode, setTaxMode] = useState<TaxMode>('none')
  const [taxRate, setTaxRate] = useState('0')

  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [rcmStatus, setRcmStatus] = useState('')
  const [serviceTaxNo, setServiceTaxNo] = useState('')
  const [sacCode, setSacCode] = useState('')
  const [gstNumber, setGstNumber] = useState('')
  const [reverseCharge, setReverseCharge] = useState('')
  const [identityConfirmed, setIdentityConfirmed] = useState(false)

  const [items, setItems] = useState<ItemDraft[]>([])
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState<'draft' | 'finalize' | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const manualTouched = useRef(false)
  const partySectionRef = useRef<HTMLElement | null>(null)
  const detailsSectionRef = useRef<HTMLElement | null>(null)
  const entriesSectionRef = useRef<HTMLElement | null>(null)

  // ---------- Initial load ----------
  useEffect(() => {
    let cancelled = false
    async function init() {
      setLoading(true)
      setLoadError(null)
      try {
        const [settingsData, advocateList, invoiceData] = await Promise.all([
          settingsService.get(),
          advocateService.list(),
          editingId ? invoiceService.get(editingId) : Promise.resolve(null),
        ])
        if (cancelled) return
        setSettings(settingsData)
        setAdvocates(advocateList)

        if (invoiceData) {
          setExisting(invoiceData)
          setAdvocateId(invoiceData.advocateId)
          setCompanyId(invoiceData.companyId)
          setTemplateId(invoiceData.templateId)
          setInvoiceDate(invoiceData.invoiceDate)
          setBillingPeriod(invoiceData.billingPeriod)
          setReferenceNumber(invoiceData.referenceNumber)
          setNotes(invoiceData.notes)
          const meta = invoiceData.metadata ?? {}
          const config = invoiceData.templateConfiguration
          const mode: TaxMode = meta.taxMode ?? config.defaultTaxMode ?? 'none'
          setTaxMode(mode)
          setTaxRate(String(meta.taxRate ?? (mode === 'none' ? 0 : 18)))
          setSubject(meta.subject ?? '')
          setBody(meta.body ?? '')
          setRcmStatus(meta.rcmStatus ?? '')
          setServiceTaxNo(meta.serviceTaxNo ?? '')
          setSacCode(meta.sacCode ?? '')
          setGstNumber(meta.gstNumber ?? '')
          setReverseCharge(meta.reverseCharge ?? '')
          setIdentityConfirmed(Boolean(meta.identityConflictConfirmed))
          setNumberMode('auto')
          setItems(invoiceData.items.map(itemFromInvoice))
        } else {
          setTaxMode(settingsData.invoice.defaultTaxMode)
          setTaxRate(String(settingsData.invoice.defaultTaxRate))
          setNotes(settingsData.invoice.defaultNotes ?? '')
        }
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void init()
    return () => {
      cancelled = true
    }
  }, [editingId])

  // ---------- Companies for selected advocate ----------
  useEffect(() => {
    let cancelled = false
    if (!advocateId) {
      setCompanies([])
      setCompaniesLoading(false)
      return
    }
    setCompaniesLoading(true)
    companyService
      .listByAdvocate(advocateId)
      .then((list) => {
        if (cancelled) return
        const filtered = list.filter(
          (company) =>
            company.status === 'active' || (editingId !== null && existing?.companyId === company.id),
        )
        setCompanies(filtered)
      })
      .catch((err) => {
        if (!cancelled) toast.error(errorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setCompaniesLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advocateId, editingId, existing?.companyId])

  const templates = useMemo<InvoiceTemplate[]>(() => {
    const company = companies.find((item) => item.id === companyId)
    return company?.templates ?? []
  }, [companies, companyId])

  const template = useMemo<InvoiceTemplate | null>(
    () => templates.find((item) => item.id === templateId) ?? null,
    [templates, templateId],
  )
  const config: TemplateConfig | null = template?.templateConfiguration ?? null

  // Pick the default template when a company is prefilled/selected and none is chosen yet.
  useEffect(() => {
    if (!companyId || templates.length === 0) return
    if (templateId && templates.some((item) => item.id === templateId)) return
    const preferred = templates.find((item) => item.isDefault) ?? templates[0]
    setTemplateId(preferred.id)
    setItems((current) => (current.length === 0 ? [makeBlankItem(preferred.templateConfiguration)] : current))
  }, [companyId, templates, templateId])

  // ---------- Next number preview ----------
  const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)
  useEffect(() => {
    let cancelled = false
    if (!advocateId || !companyId || !isIsoDate || numberMode !== 'auto' || editingId) {
      if (!editingId) setNextNumber(null)
      return
    }
    setNextNumberLoading(true)
    invoiceService
      .nextNumber({ advocateId, companyId, invoiceDate })
      .then((result) => {
        if (!cancelled) {
          setNextNumber(result.invoiceNumber)
          if (!manualTouched.current) setManualNumber((current) => (current.trim() ? current : result.invoiceNumber))
        }
      })
      .catch(() => {
        if (!cancelled) setNextNumber(null)
      })
      .finally(() => {
        if (!cancelled) setNextNumberLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [advocateId, companyId, invoiceDate, isIsoDate, numberMode, editingId])

  // ---------- Derived data ----------
  const availableAdvocates = useMemo(() => {
    if (editingId !== null && existing) {
      const list = advocates.filter((adv) => adv.status === 'active' || adv.id === existing.advocateId)
      return list
    }
    return advocates.filter((adv) => adv.status === 'active')
  }, [advocates, editingId, existing])

  const selectedAdvocate = advocates.find((adv) => adv.id === advocateId) ?? null
  const selectedCompany = companies.find((company) => company.id === companyId) ?? null

  const payloadItems = useMemo<InvoiceItemInput[]>(
    () => (config ? itemsToPayload(items, config) : []),
    [items, config],
  )

  const totals = useMemo(() => {
    if (!config) return null
    return computeInvoiceTotals(
      config,
      payloadItems.map((item) => ({
        quantity: Number(item.quantity ?? 0),
        rate: Number(item.rate ?? 0),
        extraFields: item.extraFields ?? {},
      })),
      { taxMode, taxRate: taxMode === 'none' ? 0 : Math.max(0, toNumber(taxRate, 0)) },
    )
  }, [config, payloadItems, taxMode, taxRate])

  const manualEntryEnabled = settings?.numbering.manualEntryEnabled ?? false

  const buildMetadata = useCallback((): InvoiceMetadata => {
    const metadata: InvoiceMetadata = {
      taxMode,
      taxRate: taxMode === 'none' ? 0 : Math.max(0, toNumber(taxRate, 0)),
    }
    if (config?.format === 'home-credit') {
      if (subject.trim()) metadata.subject = subject.trim()
      if (body.trim()) metadata.body = body.trim()
      if (rcmStatus.trim()) metadata.rcmStatus = rcmStatus.trim()
      if (serviceTaxNo.trim()) metadata.serviceTaxNo = serviceTaxNo.trim()
      if (sacCode.trim()) metadata.sacCode = sacCode.trim()
      if (gstNumber.trim()) metadata.gstNumber = gstNumber.trim()
    }
    if (config?.format === 'indusind') {
      if (serviceTaxNo.trim()) metadata.serviceTaxNo = serviceTaxNo.trim()
      if (sacCode.trim()) metadata.sacCode = sacCode.trim()
      if (gstNumber.trim()) metadata.gstNumber = gstNumber.trim()
      if (reverseCharge.trim()) metadata.reverseCharge = reverseCharge.trim()
    }
    if (config?.identityConflict) {
      metadata.identityConflictConfirmed = identityConfirmed
    }
    return metadata
  }, [
    taxMode,
    taxRate,
    config,
    subject,
    body,
    rcmStatus,
    serviceTaxNo,
    sacCode,
    gstNumber,
    reverseCharge,
    identityConfirmed,
  ])

  const draftView = useMemo(() => {
    if (!selectedAdvocate || !selectedCompany || !template || !settings || !config) return null
    const payload: InvoicePayload = {
      advocateId: selectedAdvocate.id,
      companyId: selectedCompany.id,
      templateId: template.id,
      invoiceNumber:
        numberMode === 'manual'
          ? manualNumber.trim() || '(manual number)'
          : editingId && existing
            ? existing.invoiceNumber
            : nextNumber ?? '(auto-generated on save)',
      autoNumber: numberMode === 'auto',
      invoiceDate: invoiceDate || todayIso(),
      billingPeriod: billingPeriod.trim() || undefined,
      referenceNumber: referenceNumber.trim() || undefined,
      notes: notes.trim() || undefined,
      metadata: buildMetadata(),
      items: payloadItems,
    }
    return buildDraftView({
      payload,
      advocate: selectedAdvocate,
      company: selectedCompany,
      template,
      bank: settings.bank,
      paymentTerms: settings.invoice.defaultPaymentTerms,
      footer: settings.invoice.defaultFooter,
    })
  }, [
    selectedAdvocate,
    selectedCompany,
    template,
    settings,
    config,
    numberMode,
    manualNumber,
    editingId,
    existing,
    nextNumber,
    invoiceDate,
    billingPeriod,
    referenceNumber,
    notes,
    buildMetadata,
    payloadItems,
  ])

  // ---------- Field handlers ----------
  function updateItem(key: string, patch: Partial<ItemDraft>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))
  }

  function updateExtra(key: string, field: string, value: string) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, extraFields: { ...item.extraFields, [field]: value } } : item)),
    )
  }

  function addBlankItem() {
    if (!config) return
    setItems((current) => [...current, makeBlankItem(config)])
  }

  function addPresetItem(preset: ServicePreset) {
    if (!config) return
    setItems((current) => {
      if (current.length === 1 && isPristineBlank(current[0], config)) {
        return [makePresetItem(config, preset)]
      }
      return [...current, makePresetItem(config, preset)]
    })
  }

  function removeItem(key: string) {
    setItems((current) => current.filter((item) => item.key !== key))
  }

  function resetForTemplate(next: InvoiceTemplate | null) {
    setTemplateId(next?.id ?? null)
    setItems(next ? [makeBlankItem(next.templateConfiguration)] : [])
    setIdentityConfirmed(false)
    const nextConfig = next?.templateConfiguration
    if (nextConfig) {
      const nextMode: TaxMode = nextConfig.defaultTaxMode ?? 'none'
      setTaxMode(nextMode)
      if (nextMode === 'none') setTaxRate('0')
      else setTaxRate((current) => (toNumber(current, 0) > 0 ? current : '18'))
    }
  }

  function handleAdvocateChange(value: string) {
    const id = value ? Number(value) : null
    setAdvocateId(id)
    setCompanyId(null)
    setTemplateId(null)
    setItems([])
    setIdentityConfirmed(false)
    setFormError(null)
  }

  function handleCompanyChange(value: string) {
    const id = value ? Number(value) : null
    setCompanyId(id)
    setFormError(null)
    if (!id) {
      setTemplateId(null)
      setItems([])
      return
    }
    const company = companies.find((item) => item.id === id)
    const preferred = company?.templates.find((item) => item.isDefault) ?? company?.templates[0] ?? null
    resetForTemplate(preferred)
  }

  function handleTemplateChange(value: string) {
    const id = value ? Number(value) : null
    const next = templates.find((item) => item.id === id) ?? null
    resetForTemplate(next)
  }

  function handleTaxModeChange(value: TaxMode) {
    setTaxMode(value)
    if (value !== 'none' && toNumber(taxRate, 0) === 0) setTaxRate('18')
  }

  // ---------- Validation & save ----------
  function validate(): string | null {
    if (!advocateId) return 'Select an advocate first.'
    if (!selectedAdvocate) return 'Selected advocate was not found.'
    if (!companyId) return 'Select the company or bank to bill.'
    if (!selectedCompany) return 'Selected company was not found. Please wait for the list to load and try again.'
    if (!template || !config) return 'Select the invoice template.'
    if (!isIsoDate) return 'Choose a valid invoice date.'
    if (numberMode === 'manual') {
      if (!manualEntryEnabled) return 'Manual invoice number entry is disabled in Settings → Numbering.'
      const manual = manualNumber.trim()
      if (!manual) return 'Enter an invoice number or switch back to automatic numbering.'
      if (manual.length > 60) return 'Invoice number cannot be longer than 60 characters.'
      if (!/^[A-Za-z0-9][A-Za-z0-9/\-_. ]*$/.test(manual)) {
        return 'Invoice number may only contain letters, numbers, spaces, /, -, _ and .'
      }
    }
    if (config.requiresBillingPeriod && !billingPeriod.trim()) {
      return 'Billing period is required for this template (for example: November 2026).'
    }
    if (config.identityConflict && !identityConfirmed) {
      return 'Confirm the advocate identity for this Aditya Birla invoice before saving.'
    }
    if (taxMode !== 'none') {
      const rate = toNumber(taxRate, -1)
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) return 'Enter a valid tax rate between 0 and 100.'
    }
    if (items.length === 0) return 'Add at least one invoice entry.'
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index]
      if (!item.description.trim()) return `Entry ${index + 1}: description is required.`
      if (toNumber(item.quantity, -1) < 0) return `Entry ${index + 1}: quantity cannot be negative.`
      if (item.rate.trim() !== '' && toNumber(item.rate, -1) < 0) return `Entry ${index + 1}: rate cannot be negative.`
      for (const field of config.itemFields) {
        if (NUMERIC_EXTRA_FIELDS.has(field) && field !== 'payoutGrid') {
          const raw = item.extraFields[field]
          if (raw && toNumber(raw, -1) < 0) return `Entry ${index + 1}: ${ITEM_FIELD_META[field].label} cannot be negative.`
        }
      }
    }
    return null
  }

  function buildPayload(): InvoicePayload | null {
    if (!advocateId || !companyId || !template || !config) return null
    const invoiceNumberValue =
      numberMode === 'manual'
        ? manualNumber.trim()
        : editingId && existing
          ? existing.invoiceNumber
          : ''
    return {
      advocateId,
      companyId,
      templateId: template.id,
      invoiceNumber: invoiceNumberValue,
      autoNumber: numberMode === 'auto',
      invoiceDate,
      billingPeriod: billingPeriod.trim() || undefined,
      referenceNumber: referenceNumber.trim() || undefined,
      notes: notes.trim() || undefined,
      metadata: buildMetadata(),
      items: payloadItems,
    }
  }

  async function handleSave(mode: 'draft' | 'finalize') {
    setFormError(null)
    const validationError = validate()
    if (validationError) {
      setFormError(validationError)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const payload = buildPayload()
    if (!payload) return
    setSaving(mode)
    try {
      const saved = editingId ? await invoiceService.update(editingId, payload) : await invoiceService.create(payload)
      let result = saved
      const shouldFinalize = mode === 'finalize' && (!editingId || existing?.documentStatus === 'draft')
      if (shouldFinalize) {
        result = await invoiceService.finalize(saved.id)
        toast.success(`Invoice ${result.invoiceNumber} saved and finalized.`)
      } else {
        toast.success(editingId ? `Invoice ${result.invoiceNumber} updated.` : `Draft ${result.invoiceNumber} saved.`)
      }
      navigation.bumpDataVersion()
      navigation.navigate({ name: 'invoice-preview', invoiceId: result.id }, { replace: true })
    } catch (err) {
      setFormError(errorMessage(err))
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setSaving(null)
    }
  }

  function openPreview() {
    setFormError(null)
    if (!template || !config) {
      setFormError('Select an advocate, company and template to preview the invoice.')
      return
    }
    if (config.requiresBillingPeriod && !billingPeriod.trim()) {
      setFormError('Enter the billing period before previewing this invoice.')
      return
    }
    setPreviewOpen(true)
  }

  function editFromPreview(section: 'party' | 'details' | 'entries') {
    setPreviewOpen(false)
    const targets: Record<typeof section, HTMLElement | null> = {
      party: partySectionRef.current,
      details: detailsSectionRef.current,
      entries: entriesSectionRef.current,
    }
    const target = targets[section]
    window.setTimeout(() => {
      if (!target) {
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      const field = target.querySelector<HTMLElement>(
        'input:not([disabled]):not([type="checkbox"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
      )
      field?.focus({ preventScroll: true })
    }, 50)
  }

  function saveFromPreview(mode: 'draft' | 'finalize') {
    setPreviewOpen(false)
    void handleSave(mode)
  }

  // ---------- Render ----------
  if (loading) return <LoadingState label="Preparing invoice generator…" />
  if (loadError) return <ErrorState message={loadError} onRetry={() => window.location.reload()} />
  if (editingId && existing && existing.documentStatus === 'cancelled') {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => navigation.goBack()}
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft size={16} /> Back
        </button>
        <InlineNotice tone="warning" title="This invoice can no longer be edited">
          Invoice {existing.invoiceNumber} is cancelled. Cancelled documents are kept for audit purposes and are protected
          from changes. Open the invoice to view it, or duplicate it to create a new editable draft.
        </InlineNotice>
        <div>
          <Button onClick={() => navigation.navigate({ name: 'invoice-preview', invoiceId: existing.id }, { replace: true })}>
            Open Invoice
          </Button>
        </div>
      </div>
    )
  }

  const isEditing = Boolean(editingId && existing)
  const isFinalizedEdit = Boolean(editingId && existing && existing.documentStatus === 'finalized')
  const needsBillingPeriod = Boolean(config?.requiresBillingPeriod)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 items-start gap-2 sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={() => navigation.goBack()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-semibold text-slate-600 transition hover:text-slate-900 sm:gap-2"
          >
            <ArrowLeft size={16} /> Back
          </button>
          <span className="shrink-0 text-slate-300">/</span>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold text-slate-900 sm:text-xl" title={
              isFinalizedEdit
                ? `Edit Invoice ${existing?.invoiceNumber ?? ''}`
                : isEditing
                  ? `Edit Draft ${existing?.invoiceNumber ?? ''}`
                  : 'New Invoice'
            }>
              {isFinalizedEdit
                ? `Edit Invoice ${existing?.invoiceNumber}`
                : isEditing
                  ? `Edit Draft ${existing?.invoiceNumber}`
                  : 'New Invoice'}
            </h1>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              {isFinalizedEdit
                ? 'Revise the finalized invoice. Changes are recorded in the audit history and totals are recalculated.'
                : isEditing
                  ? 'Update the draft, preview it, then save or finalize.'
                  : 'Select an advocate, company and template, then enter the invoice entries.'}
            </p>
          </div>
        </div>
        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <Button className="w-full sm:w-auto" variant="secondary" onClick={openPreview} icon={<Eye size={16} />}>
            Preview
          </Button>
          <Button
            className="w-full sm:w-auto"
            variant={isFinalizedEdit ? 'primary' : 'secondary'}
            loading={saving === 'draft'}
            disabled={saving !== null}
            onClick={() => void handleSave('draft')}
            icon={<Save size={16} />}
          >
            {isEditing ? 'Save Changes' : 'Save Draft'}
          </Button>
          {!isFinalizedEdit && (
            <Button
              className="w-full sm:w-auto"
              loading={saving === 'finalize'}
              disabled={saving !== null}
              onClick={() => void handleSave('finalize')}
              icon={<CheckCircle2 size={16} />}
            >
              Save &amp; Finalize
            </Button>
          )}
        </div>
      </div>

      {formError && (
        <div role="alert">
          <InlineNotice tone="danger" title="Please review the invoice">
            {formError}
          </InlineNotice>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          {/* Step 1: Advocate & Company */}
          <section ref={partySectionRef} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#172746] text-xs font-bold text-white">1</span>
              <h2 className="font-bold text-slate-900">Advocate &amp; Company</h2>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Advocate" required hint="Only active advocates are listed.">
                <select
                  value={advocateId ? String(advocateId) : ''}
                  onChange={(event) => handleAdvocateChange(event.target.value)}
                  className="form-input bg-white"
                >
                  <option value="">Select advocate…</option>
                  {availableAdvocates.map((advocate) => (
                    <option key={advocate.id} value={String(advocate.id)}>
                      {advocate.name}
                      {advocate.status === 'inactive' ? ' (inactive)' : ''}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField
                label="Company / Bank"
                required
                hint={
                  advocateId
                    ? companiesLoading
                      ? 'Loading associated companies…'
                      : selectedAdvocate
                        ? `Associated with ${selectedAdvocate.name}`
                        : undefined
                    : 'Select an advocate first'
                }
              >
                <select
                  value={companyId ? String(companyId) : ''}
                  onChange={(event) => handleCompanyChange(event.target.value)}
                  disabled={!advocateId || companiesLoading}
                  className="form-input bg-white disabled:bg-slate-50 disabled:text-slate-400"
                >
                  <option value="">{companiesLoading ? 'Loading…' : 'Select company…'}</option>
                  {companies.map((company) => (
                    <option key={company.id} value={String(company.id)}>
                      {company.shortName} — {company.name}
                      {company.status === 'inactive' ? ' (inactive)' : ''}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>

            {advocateId && !companiesLoading && companies.length === 0 && (
              <div className="mt-4">
                <InlineNotice tone="warning">
                  {selectedAdvocate?.name} has no active companies associated. Link one from Banks &amp; Companies first.
                </InlineNotice>
              </div>
            )}

            {selectedCompany && (
              <div className="mt-4 rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
                <p className="font-semibold text-slate-800">{selectedCompany.name}</p>
                {selectedCompany.address && <p className="mt-1">{selectedCompany.address}</p>}
                <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {selectedCompany.gstin && <span>GSTIN / Reg. No.: {selectedCompany.gstin}</span>}
                  {selectedCompany.category && <span>Category: {selectedCompany.category}</span>}
                </p>
              </div>
            )}

            {selectedCompany && templates.length > 0 && (
              <div className="mt-4 space-y-4">
                {templates.length > 1 ? (
                  <FormField
                    label="Invoice Type / Template"
                    required
                    hint="Choose Tax Invoice or Reimbursement Invoice. Changing the template resets the entries below."
                  >
                    <select
                      value={templateId ? String(templateId) : ''}
                      onChange={(event) => handleTemplateChange(event.target.value)}
                      className="form-input bg-white"
                    >
                      {templates.map((item) => (
                        <option key={item.id} value={String(item.id)}>
                          {item.templateName}
                          {item.isDefault ? ' (default)' : ''}
                        </option>
                      ))}
                    </select>
                  </FormField>
                ) : (
                  <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-600">Company-specific template</p>
                      {config && (
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                          {documentTypeLabel(documentTypeForTemplate(config))}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-900">{template?.templateName}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{config?.description}</p>
                  </div>
                )}

                {config && (config.requiresBillingPeriod || config.identityConflict || (config.notes && config.notes.length > 0)) && (
                  <div className="space-y-3">
                    {config.requiresBillingPeriod && (
                      <InlineNotice tone="info" title="Billing period required">
                        This template prints a letter and Annexure A. Enter the billing period (for example “November 2026”)
                        so it appears on the letter and annexure.
                      </InlineNotice>
                    )}
                    {config.identityConflict && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                        <div className="flex items-start gap-3">
                          <ShieldAlert size={20} className="mt-0.5 shrink-0 text-rose-600" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-rose-900">Advocate identity conflict — confirmation required</p>
                            <p className="mt-1 text-xs leading-relaxed text-rose-800">{config.identityConflict.message}</p>
                            <p className="mt-2 text-xs font-medium text-rose-900">
                              This invoice will be issued in the name of:{' '}
                              <strong>{selectedAdvocate?.name ?? '—'}</strong> {selectedAdvocate?.qualification ? `(${selectedAdvocate.qualification})` : ''}
                            </p>
                            <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-lg bg-white/70 p-3 text-sm text-rose-900">
                              <input
                                type="checkbox"
                                checked={identityConfirmed}
                                onChange={(event) => setIdentityConfirmed(event.target.checked)}
                                className="mt-0.5 h-4 w-4 accent-rose-600"
                              />
                              <span>
                                I confirm that <strong>{selectedAdvocate?.name ?? 'the selected advocate'}</strong> is the correct
                                advocate identity for this invoice, despite the source stationery conflict.
                              </span>
                            </label>
                          </div>
                        </div>
                      </div>
                    )}
                    {config.notes && config.notes.length > 0 && (
                      <ul className="list-disc space-y-1 rounded-xl bg-slate-50 px-5 py-3 text-xs leading-relaxed text-slate-600">
                        {config.notes.map((note) => (
                          <li key={note}>{note}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Step 2: Invoice Details */}
          <section ref={detailsSectionRef} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#172746] text-xs font-bold text-white">2</span>
              <h2 className="font-bold text-slate-900">Invoice Details</h2>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <FormField label="Invoice Date" required>
                <input
                  type="date"
                  value={invoiceDate}
                  onChange={(event) => setInvoiceDate(event.target.value)}
                  className="form-input"
                />
              </FormField>

              <FormField
                label="Invoice Number"
                required
                hint={
                  numberMode === 'auto'
                    ? isEditing
                      ? 'The existing invoice number is retained when editing an invoice.'
                      : 'Generated automatically when you save, using the numbering pattern from Settings.'
                    : 'Manual invoice numbers must be unique and may contain letters, numbers, spaces, /, -, _ and .'
                }
              >
                <div className="space-y-2">
                  {isEditing && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                      {existing?.invoiceNumber}
                    </div>
                  )}
                  {(!isEditing || manualEntryEnabled) && (
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setNumberMode('auto')
                          manualTouched.current = false
                        }}
                        className={`rounded-md px-3 py-1.5 font-semibold transition ${
                          numberMode === 'auto' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                        }`}
                      >
                        {isEditing ? 'Keep existing number' : 'Automatic'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setNumberMode('manual')
                          if (!manualNumber.trim()) {
                            if (isEditing && existing) setManualNumber(existing.invoiceNumber)
                            else if (nextNumber) setManualNumber(nextNumber)
                          }
                        }}
                        className={`rounded-md px-3 py-1.5 font-semibold transition ${
                          numberMode === 'manual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                        }`}
                      >
                        Manual entry
                      </button>
                    </div>
                  )}
                  {!manualEntryEnabled && !isEditing && (
                    <p className="text-[11px] leading-relaxed text-slate-400">
                      Manual invoice number entry is disabled. Enable it in Settings → Numbering if required.
                    </p>
                  )}
                  {numberMode === 'auto' && !isEditing && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                      {nextNumberLoading ? (
                        <span className="inline-flex items-center gap-2 font-normal text-emerald-700">
                          <Loader2 size={14} className="animate-spin" /> Calculating next number…
                        </span>
                      ) : nextNumber ? (
                        <>Next number: {nextNumber}</>
                      ) : advocateId && companyId && isIsoDate ? (
                        <span className="font-normal text-emerald-700">Preview unavailable — a number will be generated on save.</span>
                      ) : (
                        <span className="font-normal text-emerald-700">Select an advocate and company to preview the next number.</span>
                      )}
                    </div>
                  )}
                  {numberMode === 'manual' && (
                    <input
                      value={manualNumber}
                      onChange={(event) => {
                        manualTouched.current = true
                        setManualNumber(event.target.value)
                      }}
                      placeholder="e.g. NM/OCT/02/2026"
                      className="form-input"
                      aria-label="Manual invoice number"
                    />
                  )}
                </div>
              </FormField>

              <FormField
                label="Billing Period"
                required={needsBillingPeriod}
                hint={needsBillingPeriod ? 'Required for this template, e.g. “November 2026”.' : 'Optional, e.g. “October 2026” or “Sep’26”.'}
              >
                <input
                  value={billingPeriod}
                  onChange={(event) => setBillingPeriod(event.target.value)}
                  placeholder="e.g. November 2026"
                  className="form-input"
                />
              </FormField>

              <FormField label="Reference Number / Order Reference" hint="Optional. Printed on the invoice when provided.">
                <input
                  value={referenceNumber}
                  onChange={(event) => setReferenceNumber(event.target.value)}
                  placeholder="e.g. PO / email reference"
                  className="form-input"
                />
              </FormField>

              <FormField label="Tax Treatment" required>
                <select
                  value={taxMode}
                  onChange={(event) => handleTaxModeChange(event.target.value as TaxMode)}
                  className="form-input bg-white"
                >
                  <option value="none">No tax (GST not applicable / NA)</option>
                  <option value="cgst_sgst">GST — CGST + SGST (intra-state)</option>
                  <option value="igst">GST — IGST (inter-state)</option>
                </select>
              </FormField>

              <FormField label="Tax Rate (%)" hint="Applied to the subtotal. Disabled when tax treatment is ‘No tax’.">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={taxMode === 'none' ? '0' : taxRate}
                  disabled={taxMode === 'none'}
                  onChange={(event) => setTaxRate(event.target.value)}
                  className="form-input disabled:bg-slate-50 disabled:text-slate-400"
                />
              </FormField>

              <div className="md:col-span-2">
                <FormField label="Notes" hint="Optional. Printed in the notes area of the invoice.">
                  <textarea
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    rows={2}
                    placeholder="Notes to appear on the invoice"
                    className="form-input resize-none"
                  />
                </FormField>
              </div>
            </div>

            {config?.format === 'home-credit' && (
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Home Credit letter details</p>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <FormField label="Subject" hint="Defaults to “Legal bill claiming for the period …”">
                    <input
                      value={subject}
                      onChange={(event) => setSubject(event.target.value)}
                      placeholder="e.g. Legal bill claiming for the period November 2026"
                      className="form-input"
                    />
                  </FormField>
                  <FormField label="RCM Status">
                    <input value={rcmStatus} onChange={(event) => setRcmStatus(event.target.value)} placeholder="NA" className="form-input" />
                  </FormField>
                  <FormField label="Service Tax No.">
                    <input value={serviceTaxNo} onChange={(event) => setServiceTaxNo(event.target.value)} placeholder="NA" className="form-input" />
                  </FormField>
                  <FormField label="SAC Code">
                    <input value={sacCode} onChange={(event) => setSacCode(event.target.value)} placeholder="Optional" className="form-input" />
                  </FormField>
                  <FormField label="GST Number" hint="Defaults to the company GSTIN when blank.">
                    <input value={gstNumber} onChange={(event) => setGstNumber(event.target.value)} placeholder={selectedCompany?.gstin || 'Optional'} className="form-input uppercase" />
                  </FormField>
                  <div className="md:col-span-1">
                    <FormField label="Letter Body">
                      <textarea
                        value={body}
                        onChange={(event) => setBody(event.target.value)}
                        rows={3}
                        placeholder="Defaults to the standard legal bill covering text."
                        className="form-input resize-none"
                      />
                    </FormField>
                  </div>
                </div>
              </div>
            )}

            {config?.format === 'indusind' && (
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">IndusInd vendor / GST details</p>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <FormField label="Vendor GST No." hint="Printed in the vendor box. Use NA if not registered.">
                    <input value={gstNumber} onChange={(event) => setGstNumber(event.target.value)} placeholder="NA" className="form-input uppercase" />
                  </FormField>
                  <FormField label="Service Tax No.">
                    <input value={serviceTaxNo} onChange={(event) => setServiceTaxNo(event.target.value)} placeholder="NA" className="form-input" />
                  </FormField>
                  <FormField label="SAC Code">
                    <input value={sacCode} onChange={(event) => setSacCode(event.target.value)} placeholder="NA" className="form-input" />
                  </FormField>
                  <FormField label="Reverse Charge">
                    <input value={reverseCharge} onChange={(event) => setReverseCharge(event.target.value)} placeholder="Optional, e.g. No" className="form-input" />
                  </FormField>
                </div>
              </div>
            )}
          </section>

          {/* Step 3: Entries */}
          <section ref={entriesSectionRef} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#172746] text-xs font-bold text-white">3</span>
                <h2 className="font-bold text-slate-900">Invoice Entries</h2>
                {config && (
                  <span className="text-xs text-slate-500">
                    · {config.format === 'home-credit' ? 'Cases × Payout Grid + Camp / Misc / Court Fee' : config.format === 'indusind' ? 'Cases × Fee Per Case + Stamp Duty' : 'Quantity × Rate'}
                  </span>
                )}
              </div>
              {config && (
                <Button size="sm" variant="secondary" onClick={addBlankItem} icon={<Plus size={14} />}>
                  Add Entry
                </Button>
              )}
            </div>

            {!config ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                <p className="font-semibold text-slate-700">Select an advocate and company to begin</p>
                <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                  The entry form adapts to the company-specific invoice template: borrower and loan details, Lok Adalat
                  payout grids, or product and service fields.
                </p>
              </div>
            ) : (
              <>
                {config.servicePresets.length > 0 && (
                  <div className="mb-5 rounded-xl bg-slate-50 p-3.5">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Quick add from template service presets
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {config.servicePresets.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => addPresetItem(preset)}
                          title={preset.description}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                        >
                          <Plus size={13} /> {preset.label}
                          {preset.defaultRate ? <span className="font-normal text-slate-400">· {formatCurrency(preset.defaultRate)}</span> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {items.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                    <p className="font-semibold text-slate-700">No entries yet</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Use <strong>Add Entry</strong> or one of the service presets above to add the first line item.
                    </p>
                    <div className="mt-4">
                      <Button size="sm" onClick={addBlankItem} icon={<Plus size={14} />}>
                        Add First Entry
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {items.map((item, index) => (
                      <ItemRow
                        key={item.key}
                        index={index}
                        item={item}
                        config={config}
                        quantityLabel={config.quantityLabel}
                        rateLabel={config.format === 'home-credit' ? 'Payout Grid @ per Notice (₹)' : config.rateLabel}
                        onUpdate={(patch) => updateItem(item.key, patch)}
                        onExtra={(field, value) => updateExtra(item.key, field, value)}
                        onRemove={() => removeItem(item.key)}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        {/* Summary sidebar */}
        <aside className="xl:sticky xl:top-24 xl:self-start">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="font-bold text-slate-900">Invoice Summary</h2>
            <div className="mt-3 space-y-1.5 text-xs text-slate-500">
              <p>
                <span className="font-semibold text-slate-700">Advocate:</span> {selectedAdvocate?.name ?? '—'}
              </p>
              <p>
                <span className="font-semibold text-slate-700">Company:</span> {selectedCompany?.shortName ?? '—'}
              </p>
              <p>
                <span className="font-semibold text-slate-700">Number:</span>{' '}
                {numberMode === 'manual'
                  ? manualNumber.trim() || '—'
                  : isEditing
                    ? existing?.invoiceNumber
                    : nextNumber ?? 'Auto on save'}
              </p>
              <p>
                <span className="font-semibold text-slate-700">Date:</span> {invoiceDate ? formatDateIN(invoiceDate) : '—'}
              </p>
            </div>

            <div className="mt-4 border-t border-slate-100 pt-3">
              {items.length === 0 || !config ? (
                <p className="text-xs text-slate-400">No entries added yet.</p>
              ) : (
                <ul className="space-y-2">
                  {items.map((item, index) => {
                    const amount = computeItemAmount(config.format, {
                      quantity: Math.max(0, toNumber(item.quantity, 0)),
                      rate: Math.max(0, toNumber(item.rate, 0)),
                      extraFields: toExtraPayload(item, config),
                    })
                    return (
                      <li key={item.key} className="flex items-start justify-between gap-3 text-xs">
                        <span className="min-w-0 flex-1 truncate text-slate-600" title={item.description}>
                          <span className="font-semibold text-slate-400">#{index + 1}</span>{' '}
                          {item.description.trim() || item.borrowerName.trim() || 'Untitled entry'}
                        </span>
                        <span className="shrink-0 font-semibold text-slate-800">{formatCurrency(amount, { decimals: amount % 1 !== 0 })}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            {config && totals && (
              <dl className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Subtotal</dt>
                  <dd className="font-medium text-slate-800">{formatCurrency(totals.subtotal, { decimals: true })}</dd>
                </div>
                {taxMode !== 'none' && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">
                      {taxMode === 'igst' ? `IGST @ ${Number(totals.taxRate.toFixed(2))}%` : `CGST + SGST @ ${Number(totals.taxRate.toFixed(2))}%`}
                    </dt>
                    <dd className="font-medium text-slate-800">{formatCurrency(totals.taxAmount, { decimals: true })}</dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between border-t border-slate-100 pt-2.5">
                  <dt className="font-bold text-slate-900">Total</dt>
                  <dd className="text-xl font-bold text-slate-900">{formatCurrency(totals.totalAmount, { decimals: true })}</dd>
                </div>
              </dl>
            )}
            {config && totals && totals.totalAmount > 0 && (
              <p className="mt-2 text-[11px] italic leading-relaxed text-slate-400">{numberToWordsINR(totals.totalAmount)}</p>
            )}

            {config?.identityConflict && !identityConfirmed && (
              <p className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs leading-relaxed text-rose-800">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" /> Confirm the advocate identity in step 1 before
                saving this invoice.
              </p>
            )}

            <div className="mt-4 grid gap-2">
              <Button variant="secondary" onClick={openPreview} icon={<Eye size={16} />}>
                Preview Invoice
              </Button>
              <Button
                variant={isFinalizedEdit ? 'primary' : 'secondary'}
                loading={saving === 'draft'}
                disabled={saving !== null}
                onClick={() => void handleSave('draft')}
                icon={<Save size={16} />}
              >
                {isEditing ? 'Save Changes' : 'Save as Draft'}
              </Button>
              {!isFinalizedEdit && (
                <Button loading={saving === 'finalize'} disabled={saving !== null} onClick={() => void handleSave('finalize')} icon={<CheckCircle2 size={16} />}>
                  Save &amp; Finalize Invoice
                </Button>
              )}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
              {isFinalizedEdit
                ? 'This invoice is already finalized. Saving records the revision in the audit history and recalculates the totals; payment tracking stays enabled.'
                : 'Saving as draft keeps the invoice editable. Save & Finalize marks the document as issued and enables payment tracking. Amounts are recalculated and verified by the application on save.'}
            </p>
          </section>
        </aside>
      </div>

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Invoice Preview"
        subtitle={
          draftView
            ? `${draftView.invoiceNumber} · ${selectedCompany?.name ?? ''} — preview only, not saved yet`
            : undefined
        }
        size="xl"
        bodyClassName="bg-slate-100"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <p className="text-xs leading-relaxed text-slate-500">
              Need a correction? Choose{' '}
              <strong className="font-semibold text-slate-700">Edit Invoice</strong> to change the advocate, company,
              details or entries. Nothing is saved until you save.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={isFinalizedEdit ? 'primary' : 'secondary'}
                onClick={() => saveFromPreview('draft')}
                loading={saving === 'draft'}
                disabled={saving !== null}
                icon={<Save size={15} />}
              >
                {isEditing ? 'Save Changes' : 'Save as Draft'}
              </Button>
              {!isFinalizedEdit && (
                <Button
                  variant="secondary"
                  onClick={() => saveFromPreview('finalize')}
                  loading={saving === 'finalize'}
                  disabled={saving !== null}
                  icon={<CheckCircle2 size={15} />}
                >
                  Save &amp; Finalize
                </Button>
              )}
              <Button onClick={() => editFromPreview('party')} disabled={saving !== null} icon={<Pencil size={15} />}>
                Edit Invoice
              </Button>
            </div>
          </div>
        }
      >
        {draftView ? (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <Pencil size={14} className="shrink-0 text-blue-700" />
                Want to change something? Jump straight to a section to edit it.
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => editFromPreview('party')} className={previewEditChipClass}>
                  <Building2 size={13} /> Advocate &amp; Company
                </button>
                <button type="button" onClick={() => editFromPreview('details')} className={previewEditChipClass}>
                  <FileText size={13} /> Invoice Details
                </button>
                <button type="button" onClick={() => editFromPreview('entries')} className={previewEditChipClass}>
                  <Plus size={13} /> Invoice Entries
                </button>
              </div>
            </div>
            <div className="invoice-stage">
              <InvoiceDocument view={draftView} />
            </div>
          </>
        ) : (
          <p className="p-4 text-sm text-slate-500">Select an advocate, company and template to preview the invoice.</p>
        )}
      </Modal>
    </div>
  )
}

function ItemRow({
  index,
  item,
  config,
  quantityLabel,
  rateLabel,
  onUpdate,
  onExtra,
  onRemove,
}: {
  index: number
  item: ItemDraft
  config: TemplateConfig
  quantityLabel: string
  rateLabel: string
  onUpdate: (patch: Partial<ItemDraft>) => void
  onExtra: (field: string, value: string) => void
  onRemove: () => void
}) {
  const extraFields = config.itemFields.filter(
    (field) => field !== 'borrowerName' && field !== 'loanNumber' && field !== 'orderDate' && field !== 'location' && !(config.format === 'home-credit' && field === 'payoutGrid'),
  )
  const coreFields = config.itemFields.filter((field) =>
    ['borrowerName', 'loanNumber', 'orderDate', 'location'].includes(field),
  )
  const amount = computeItemAmount(config.format, {
    quantity: Math.max(0, toNumber(item.quantity, 0)),
    rate: Math.max(0, toNumber(item.rate, 0)),
    extraFields: toExtraPayload(item, config),
  })
  const multiline = config.format === 'home-credit'

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-slate-800">Entry {index + 1}</p>
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-900">{formatCurrency(amount, { decimals: amount % 1 !== 0 })}</span>
          <button
            type="button"
            onClick={onRemove}
            title="Remove entry"
            aria-label={`Remove entry ${index + 1}`}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600">
              {config.descriptionLabel} <span className="text-rose-500">*</span>
            </span>
            {multiline ? (
              <textarea
                value={item.description}
                onChange={(event) => onUpdate({ description: event.target.value })}
                rows={2}
                placeholder="Describe the service or particulars"
                className="form-input resize-none"
              />
            ) : (
              <input
                value={item.description}
                onChange={(event) => onUpdate({ description: event.target.value })}
                placeholder="Describe the service, e.g. SEC. 14 ORDERS"
                className="form-input"
              />
            )}
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-600">{quantityLabel}</span>
          <input
            type="number"
            min="0"
            step="any"
            value={item.quantity}
            onChange={(event) => onUpdate({ quantity: event.target.value })}
            placeholder="1"
            className="form-input"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-600">{rateLabel}</span>
          <input
            type="number"
            min="0"
            step="any"
            value={item.rate}
            onChange={(event) => onUpdate({ rate: event.target.value })}
            placeholder="0"
            className="form-input"
          />
        </label>

        {coreFields.map((field) => {
          if (field === 'borrowerName') {
            return (
              <label key={field} className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-600">{ITEM_FIELD_META[field].label}</span>
                <input
                  value={item.borrowerName}
                  onChange={(event) => onUpdate({ borrowerName: event.target.value })}
                  placeholder={ITEM_FIELD_META[field].placeholder}
                  className="form-input"
                />
              </label>
            )
          }
          if (field === 'loanNumber') {
            return (
              <label key={field} className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-semibold text-slate-600">{ITEM_FIELD_META[field].label}</span>
                <input
                  value={item.loanNumber}
                  onChange={(event) => onUpdate({ loanNumber: event.target.value })}
                  placeholder={ITEM_FIELD_META[field].placeholder}
                  className="form-input"
                />
              </label>
            )
          }
          if (field === 'orderDate') {
            return (
              <label key={field} className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600">{ITEM_FIELD_META[field].label}</span>
                <input
                  type="date"
                  value={item.orderDate}
                  onChange={(event) => onUpdate({ orderDate: event.target.value })}
                  className="form-input"
                />
              </label>
            )
          }
          return (
            <label key={field} className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-600">{ITEM_FIELD_META[field].label}</span>
              <input
                value={item.location}
                onChange={(event) => onUpdate({ location: event.target.value })}
                placeholder={ITEM_FIELD_META[field].placeholder}
                className="form-input"
              />
            </label>
          )
        })}

        {extraFields.map((field: ItemFieldKey) => {
          const meta = ITEM_FIELD_META[field]
          if (meta.type === 'select') {
            return (
              <label key={field} className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600">{meta.label}</span>
                <select
                  value={item.extraFields[field] ?? ''}
                  onChange={(event) => onExtra(field, event.target.value)}
                  className="form-input bg-white"
                >
                  <option value="">Default (Order)</option>
                  <option value="Order">Order</option>
                  <option value="Withdrawn">Withdrawn</option>
                </select>
              </label>
            )
          }
          if (meta.type === 'number') {
            return (
              <label key={field} className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600">{meta.label} (₹)</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={item.extraFields[field] ?? ''}
                  onChange={(event) => onExtra(field, event.target.value)}
                  placeholder={meta.placeholder}
                  className="form-input"
                />
              </label>
            )
          }
          return (
            <label key={field} className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-600">{meta.label}</span>
              <input
                value={item.extraFields[field] ?? ''}
                onChange={(event) => onExtra(field, event.target.value)}
                placeholder={meta.placeholder}
                className="form-input"
              />
            </label>
          )
        })}
      </div>
    </div>
  )
}
