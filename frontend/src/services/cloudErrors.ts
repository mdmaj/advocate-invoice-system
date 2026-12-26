/** Typed errors for the opt-in Supabase shared cloud workspace. */

export class CloudModeUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CloudModeUnavailableError'
  }
}

export class CloudAuthenticationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CloudAuthenticationError'
  }
}

export class CloudAccessDeniedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CloudAccessDeniedError'
  }
}

export class CloudNetworkError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CloudNetworkError'
  }
}

export class CloudRequestError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code = '') {
    super(message)
    this.name = 'CloudRequestError'
    this.status = status
    this.code = code
  }
}
