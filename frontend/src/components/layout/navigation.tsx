/* eslint-disable react-refresh/only-export-components -- Navigation context intentionally co-locates its provider, hook and labels. */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { InvoiceFilters, ReportType } from '@advocatedesk/shared'
import type { InvoicePayload } from '@advocatedesk/shared'

export type SettingsSection = 'general' | 'numbering' | 'invoice' | 'bank' | 'data' | 'security'

export type PageName =
  | 'dashboard'
  | 'advocates'
  | 'advocate-details'
  | 'companies'
  | 'company-details'
  | 'invoices'
  | 'invoice-generator'
  | 'invoice-preview'
  | 'expenses'
  | 'reports'
  | 'settings'
  | 'help'

export interface InvoiceDraftPreview {
  payload: InvoicePayload
  /** Serialisable preview data rendered directly by the invoice templates. */
  view: import('../../features/invoices/invoiceView').InvoiceView
  editingInvoiceId?: number
}

export interface PageState {
  name: PageName
  advocateId?: number
  companyId?: number
  invoiceId?: number
  invoiceFilters?: Partial<InvoiceFilters>
  reportType?: ReportType
  settingsSection?: SettingsSection
  prefill?: { advocateId?: number; companyId?: number }
  draftPreview?: InvoiceDraftPreview
  /** When true, the Advocates or Companies page opens its add form immediately. */
  openAdd?: boolean
}

interface NavigationContextValue {
  page: PageState
  canGoBack: boolean
  navigate: (page: PageState, options?: { replace?: boolean }) => void
  goBack: () => void
  /** Incremented whenever data may have changed so shared chrome (badges) can refresh. */
  dataVersion: number
  bumpDataVersion: () => void
  openAdvocate: (id: number) => void
  openCompany: (id: number) => void
  openInvoice: (id: number) => void
  openInvoiceGenerator: (options?: { invoiceId?: number; advocateId?: number; companyId?: number }) => void
  moduleFor: (name: PageName) => string
}

const NavigationContext = createContext<NavigationContextValue | null>(null)

export const MODULE_LABELS: Record<PageName, string> = {
  dashboard: 'Dashboard',
  advocates: 'Advocates',
  'advocate-details': 'Advocates',
  companies: 'Banks & Companies',
  'company-details': 'Banks & Companies',
  invoices: 'Invoices',
  'invoice-generator': 'Invoices',
  'invoice-preview': 'Invoices',
  expenses: 'Expenses',
  reports: 'Reports',
  settings: 'Settings',
  help: 'Help & Support',
}

export function NavigationProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<PageState[]>([{ name: 'dashboard' }])
  const [dataVersion, setDataVersion] = useState(0)
  const stackRef = useRef(stack)
  stackRef.current = stack

  const navigate = useCallback((page: PageState, options?: { replace?: boolean }) => {
    setStack((current) => {
      if (options?.replace) {
        return current.length > 0 ? [...current.slice(0, -1), page] : [page]
      }
      return [...current, page]
    })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

  const goBack = useCallback(() => {
    setStack((current) => (current.length > 1 ? current.slice(0, -1) : current))
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [])

  const bumpDataVersion = useCallback(() => setDataVersion((value) => value + 1), [])

  const value = useMemo<NavigationContextValue>(() => {
    const page = stack[stack.length - 1]
    return {
      page,
      canGoBack: stack.length > 1,
      navigate,
      goBack,
      dataVersion,
      bumpDataVersion,
      openAdvocate: (id) => navigate({ name: 'advocate-details', advocateId: id }),
      openCompany: (id) => navigate({ name: 'company-details', companyId: id }),
      openInvoice: (id) => navigate({ name: 'invoice-preview', invoiceId: id }),
      openInvoiceGenerator: (options) =>
        navigate({
          name: 'invoice-generator',
          invoiceId: options?.invoiceId,
          prefill: { advocateId: options?.advocateId, companyId: options?.companyId },
        }),
      moduleFor: (name) => MODULE_LABELS[name],
    }
  }, [stack, navigate, goBack, dataVersion, bumpDataVersion])

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>
}

export function useNavigation(): NavigationContextValue {
  const context = useContext(NavigationContext)
  if (!context) throw new Error('useNavigation must be used inside NavigationProvider')
  return context
}
