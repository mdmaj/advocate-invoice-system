import { getApp, getApps, initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app'
import { browserLocalPersistence, getAuth, setPersistence, type Auth } from 'firebase/auth'
import { CloudAccessDeniedError, CloudAuthenticationError, CloudNetworkError } from './cloudErrors'

function readViteEnv(): Record<string, string | undefined> {
  try {
    return (import.meta.env as Record<string, string | undefined> | undefined) ?? {}
  } catch {
    return {}
  }
}

const viteEnv = readViteEnv()

const rawFirebaseConfig = {
  apiKey: viteEnv.VITE_FIREBASE_API_KEY,
  authDomain: viteEnv.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: viteEnv.VITE_FIREBASE_PROJECT_ID,
  storageBucket: viteEnv.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: viteEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: viteEnv.VITE_FIREBASE_APP_ID,
  measurementId: viteEnv.VITE_FIREBASE_MEASUREMENT_ID,
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

const firebaseConfig: FirebaseOptions = {
  apiKey: trimmed(rawFirebaseConfig.apiKey),
  authDomain: trimmed(rawFirebaseConfig.authDomain),
  projectId: trimmed(rawFirebaseConfig.projectId),
  storageBucket: trimmed(rawFirebaseConfig.storageBucket),
  messagingSenderId: trimmed(rawFirebaseConfig.messagingSenderId),
  appId: trimmed(rawFirebaseConfig.appId),
  measurementId: trimmed(rawFirebaseConfig.measurementId) || undefined,
}

const requiredEnvVars: { name: string; value: string }[] = [
  { name: 'VITE_FIREBASE_API_KEY', value: firebaseConfig.apiKey ?? '' },
  { name: 'VITE_FIREBASE_AUTH_DOMAIN', value: firebaseConfig.authDomain ?? '' },
  { name: 'VITE_FIREBASE_PROJECT_ID', value: firebaseConfig.projectId ?? '' },
  { name: 'VITE_FIREBASE_APP_ID', value: firebaseConfig.appId ?? '' },
]

export const firebaseMissingEnvVars = requiredEnvVars.filter((item) => !item.value).map((item) => item.name)

export const isFirebaseConfigured = firebaseMissingEnvVars.length === 0

export function getFirebaseProjectId(): string {
  return firebaseConfig.projectId ?? ''
}

let firebaseApp: FirebaseApp | null = null
let firebaseAuth: Auth | null = null

export function getFirebaseApp(): FirebaseApp {
  if (firebaseApp) return firebaseApp
  if (!isFirebaseConfigured) {
    throw new Error('Firebase Authentication is not configured. Add the required VITE_FIREBASE_* values to frontend/.env.')
  }
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig)
  return firebaseApp
}

export function getFirebaseAuth(): Auth {
  if (firebaseAuth) return firebaseAuth
  if (!isFirebaseConfigured) {
    throw new Error('Firebase Authentication is not configured. Add the required VITE_FIREBASE_* values to frontend/.env.')
  }
  firebaseAuth = getAuth(getFirebaseApp())
  return firebaseAuth
}

/**
 * Explicitly request persistent local browser storage so a previously
 * authenticated user can restore their Firebase session after restarting,
 * including while offline.
 */
export async function ensureFirebasePersistence(auth: Auth): Promise<void> {
  try {
    await setPersistence(auth, browserLocalPersistence)
  } catch (error) {
    console.warn('Unable to enable persistent Firebase authentication storage:', error)
  }
}

/**
 * Lightweight reachability probe used only when a local offline session cache
 * exists but Firebase did not restore a user session. A no-cors request returns
 * an opaque response when the network is usable and rejects when it is not.
 */
export async function probeFirebaseReachability(timeoutMs = 4000): Promise<boolean> {
  if (typeof fetch !== 'function') return false
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    await fetch('https://identitytoolkit.googleapis.com/', {
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal,
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}

/** Decodes JWT claims for client-side preflight only; Supabase verifies the signature. */
export function decodeFirebaseIdTokenPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const decoded = decodeURIComponent(
      Array.from(atob(padded))
        .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    )
    const parsed: unknown = JSON.parse(decoded)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/**
 * Supabase Third-Party Auth reads the Firebase custom claim `role` to choose
 * the Postgres role. Firebase ID tokens omit it by default, which makes
 * Supabase use `anon`; our RLS grants only to `authenticated`, so the claim is
 * mandatory for all three workspace owners as documented by Supabase.
 */
export function firebaseTokenHasAuthenticatedRole(token: string): boolean {
  return decodeFirebaseIdTokenPayload(token)?.role === 'authenticated'
}

/**
 * Returns a Firebase ID token for Supabase Third-Party Auth requests.
 *
 * Cloud workspace operations require a live Firebase session and an internet
 * connection. Writes pass `forceRefresh: true` so a cached/offline session can
 * never authorize a shared-workspace mutation. There is deliberately no
 * fallback to localStorage Browser Demo data.
 */
export async function getFirebaseIdToken(options: { forceRefresh?: boolean } = {}): Promise<string> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new CloudNetworkError(
      'You are offline. The shared cloud workspace requires an internet connection and live Firebase sign-in.',
    )
  }
  if (!isFirebaseConfigured) {
    throw new CloudAuthenticationError(
      'Firebase Authentication is not configured for the cloud workspace. Add the required VITE_FIREBASE_* values and rebuild.',
    )
  }
  const user = getFirebaseAuth().currentUser
  if (!user) {
    throw new CloudAuthenticationError(
      'Sign in with Firebase to access the shared cloud workspace. Cloud mode never falls back to local Browser Demo data.',
    )
  }
  let token: string
  try {
    token = await user.getIdToken(Boolean(options.forceRefresh))
    // Claims assigned by a server-side Admin SDK script do not appear in an
    // already-cached ID token. Force one token refresh before rejecting so an
    // existing signed-in owner picks up the new custom claim without signing
    // out; non-approved accounts still remain blocked.
    if (!firebaseTokenHasAuthenticatedRole(token) && !options.forceRefresh) {
      token = await user.getIdToken(true)
    }
  } catch (error) {
    logFirebaseAuthError('Cloud ID token', error)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new CloudNetworkError(
        'You are offline. The shared cloud workspace requires an internet connection and live Firebase sign-in.',
      )
    }
    throw new CloudAuthenticationError(
      'Unable to verify your live Firebase session. Check your internet connection and sign in again.',
    )
  }
  if (!firebaseTokenHasAuthenticatedRole(token)) {
    throw new CloudAccessDeniedError(
      'Your Firebase account is signed in, but its ID token lacks the custom claim role="authenticated" required by Supabase Third-Party Auth. Assign that custom claim to this Firebase user, then sign out and sign in again (or refresh the token) before using the shared cloud workspace.',
    )
  }
  return token
}

