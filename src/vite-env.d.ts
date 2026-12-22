/// <reference types="vite/client" />

import type { AdvocateDeskApi } from './types/api'

declare global {
  interface Window {
    advocateDesk?: AdvocateDeskApi
  }
}

export {}
