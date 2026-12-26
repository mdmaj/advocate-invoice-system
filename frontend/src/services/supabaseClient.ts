import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  CloudAccessDeniedError,
  CloudAuthenticationError,
  CloudNetworkError,
  CloudRequestError,
} from './cloudErrors'

export interface CloudAccessTokenOptions {
  forceRefresh?: boolean
}

export interface SupabaseClientOptions {
  url: string
  publishableKey: string
  getAccessToken: (options?: CloudAccessTokenOptions) => Promise<string>
  fetchImpl?: typeof fetch
}

const PAGE_SIZE = 1000
const REQUEST_TIMEOUT_MS = 30000

const NETWORK_ERROR_MESSAGE =
  'Unable to reach the shared cloud workspace. Check your internet connection and try again.'

function toText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

/** Extracts a readable message from a plain-text or JSON error body. */
function safeMessage(text: unknown, fallback = ''): string {
  const trimmedText = toText(text).trim()
  if (!trimmedText) return fallback
  try {
    const parsed: unknown = JSON.parse(trimmedText)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const payload = parsed as Record<string, unknown>
      const message =
        payload.message ?? payload.error_description ?? payload.msg ?? payload.error
      if (typeof message === 'string' && message.trim()) return message.trim()
    }
  } catch {
    // Plain-text error body.
  }
  return trimmedText.length > 500 ? `${trimmedText.slice(0, 500)}…` : trimmedText
}

function stripCloudNetworkErrorPrefix(message: string): string {
  return message.replace(/^(?:CloudNetworkError:\s*)+/i, '').trim()
}

function throwMappedError(status: number, rawMessage: unknown, rawCode: unknown): never {
  const message = safeMessage(rawMessage)
  const code = toText(rawCode)
  if (status === 0 || !Number.isFinite(status)) {
    // The Supabase SDK wraps a thrown CloudNetworkError as
    // "CloudNetworkError: <message>" with status 0. Strip that prefix so the
    // typed error message is not double-wrapped.
    throw new CloudNetworkError(stripCloudNetworkErrorPrefix(message) || NETWORK_ERROR_MESSAGE)
  }
  if (code === '42501' || /not an active member/i.test(message)) {
    throw new CloudAccessDeniedError(
      message || 'Your account is not an active member of the AdvocateDesk cloud workspace.',
    )
  }
  if (status === 403) {
    throw new CloudAccessDeniedError(
      message || 'Your account is not allowed to access this shared cloud workspace resource.',
    )
  }
  if (status === 401) {
    throw new CloudAuthenticationError(
      message || 'Your cloud session could not be verified. Sign in again with Firebase.',
    )
  }
  if (status === 404 && (code === 'PGRST202' || code === 'PGRST205')) {
    const resource = code === 'PGRST202' ? 'RPC' : 'table'
    throw new CloudRequestError(
      `The shared cloud workspace Supabase schema/${resource} is not initialized (PostgREST ${code}). Apply the approved Supabase migrations before using cloud mode.`,
      status,
      code,
    )
  }
  throw new CloudRequestError(
    message || `Cloud workspace request failed (HTTP ${status}).`,
    status,
    code,
  )
}

interface StorageLikeError {
  message?: unknown
  code?: unknown
  status?: unknown
  statusCode?: unknown
}

function throwMappedStorageError(error: StorageLikeError): never {
  const status = typeof error.status === 'number' ? error.status : 0
  const code =
    typeof error.code === 'string'
      ? error.code
      : typeof error.statusCode === 'string' || typeof error.statusCode === 'number'
        ? String(error.statusCode)
        : ''
  throwMappedError(status, error.message, code)
}

/**
 * Supabase shared-workspace client built on the official
 * `@supabase/supabase-js` SDK. PostgREST table reads/RPCs and private Storage
 * uploads/downloads are executed by the SDK's query builders and Storage
 * client, while authentication is supplied per request by a live Firebase ID
 * token (Supabase Third-Party Auth). Only the project URL and publishable/anon
 * key are used; no service-role or secret key ever reaches the browser.
 *
 * The SDK is created with session persistence and automatic token handling
 * disabled so it never reads/writes localStorage or calls Supabase Auth. Each
 * request is given a fresh Authorization header from `getAccessToken`, and all
 * network transport failures/timeouts are mapped to typed cloud errors.
 */