export class FirebaseAuthError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'FirebaseAuthError'
    this.code = code
  }
}

export function getFirebaseAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code
  }
  return ''
}

export function logFirebaseAuthError(context: string, error: unknown): string {
  const code = getFirebaseAuthErrorCode(error)
  // Log only the sanitized code so credentials never reach logs.
  console.warn(`[Firebase Auth] ${context} failed with code: ${code || 'unknown'}`)
  return code
}

export function createFirebaseAuthError(error: unknown): FirebaseAuthError {
  return new FirebaseAuthError(getFirebaseAuthErrorCode(error), mapFirebaseAuthError(error))
}

export function mapFirebaseAuthError(error: unknown): string {
  const code = getFirebaseAuthErrorCode(error)
  switch (code) {
    case 'auth/invalid-email':
      return 'Enter a valid email address.'
    case 'auth/missing-email':
      return 'Enter your email address.'
    case 'auth/missing-password':
      return 'Enter your password.'
    case 'auth/invalid-credential':
      return 'Email or password is incorrect, or no Firebase account exists for this email in the configured Firebase project. If you have not created the account yet, add the user in Firebase Console → Authentication → Users.'
    case 'auth/wrong-password':
      return 'The password for this Firebase account is incorrect. Check the password and try again.'
    case 'auth/user-not-found':
      return 'No Firebase account was found for this email address. Check the email or create the user in Firebase Console → Authentication → Users.'
    case 'auth/user-disabled':
      return 'This Firebase account has been disabled in Firebase Authentication.'
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Wait a few minutes and try again.'
    case 'auth/network-request-failed':
      return 'Unable to reach Firebase Authentication. Check your internet connection. Previously signed-in users can continue offline.'
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not enabled for this Firebase project. Enable it in Firebase Console → Authentication → Sign-in method → Email/Password.'
    case 'auth/configuration-not-found':
      return 'Firebase Authentication is not initialized for this project yet. Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method.'
    case 'auth/web-storage-unsupported':
      return 'Persistent sign-in storage is unavailable in this environment.'
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    case 'auth/invalid-api-key':
      return 'Firebase API key is invalid for this project. Check VITE_FIREBASE_API_KEY in frontend/.env and rebuild or restart the app.'
    case 'auth/app-deleted':
      return 'The configured Firebase app or project is no longer available. Check the Firebase project settings.'
    case 'auth/unauthorized-domain':
      return 'This application domain is not authorized for Firebase Authentication. Add it to Authentication → Settings → Authorized domains in Firebase Console.'
    case 'auth/quota-exceeded':
      return 'Firebase Authentication quota was exceeded. Wait a few minutes and try again.'
    case 'auth/multi-factor-auth-required':
      return 'This account requires multi-factor authentication, which is not supported by this sign-in screen yet.'
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.'
    case 'auth/internal-error':
      return 'Firebase Authentication returned an unexpected error. Please try again.'
    default: {
      const raw = error instanceof Error ? error.message.replace(/^Firebase:\s*/i, '').trim() : ''
      return raw || 'Sign-in failed due to an unexpected Firebase Authentication error. Please try again.'
    }
  }
}
