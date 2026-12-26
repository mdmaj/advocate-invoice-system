import { createRoot } from 'react-dom/client'
import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'
import type { Invoice } from '@advocatedesk/shared'
import { InvoiceDocument } from '../../features/invoices/templates/InvoiceDocument'
import { invoiceViewFromInvoice } from '../../features/invoices/invoiceView'

export interface GeneratedInvoicePdf {
  bytes: Uint8Array
  blob: Blob
  fileName: string
  pageCount: number
  sha256: string
}

function waitForAnimationFrame(): Promise<void> {
  return new Promise((resolve) => window.requestAnimationFrame(() => resolve()))
}

async function waitForPaper(container: HTMLElement): Promise<HTMLElement> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const paper = container.querySelector<HTMLElement>('.invoice-paper')
    if (paper) return paper
    await waitForAnimationFrame()
  }
  throw new Error('Unable to prepare the invoice template for PDF generation.')
}

// Mirrors the break-inside: avoid blocks in templates/print.css, plus table
// rows, so canvas pagination does not slice through a letterhead, bank block
// or an individual invoice line across two PDF pages.
const ATOMIC_BLOCK_SELECTOR = [
  '.classic-letterhead',
  '.classic-parties',
  '.classic-bank',
  '.doc-sign',
  '.doc-footer',
  '.hc-letterhead',
  '.hc-to',
  '.hc-subject',
  '.hc-meta',
  '.hc-amount-box',
  '.hc-sign',
  '.hc-annex-meta',
  '.hc-annex-note',
  '.ii-top',
  '.ii-totals',
  '.ii-words',
  '.ii-bank',
  '.ii-re',
  'tr',
].join(', ')

interface PageSlice {
  top: number
  height: number
}

function computePageSlices(
  element: HTMLElement,
  canvas: HTMLCanvasElement,
  pageHeightPx: number,
  overflowTolerancePx: number,
): PageSlice[] {
  const elementRect = element.getBoundingClientRect()
  const scaleY = elementRect.height > 0 ? canvas.height / elementRect.height : 1
  const blocks = Array.from(element.querySelectorAll<HTMLElement>(ATOMIC_BLOCK_SELECTOR))
    .map((block) => {
      const rect = block.getBoundingClientRect()
      return {
        top: Math.round((rect.top - elementRect.top) * scaleY),
        bottom: Math.round((rect.bottom - elementRect.top) * scaleY),
      }
    })
    .filter((block) => block.bottom > block.top && block.bottom - block.top < pageHeightPx * 0.98)
    .sort((a, b) => a.top - b.top)

  const slices: PageSlice[] = []
  let cursor = 0
  let guard = 0
  while (cursor < canvas.height - overflowTolerancePx && guard < 100) {
    guard += 1
    const naturalBoundary = Math.min(cursor + pageHeightPx, canvas.height)
    let boundary = naturalBoundary

    if (naturalBoundary < canvas.height - overflowTolerancePx) {
      // Pull the break up to the start of the first atomic block that would be
      // split by the natural page boundary (like CSS break-inside: avoid).
      const crossing = blocks.find(
        (block) => block.top > cursor + 16 && block.top < naturalBoundary && block.bottom > naturalBoundary,
      )
      if (crossing) boundary = crossing.top
    }

    if (boundary <= cursor) boundary = naturalBoundary
    slices.push({ top: cursor, height: boundary - cursor })
    cursor = boundary
  }

  if (slices.length === 0) slices.push({ top: 0, height: canvas.height })
  return slices
}

