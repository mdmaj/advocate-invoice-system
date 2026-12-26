export function formatCurrency(amount: number, options?: { decimals?: boolean; symbol?: boolean }): string {
  const decimals = options?.decimals ?? false
  const value = Number.isFinite(amount) ? amount : 0
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
  }).format(value)
  return options?.symbol === false ? formatted : `₹${formatted}`
}

export function formatCurrencyPdf(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0
  const hasPaise = Math.abs(value % 1) > 0.004
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value)
  return `RS. ${formatted}/-`
}

export function formatDateIN(isoDate: string): string {
  if (!isoDate) return '—'
  const datePart = isoDate.slice(0, 10)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart)
  if (match) return `${match[3]}/${match[2]}/${match[1]}`
  return isoDate
}

export function formatDateLong(isoDate: string): string {
  if (!isoDate) return '—'
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatDateShort(isoDate: string): string {
  if (!isoDate) return '—'
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(date.getTime())) return isoDate
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatDateTime(isoDateTime: string): string {
  if (!isoDateTime) return '—'
  const date = new Date(isoDateTime)
  if (Number.isNaN(date.getTime())) return isoDateTime
  return `${date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}, ${date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
}

export function todayIso(): string {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 10)
}

export function currentMonthIso(): string {
  return todayIso().slice(0, 7)
}

export function monthLabel(monthIso: string): string {
  const [year, month] = monthIso.split('-').map(Number)
  const date = new Date(year, (month || 1) - 1, 1)
  if (Number.isNaN(date.getTime())) return monthIso
  return date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
}

export function monthShort(monthIso: string): string {
  const [year, month] = monthIso.split('-').map(Number)
  const date = new Date(year, (month || 1) - 1, 1)
  if (Number.isNaN(date.getTime())) return 'JAN'
  return date.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase()
}

export function humanize(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

export function sanitizeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim()
}

export function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function twoDigits(num: number): string {
  if (num < 20) return ONES[num]
  return `${TENS[Math.floor(num / 10)]}${num % 10 ? ` ${ONES[num % 10]}` : ''}`
}

function threeDigits(num: number): string {
  const hundred = Math.floor(num / 100)
  const rest = num % 100
  return `${hundred ? `${ONES[hundred]} Hundred` : ''}${hundred && rest ? ' ' : ''}${rest ? twoDigits(rest) : ''}`
}

export function numberToWordsINR(amount: number): string {
  const rounded = Math.max(0, Math.floor(Number.isFinite(amount) ? amount : 0))
  if (rounded === 0) return 'Rupees Zero Only'
  const crore = Math.floor(rounded / 10000000)
  const lakh = Math.floor((rounded % 10000000) / 100000)
  const thousand = Math.floor((rounded % 100000) / 1000)
  const hundred = rounded % 1000
  const parts: string[] = []
  if (crore) parts.push(`${numberToWordsINR(crore).replace(/^Rupees | Only$/g, '')} Crore`)
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`)
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`)
  if (hundred) parts.push(threeDigits(hundred))
  return `Rupees ${parts.join(' ').replace(/\s+/g, ' ').trim()} Only`
}

export function percentage(part: number, total: number): number {
  if (!total) return 0
  return Math.round((part / total) * 100)
}
