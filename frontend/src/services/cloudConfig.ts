/**
 * Explicit opt-in configuration gate for the Supabase shared cloud workspace.
 *
 * Cloud mode is OFF unless `VITE_ADVOCATEDESK_CLOUD_MODE=true` (or `supabase`).
 * When it is requested, the browser client requires a valid HTTPS Supabase
 * project URL and a publishable/anon key. Secret-shaped values are rejected and
 * never logged or returned in status objects.
 *
 * No `security` PIN or `seed.*` value belongs here; those stay local-only.
 */

export type CloudConfigIssue =
  | 'invalid_mode'
  | 'missing_url'
  | 'invalid_url'
  | 'insecure_url'
  | 'placeholder_url'
  | 'secret_material_detected'
  | 'missing_key'
  | 'invalid_key'
  | 'placeholder_key'

export interface CloudConfigStatus {
  requested: boolean
  ready: boolean
  issues: CloudConfigIssue[]
  issueMessages: string[]
  message: string | null
}

export interface CloudCredentials {
  url: string
  publishableKey: string
}

const TRUE_VALUES = new Set(['true', 'supabase', '1', 'yes', 'on'])
const FALSE_VALUES = new Set(['', 'false', '0', 'no', 'off'])

const ISSUE_MESSAGES: Record<CloudConfigIssue, string> = {
  invalid_mode:
    'VITE_ADVOCATEDESK_CLOUD_MODE must be "true" to enable the shared cloud workspace, or "false"/empty for Browser Demo.',
  missing_url: 'VITE_SUPABASE_URL is missing.',
  invalid_url: 'VITE_SUPABASE_URL is not a valid HTTPS Supabase project URL.',
  insecure_url: 'VITE_SUPABASE_URL must use HTTPS.',
  placeholder_url: 'VITE_SUPABASE_URL still contains a placeholder value.',
  secret_material_detected:
    'A secret-shaped value was found in a browser VITE_* variable. Remove and rotate the secret; only the project URL and publishable key may be exposed to the browser.',
  missing_key: 'VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) is missing.',
  invalid_key: 'VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) is not a Supabase publishable or anon key.',
  placeholder_key: 'VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY) still contains a placeholder value.',
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isPlaceholder(value: string): boolean {
  const lower = value.toLowerCase()
  return (
    value.includes('<') ||
    value.includes('>') ||
    lower.includes('replace-with') ||
    lower.startsWith('your-') ||
    lower === 'your-project-id' ||
    lower.includes('project-ref')
  )
}

function looksLikeUrl(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
}

/** Detects obvious Supabase secret material without echoing the value. */
export function containsSecretMaterial(raw: string): boolean {
  const value = raw.trim()
  if (!value) return false
  const lower = value.toLowerCase()
  if (lower.includes('sb_secret_') || lower.includes('sbp_')) return true
  if (lower.includes('service_role')) return true
  if (lower.startsWith('postgres://') || lower.startsWith('postgresql://')) return true
  if (looksLikeUrl(value)) {
    try {
      const parsed = new URL(value)
      if (parsed.username || parsed.password) return true
    } catch {
      // Invalid URLs are reported separately.
    }
  }
  return false
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3 || parts.some((part) => !part)) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    if (typeof atob === 'function') {
      const decoded = decodeURIComponent(
        Array.from(atob(padded))
          .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
          .join(''),
      )
      const parsed: unknown = JSON.parse(decoded)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null
    }
    return null
  } catch {
    return null
  }
}

function validatePublishableKey(rawKey: string): CloudConfigIssue[] {
  if (!rawKey) return ['missing_key']
  if (isPlaceholder(rawKey)) return ['placeholder_key']
  if (containsSecretMaterial(rawKey)) return ['secret_material_detected']
  if (rawKey.startsWith('sb_publishable_')) {
    return rawKey.length >= 24 && /^[A-Za-z0-9_-]+$/.test(rawKey) ? [] : ['invalid_key']
  }
  const payload = decodeJwtPayload(rawKey)
  if (!payload) return ['invalid_key']
  const role = typeof payload.role === 'string' ? payload.role : ''
  if (role === 'service_role') return ['secret_material_detected']
  if (role !== 'anon') return ['invalid_key']
  return []
}