export class SupabaseRestClient {
  private readonly supabase: SupabaseClient
  private readonly fetchImpl: typeof fetch
  private readonly getAccessToken: (options?: CloudAccessTokenOptions) => Promise<string>

  constructor(options: SupabaseClientOptions) {
    const baseUrl = options.url.replace(/\/+$/, '')
    this.getAccessToken = options.getAccessToken
    const fetchImpl = options.fetchImpl ?? globalThis.fetch
    // Native browser fetch requires its Window/global receiver. Calling it as
    // `this.fetchImpl(...)` would pass the SupabaseRestClient instance and
    // throw "TypeError: Illegal invocation" before any request is sent.
    this.fetchImpl = (input, init) => fetchImpl.call(globalThis, input, init)
    this.supabase = createClient(baseUrl, options.publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      db: {
        schema: 'public',
        timeout: REQUEST_TIMEOUT_MS,
        retry: false,
      },
      global: {
        fetch: (input, init) => this.requestWithTimeout(input, init),
      },
    })
  }

  private async requestWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const controller = new AbortController()
    const upstreamSignal = init?.signal ?? undefined
    const abortFromUpstream = () => controller.abort()
    if (upstreamSignal) {
      if (upstreamSignal.aborted) controller.abort()
      else upstreamSignal.addEventListener('abort', abortFromUpstream, { once: true })
    }
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      return await this.fetchImpl(input, { ...init, signal: controller.signal })
    } catch {
      throw new CloudNetworkError(NETWORK_ERROR_MESSAGE)
    } finally {
      clearTimeout(timer)
      upstreamSignal?.removeEventListener('abort', abortFromUpstream)
    }
  }

  private async accessToken(options?: CloudAccessTokenOptions): Promise<string> {
    const token = await this.getAccessToken(options)
    if (typeof token !== 'string' || !token.trim()) {
      throw new CloudAuthenticationError(
        'Sign in with Firebase to access the shared cloud workspace. Cloud mode never falls back to local Browser Demo data.',
      )
    }
    return token
  }

  /** Reads every row of a table using paginated SDK PostgREST requests. */
  async selectAll<T>(table: string, orderColumn = 'id'): Promise<T[]> {
    const rows: T[] = []
    let offset = 0
    for (let page = 0; page < 1000; page += 1) {
      const token = await this.accessToken()
      const { data, error, status } = await this.supabase
        .from(table)
        .select('*')
        .order(orderColumn, { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1)
        .setHeader('Authorization', `Bearer ${token}`)
      if (error) throwMappedError(status, error.message, error.code)
      if (!Array.isArray(data)) {
        throw new CloudRequestError('The cloud workspace returned an unexpected response.', status)
      }
      rows.push(...(data as T[]))
      if (data.length < PAGE_SIZE) return rows
      offset += PAGE_SIZE
    }
    throw new CloudRequestError('The cloud workspace table is too large to load in one request.', 400)
  }

  async rpc<T>(
    fn: string,
    args: Record<string, unknown> = {},
    options?: CloudAccessTokenOptions,
  ): Promise<T> {
    const token = await this.accessToken(options)
    const { data, error, status } = await this.supabase
      .rpc(fn, args)
      .setHeader('Authorization', `Bearer ${token}`)
    if (error) throwMappedError(status, error.message, error.code)
    return data as T
  }

  /**
   * Uploads an immutable current-PDF object to the private bucket via the SDK
   * Storage client. `x-upsert: false` plus the SQL insert-only Storage policy
   * means the browser can never overwrite an existing object; historical
   * uploads use server-only tooling.
   */
  async uploadObject(
    bucket: string,
    objectPath: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    const token = await this.accessToken({ forceRefresh: true })
    const { error } = await this.supabase.storage
      .from(bucket)
      .setHeader('Authorization', `Bearer ${token}`)
      .upload(objectPath, bytes, {
        contentType,
        upsert: false,
        cacheControl: '3600',
      })
    if (error) throwMappedStorageError(error)
  }

  /** Downloads a private PDF object via RLS-gated SDK Storage access. */
  async downloadObject(bucket: string, objectPath: string): Promise<Blob> {
    const token = await this.accessToken()
    const { data, error } = await this.supabase.storage
      .from(bucket)
      .setHeader('Authorization', `Bearer ${token}`)
      .download(objectPath)
    if (error) throwMappedStorageError(error)
    if (!data) {
      throw new CloudRequestError('The cloud workspace returned an empty PDF download.', 500)
    }
    return data
  }
}
