import type { AdvocateDeskApi } from '@advocatedesk/shared'
import { getCloudConfigStatus } from './cloudConfig'
import { CloudModeUnavailableError } from './cloudErrors'
import { getCloudApi } from './cloudApi'
import { getWebPreviewApi } from './webPreviewApi'

export type WebWorkspaceMode = 'electron' | 'browser-demo' | 'cloud' | 'cloud-blocked'

/**
 * Chooses the active workspace adapter:
 * - Electron preload bridge (`window.advocateDesk`) always wins and stays on SQLite.
 * - Browser Demo (localStorage) remains the default for plain web builds.
 * - Shared cloud mode (Supabase) is strictly opt-in via VITE_ADVOCATEDESK_CLOUD_MODE
 *   and only becomes active once its browser configuration is valid. If cloud mode
 *   is requested but misconfigured, it is reported as blocked and never silently
 *   falls back to localStorage business data.
 */
export function getWebWorkspaceMode(): WebWorkspaceMode {
  if (typeof window !== 'undefined' && window.advocateDesk) return 'electron'
  const status = getCloudConfigStatus()
  if (!status.requested) return 'browser-demo'
  return status.ready ? 'cloud' : 'cloud-blocked'
}

/** True only for the localStorage-backed Browser Demo adapter. */
export function isWebPreviewMode(): boolean {
  return getWebWorkspaceMode() === 'browser-demo'
}

export function isCloudWorkspaceMode(): boolean {
  return getWebWorkspaceMode() === 'cloud'
}

export function isCloudModeRequested(): boolean {
  return getCloudConfigStatus().requested
}

function createBlockedCloudApi(): AdvocateDeskApi {
  const status = getCloudConfigStatus()
  const details = status.issueMessages.length > 0 ? ` ${status.issueMessages.join(' ')}` : ''
  const message = `${status.message ?? 'Cloud workspace mode is enabled but unavailable.'}${details}`
  const fail = (): Promise<never> => Promise.reject(new CloudModeUnavailableError(message.trim()))
  // Every API namespace and method resolves to a callable proxy that rejects
  // with the same configuration error, so no cloud call can silently fall back
  // to Browser Demo/localStorage data.
  const makeProxy = (): unknown =>
    new Proxy(function blockedCloudMethod() {}, {
      get: (_target, property) => {
        if (property === 'then' || typeof property === 'symbol') return undefined
        return makeProxy()
      },
      apply: () => fail(),
    })
  return makeProxy() as AdvocateDeskApi
}

let blockedCloudApi: AdvocateDeskApi | null = null

export function getApi(): AdvocateDeskApi {
  if (typeof window !== 'undefined' && window.advocateDesk) {
    return window.advocateDesk
  }
  const mode = getWebWorkspaceMode()
  if (mode === 'cloud') {
    return getCloudApi()
  }
  if (mode === 'cloud-blocked') {
    if (!blockedCloudApi) blockedCloudApi = createBlockedCloudApi()
    return blockedCloudApi
  }
  return getWebPreviewApi()
}

export function errorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Something went wrong. Please try again.'
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, '')
    .replace(/^Error:\s*/i, '')
    .trim()
}