function validateUrl(rawUrl: string): CloudConfigIssue[] {
  if (!rawUrl) return ['missing_url']
  if (isPlaceholder(rawUrl)) return ['placeholder_url']
  if (containsSecretMaterial(rawUrl)) return ['secret_material_detected']
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return ['invalid_url']
  }
  if (parsed.protocol !== 'https:') return ['insecure_url']
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return ['invalid_url']
  const host = parsed.hostname.toLowerCase()
  if (!host || host === 'supabase.co' || host === 'www.supabase.co' || !host.includes('.')) {
    return ['invalid_url']
  }
  if (!/^[a-z0-9.-]+$/.test(host) || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
    return ['invalid_url']
  }
  if (parsed.pathname !== '' && parsed.pathname !== '/') return ['invalid_url']
  return []
}

/**
 * Pure configuration evaluation (exported for unit tests). Never returns the
 * raw input values in the status object.
 */
export function evaluateCloudInputs(
  rawMode: unknown,
  rawUrl: unknown,
  rawKey: unknown,
): { status: CloudConfigStatus; credentials: CloudCredentials | null } {
  const mode = trimmed(rawMode).toLowerCase()
  const url = trimmed(rawUrl)
  const key = trimmed(rawKey)

  if (FALSE_VALUES.has(mode)) {
    return {
      status: { requested: false, ready: false, issues: [], issueMessages: [], message: null },
      credentials: null,
    }
  }
  if (!TRUE_VALUES.has(mode)) {
    const issue: CloudConfigIssue = 'invalid_mode'
    return {
      status: {
        requested: false,
        ready: false,
        issues: [issue],
        issueMessages: [ISSUE_MESSAGES[issue]],
        message:
          'Cloud workspace mode is not enabled. Set VITE_ADVOCATEDESK_CLOUD_MODE=true only after Supabase prerequisites are verified.',
      },
      credentials: null,
    }
  }

  const issues = Array.from(new Set([...validateUrl(url), ...validatePublishableKey(key)]))
  const ready = issues.length === 0
  const status: CloudConfigStatus = {
    requested: true,
    ready,
    issues,
    issueMessages: issues.map((issue) => ISSUE_MESSAGES[issue]),
    message: ready
      ? null
      : 'Cloud workspace mode is enabled but client configuration is invalid. Browser Demo localStorage data is not used while cloud mode is enabled. Fix the listed VITE_* settings and rebuild.',
  }
  return {
    status,
    credentials: ready ? { url: url.replace(/\/+$/, ''), publishableKey: key } : null,
  }
}

function readCloudModeEnv(): string | undefined {
  try {
    return import.meta.env.VITE_ADVOCATEDESK_CLOUD_MODE
  } catch {
    return undefined
  }
}

function readSupabaseUrlEnv(): string | undefined {
  try {
    return import.meta.env.VITE_SUPABASE_URL
  } catch {
    return undefined
  }
}

/**
 * Resolves the public Supabase key from the canonical publishable-key variable
 * and the compatibility anon-key variable. Both hold the same public
 * publishable/anon credential; secret-shaped values are still rejected below.
 */
export function resolveSupabaseKeyEnv(
  env: Record<string, string | undefined>,
): string | undefined {
  return trimmed(env.VITE_SUPABASE_PUBLISHABLE_KEY) || trimmed(env.VITE_SUPABASE_ANON_KEY) || undefined
}

function readSupabaseKeyEnv(): string | undefined {
  try {
    return resolveSupabaseKeyEnv(
      import.meta.env as Record<string, string | undefined>,
    )
  } catch {
    return undefined
  }
}

const evaluated = evaluateCloudInputs(readCloudModeEnv(), readSupabaseUrlEnv(), readSupabaseKeyEnv())

export function getCloudConfigStatus(): CloudConfigStatus {
  return {
    ...evaluated.status,
    issues: [...evaluated.status.issues],
    issueMessages: [...evaluated.status.issueMessages],
  }
}

/** Internal-only credentials; throws a safe message when not ready. */
export function getCloudCredentials(): CloudCredentials {
  if (!evaluated.status.requested) {
    throw new Error('Cloud mode is not enabled. Set VITE_ADVOCATEDESK_CLOUD_MODE=true and rebuild.')
  }
  if (!evaluated.credentials) {
    throw new Error(evaluated.status.message ?? 'Cloud workspace configuration is invalid.')
  }
  return { ...evaluated.credentials }
}
