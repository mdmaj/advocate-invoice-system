import type { AdvocateDeskApi } from '../types/api'
import { getWebPreviewApi } from './webPreviewApi'

/**
 * The Electron preload bridge is injected before the renderer starts. When it
 * is absent we are running in a plain browser (for example on Vercel) and fall
 * back to the read-only Web Preview adapter instead of throwing.
 */
export function isWebPreviewMode(): boolean {
  return typeof window === 'undefined' || !window.advocateDesk
}

export function getApi(): AdvocateDeskApi {
  if (typeof window !== 'undefined' && window.advocateDesk) {
    return window.advocateDesk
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
