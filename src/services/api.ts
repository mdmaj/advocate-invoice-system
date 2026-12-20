import type { AdvocateDeskApi } from '../types/api'

export function getApi(): AdvocateDeskApi {
  if (typeof window === 'undefined' || !window.advocateDesk) {
    throw new Error(
      'The AdvocateDesk desktop bridge is not available. Please launch the application through Electron.',
    )
  }
  return window.advocateDesk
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
