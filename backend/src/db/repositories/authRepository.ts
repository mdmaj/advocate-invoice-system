import crypto from 'node:crypto'
import { persistDatabase } from '../connection.js'
import { readRawSection, writeRawSection } from './settingsRepository.js'
import type { AuthStatus } from '@advocatedesk/shared'

interface StoredSecurity {
  lockEnabled?: boolean
  pinHash?: string
  pinSalt?: string
}

let locked = false
let initialized = false

function readSecurity(): StoredSecurity {
  return readRawSection<StoredSecurity>('security', { lockEnabled: false })
}

function hashPin(pin: string, salt: string): string {
  return crypto.scryptSync(pin, salt, 64).toString('hex')
}

function validatePin(pin: unknown): string {
  if (typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) {
    throw new Error('Administrator PIN must be 4 to 8 digits.')
  }
  return pin
}

export function initializeLockState(): void {
  if (initialized) return
  const security = readSecurity()
  locked = Boolean(security.lockEnabled && security.pinHash)
  initialized = true
}

export function getAuthStatus(): AuthStatus {
  initializeLockState()
  const security = readSecurity()
  const hasPin = Boolean(security.pinHash)
  return {
    hasPin,
    lockEnabled: Boolean(security.lockEnabled && hasPin),
    locked: Boolean(locked && hasPin),
  }
}

export function isAppLocked(): boolean {
  return getAuthStatus().locked
}

export function unlockApp(pin: unknown): AuthStatus {
  initializeLockState()
  const security = readSecurity()
  if (!security.pinHash || !security.pinSalt) {
    locked = false
    return getAuthStatus()
  }
  const candidate = validatePin(pin)
  const hash = hashPin(candidate, security.pinSalt)
  const expected = Buffer.from(security.pinHash, 'hex')
  const actual = Buffer.from(hash, 'hex')
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    throw new Error('Incorrect administrator PIN.')
  }
  locked = false
  return getAuthStatus()
}

export function lockApp(): AuthStatus {
  initializeLockState()
  const security = readSecurity()
  locked = Boolean(security.pinHash && security.lockEnabled)
  return getAuthStatus()
}

export function setPin(pin: unknown, currentPin?: unknown): AuthStatus {
  initializeLockState()
  const security = readSecurity()
  if (security.pinHash && security.pinSalt) {
    const current = validatePin(currentPin)
    const hash = Buffer.from(hashPin(current, security.pinSalt), 'hex')
    const expected = Buffer.from(security.pinHash, 'hex')
    if (hash.length !== expected.length || !crypto.timingSafeEqual(hash, expected)) {
      throw new Error('Current administrator PIN is incorrect.')
    }
  }
  const nextPin = validatePin(pin)
  const salt = crypto.randomBytes(16).toString('hex')
  writeRawSection('security', {
    lockEnabled: true,
    pinHash: hashPin(nextPin, salt),
    pinSalt: salt,
  })
  locked = false
  persistDatabase()
  return getAuthStatus()
}

export function disableLock(currentPin: unknown): AuthStatus {
  initializeLockState()
  const security = readSecurity()
  if (security.pinHash && security.pinSalt) {
    const current = validatePin(currentPin)
    const hash = Buffer.from(hashPin(current, security.pinSalt), 'hex')
    const expected = Buffer.from(security.pinHash, 'hex')
    if (hash.length !== expected.length || !crypto.timingSafeEqual(hash, expected)) {
      throw new Error('Current administrator PIN is incorrect.')
    }
  }
  writeRawSection('security', { lockEnabled: false })
  locked = false
  persistDatabase()
  return getAuthStatus()
}

export function requireAdminUnlocked(): void {
  const status = getAuthStatus()
  if (status.locked) throw new Error('The application is locked. Unlock with the administrator PIN first.')
}

export function getSecurityMeta(): { hasPin: boolean; lockEnabled: boolean } {
  const security = readSecurity()
  return { hasPin: Boolean(security.pinHash), lockEnabled: Boolean(security.lockEnabled && security.pinHash) }
}
