export function asRecord(value: unknown, label = 'Payload'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} is invalid.`)
  return value as Record<string, unknown>
}

export function reqString(value: unknown, field: string, maxLength = 500): string {
  if (typeof value !== 'string') throw new Error(`${field} is required.`)
  const trimmed = value.trim()
  if (!trimmed) throw new Error(`${field} is required.`)
  if (trimmed.length > maxLength) throw new Error(`${field} must be ${maxLength} characters or fewer.`)
  return trimmed
}

export function optString(value: unknown, field: string, maxLength = 1000): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new Error(`${field} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length > maxLength) throw new Error(`${field} must be ${maxLength} characters or fewer.`)
  return trimmed
}

export function reqId(value: unknown, field: string): number {
  const id = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new Error(`${field} is invalid.`)
  return id
}

export function optId(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === '' || value === 'all') return null
  return reqId(value, field)
}

export function reqNumber(value: unknown, field: string, options?: { min?: number; max?: number }): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) throw new Error(`${field} must be a valid number.`)
  if (options?.min !== undefined && num < options.min) throw new Error(`${field} must be at least ${options.min}.`)
  if (options?.max !== undefined && num > options.max) throw new Error(`${field} must be at most ${options.max}.`)
  return num
}

export function optNumber(value: unknown, field: string, fallback = 0, options?: { min?: number; max?: number }): number {
  if (value === undefined || value === null || value === '') return fallback
  return reqNumber(value, field, options)
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function reqIsoDate(value: unknown, field: string): string {
  if (!isIsoDate(value)) throw new Error(`${field} must be a valid date (YYYY-MM-DD).`)
  return value
}

export function optIsoDate(value: unknown, field: string): string {
  if (value === undefined || value === null || value === '') return ''
  return reqIsoDate(value, field)
}

export function optEmail(value: unknown, field: string): string {
  const email = optString(value, field, 160)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error(`${field} must be a valid email address.`)
  return email
}

export function enumValue<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new Error(`${field} is invalid.`)
  return value as T
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