function sanitizeFileName(invoiceNumber: string, invoiceId: number): string {
  const cleaned = invoiceNumber.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ')
  return `${cleaned || `invoice-${invoiceId}`}.pdf`
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Secure hashing is unavailable in this browser context.')
  }
  const hashInput = new Uint8Array(bytes.byteLength)
  hashInput.set(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', hashInput)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Renders the same React invoice template used by preview/print into an
 * off-screen A4 document and returns a binary PDF. This is additive and does
 * not change the existing browser print dialog, Electron printToPDF, or
 * Browser Demo export behaviors.
 */
export async function generateInvoicePdf(invoice: Invoice): Promise<GeneratedInvoicePdf> {
  if (typeof document === 'undefined') throw new Error('PDF generation requires a browser environment.')

  const container = document.createElement('div')
  container.setAttribute('data-invoice-pdf-render', 'true')
  container.setAttribute('aria-hidden', 'true')
  Object.assign(container.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '210mm',
    zIndex: '-2147483647',
    pointerEvents: 'none',
    background: '#ffffff',
  })
  document.body.appendChild(container)
  const root = createRoot(container)

  try {
    root.render(<InvoiceDocument view={invoiceViewFromInvoice(invoice)} />)
    const paper = await waitForPaper(container)
    if (document.fonts?.ready) await document.fonts.ready
    await waitForAnimationFrame()
    await waitForAnimationFrame()

    paper.style.boxShadow = 'none'
    paper.style.margin = '0'

    // Each top-level .doc-sheet is a logical printed page. Capturing them
    // individually honours .doc-page-break (used by HomeCredit's Annexure A)
    // instead of slicing one tall canvas at arbitrary heights.
    const sheets = Array.from(paper.querySelectorAll<HTMLElement>(':scope > .doc-sheet'))
    const pageElements = sheets.length > 0 ? sheets : [paper]

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
    const pageWidthMm = pdf.internal.pageSize.getWidth()
    const pageHeightMm = pdf.internal.pageSize.getHeight()
    let pageCount = 0

    for (const element of pageElements) {
      const canvas = await html2canvas(element, {
        backgroundColor: '#ffffff',
        scale: 2,
        useCORS: true,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        windowWidth: Math.max(document.documentElement.clientWidth, paper.scrollWidth),
        windowHeight: Math.max(document.documentElement.clientHeight, paper.scrollHeight),
      })
      if (canvas.width === 0 || canvas.height === 0) {
        throw new Error('Invoice template rendered with empty dimensions.')
      }

      const pageHeightPx = Math.floor((canvas.width * pageHeightMm) / pageWidthMm)
      // Ignore sub-pixel/minor rounding overflow (e.g. A4 min-height rounding)
      // so a single-page invoice never produces a near-empty trailing page.
      const overflowTolerancePx = Math.max(2, Math.round(pageHeightPx * 0.005))
      const slices = computePageSlices(element, canvas, pageHeightPx, overflowTolerancePx)

      for (const sliceInfo of slices) {
        if (pageCount > 0) pdf.addPage()
        pageCount += 1
        const slice = document.createElement('canvas')
        slice.width = canvas.width
        slice.height = sliceInfo.height
        const context = slice.getContext('2d')
        if (!context) throw new Error('Unable to prepare PDF page canvas.')
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, slice.width, slice.height)
        context.drawImage(canvas, 0, sliceInfo.top, canvas.width, sliceInfo.height, 0, 0, canvas.width, sliceInfo.height)
        const renderedHeightMm = (sliceInfo.height * pageWidthMm) / canvas.width
        pdf.addImage(
          slice.toDataURL('image/jpeg', 0.95),
          'JPEG',
          0,
          0,
          pageWidthMm,
          renderedHeightMm,
          undefined,
          'FAST',
        )
      }
    }

    const arrayBuffer = pdf.output('arraybuffer')
    const bytes = new Uint8Array(arrayBuffer)
    const header = new TextDecoder('latin1').decode(bytes.slice(0, 5))
    if (header !== '%PDF-' || bytes.byteLength === 0) {
      throw new Error('Invoice PDF generation did not produce a valid PDF file.')
    }
    if (pageCount <= 0) {
      throw new Error('Invoice PDF generation produced no pages.')
    }
    const sha256 = await sha256Hex(bytes)
    if (!/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error('Unable to compute a valid PDF SHA-256 digest.')
    }
    const blob = new Blob([bytes], { type: 'application/pdf' })
    return {
      bytes,
      blob,
      fileName: sanitizeFileName(invoice.invoiceNumber, invoice.id),
      pageCount,
      sha256,
    }
  } finally {
    root.unmount()
    container.remove()
  }
}
