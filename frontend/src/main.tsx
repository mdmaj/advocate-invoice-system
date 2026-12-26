import React from 'react'
import ReactDOM from 'react-dom/client'
import type { ReportFilters, ReportType } from '@advocatedesk/shared'
import App from './App.tsx'
import { AuthProvider } from './auth/FirebaseAuthContext.tsx'
import PrintRouteAuthGate from './components/auth/PrintRouteAuthGate.tsx'
import { PrintInvoiceRoute, PrintReportRoute } from './features/invoices/PrintRoutes.tsx'
import './index.css'

function resolvePrintRoute(): React.ReactNode | null {
  const params = new URLSearchParams(window.location.search)

  const invoiceParam = params.get('printInvoice')
  if (invoiceParam !== null) {
    const invoiceId = Number(invoiceParam)
    if (!Number.isFinite(invoiceId) || invoiceId <= 0) {
      return <div style={{ padding: 24, fontFamily: 'Arial, sans-serif', color: '#b91c1c' }}>Invalid invoice reference.</div>
    }
    return <PrintInvoiceRoute invoiceId={invoiceId} />
  }

  if (params.get('printReport') !== null) {
    const type = (params.get('type') ?? '') as ReportType
    let filters: ReportFilters = {}
    try {
      const parsed = JSON.parse(params.get('filters') ?? '{}') as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) filters = parsed as ReportFilters
    } catch {
      filters = {}
    }
    return <PrintReportRoute type={type} filters={filters} />
  }

  return null
}

const printRoute = resolvePrintRoute()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      {printRoute ? <PrintRouteAuthGate>{printRoute}</PrintRouteAuthGate> : <App />}
    </AuthProvider>
  </React.StrictMode>,
)
