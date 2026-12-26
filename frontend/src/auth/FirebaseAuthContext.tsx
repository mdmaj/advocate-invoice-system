/* eslint-disable react-refresh/only-export-components -- Auth provider intentionally co-locates its context and hook. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut as firebaseSignOut, type User } from 'firebase/auth'
import {
  createFirebaseAuthError,
  ensureFirebasePersistence,
  firebaseMissingEnvVars,
  getFirebaseAuth,
  getFirebaseProjectId,
  isFirebaseConfigured,
  logFirebaseAuthError,
  mapFirebaseAuthError,
  probeFirebaseReachability,
} from '../services/firebase'
import {
  clearCachedFirebaseSession,
  readCachedFirebaseSession,
  saveCachedFirebaseSession,
} from '../services/firebaseSessionCache'

export type FirebaseAuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unconfigured' | 'error'
export type FirebaseSessionMode = 'firebase' | 'offline-cache'

export interface FirebaseAccount {
  uid: string
  email: string
}

export interface FirebaseAuthState {
  status: FirebaseAuthStatus
  user: FirebaseAccount | null
  mode: FirebaseSessionMode | null
  isOnline: boolean
  error: string | null
  missingEnvVars: string[]
}

interface FirebaseAuthContextValue extends FirebaseAuthState {
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  retry: () => void
}

function browserOnline(): boolean {
  if (typeof navigator === 'undefined') return true
  return navigator.onLine !== false
}

const initialState: FirebaseAuthState = {
  status: isFirebaseConfigured ? 'loading' : 'unconfigured',
  user: null,
  mode: null,
  isOnline: browserOnline(),
  error: null,
  missingEnvVars: firebaseMissingEnvVars,
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null)
const INITIAL_RESTORE_TIMEOUT_MS = 6000

function accountFromUser(user: User, fallbackEmail = ''): FirebaseAccount {
  return { uid: user.uid, email: user.email ?? fallbackEmail }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FirebaseAuthState>(initialState)
  const stateRef = useRef(state)
  stateRef.current = state
  const signingOutRef = useRef(false)
  const [bootNonce, setBootNonce] = useState(0)

  const retry = useCallback(() => {
    setBootNonce((value) => value + 1)
  }, [])

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setState((previous) => ({
        ...previous,
        status: 'unconfigured',
        user: null,
        mode: null,
        error: null,
        missingEnvVars: firebaseMissingEnvVars,
      }))
      return
    }

    let cancelled = false
    let settled = false
    let initialNullStarted = false
    let unsubscribe: () => void = () => undefined
    let initialTimer: ReturnType<typeof setTimeout> | undefined
    const projectId = getFirebaseProjectId()
    const auth = getFirebaseAuth()

    setState((previous) => ({ ...previous, status: 'loading', error: null }))

    const finishInitial = (next: Partial<FirebaseAuthState>) => {
      if (cancelled) return
      settled = true
      if (initialTimer) clearTimeout(initialTimer)
      setState((previous) => ({ ...previous, ...next }))
    }

    const handleUser = (user: User) => {
      if (cancelled) return
      const cached = saveCachedFirebaseSession({ uid: user.uid, email: user.email }, projectId)
      finishInitial({
        status: 'authenticated',
        user: accountFromUser(user, cached?.email),
        mode: 'firebase',
        error: null,
      })
    }

    const resolveWithoutFirebaseUser = async () => {
      if (cancelled || settled || initialNullStarted) return
      initialNullStarted = true
      const cached = readCachedFirebaseSession(projectId)
      if (!cached) {
        finishInitial({ status: 'unauthenticated', user: null, mode: null, error: null })
        return
      }

      const online = browserOnline()
      const reachable = online ? await probeFirebaseReachability() : false
      if (cancelled || settled) return

      if (!online || !reachable) {
        finishInitial({
          status: 'authenticated',
          user: { uid: cached.uid, email: cached.email },
          mode: 'offline-cache',
          error: null,
        })
        return
      }

      // Firebase is reachable and reports no active user session, so the local
      // marker is stale (for example the account was disabled or signed out).
      clearCachedFirebaseSession()
      finishInitial({ status: 'unauthenticated', user: null, mode: null, error: null })
    }

    const handleListenerError = (error: unknown) => {
      if (cancelled) return
      logFirebaseAuthError('Auth state listener', error)
      if (stateRef.current.status === 'authenticated' && stateRef.current.user) {
        if (!browserOnline()) {
          setState((previous) => ({ ...previous, mode: 'offline-cache' }))
        }
        return
      }
      if (readCachedFirebaseSession(projectId)) {
        void resolveWithoutFirebaseUser()
        return
      }
      finishInitial({
        status: 'error',
        user: null,
        mode: null,
        error: mapFirebaseAuthError(error),
      })
    }

    void ensureFirebasePersistence(auth).finally(() => {
      if (cancelled) return
      unsubscribe = onAuthStateChanged(
        auth,
        (user) => {
          if (cancelled) return
          if (user) {
            handleUser(user)
            return
          }
          if (!settled) {
            void resolveWithoutFirebaseUser()
            return
          }
          if (signingOutRef.current) return

          const current = stateRef.current
          if (current.status === 'authenticated' && current.user) {
            if (current.mode === 'offline-cache') return
            if (!browserOnline()) {
              // Firebase temporarily cannot validate the session; retain the
              // previously authenticated local session while offline.
              setState((previous) => ({ ...previous, mode: 'offline-cache' }))
              return
            }
          }

          clearCachedFirebaseSession()
          setState((previous) => ({
            ...previous,
            status: 'unauthenticated',
            user: null,
            mode: null,
            error: null,
          }))
        },
        (error) => handleListenerError(error),
      )
      initialTimer = setTimeout(() => {
        if (!cancelled && !settled) void resolveWithoutFirebaseUser()
      }, INITIAL_RESTORE_TIMEOUT_MS)
    })

    return () => {
      cancelled = true
      if (initialTimer) clearTimeout(initialTimer)
      unsubscribe()
    }
  }, [bootNonce])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const updateOnlineStatus = () => {
      const isOnline = browserOnline()
      setState((previous) => (previous.isOnline === isOnline ? previous : { ...previous, isOnline }))
    }
    window.addEventListener('online', updateOnlineStatus)
    window.addEventListener('offline', updateOnlineStatus)
    return () => {
      window.removeEventListener('online', updateOnlineStatus)
      window.removeEventListener('offline', updateOnlineStatus)
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    if (!isFirebaseConfigured) {
      throw new Error('Firebase Authentication is not configured. Add the required VITE_FIREBASE_* values to frontend/.env.')
    }
    if (!browserOnline()) {
      throw new Error(
        'You are offline. Connect to the internet to sign in. Previously signed-in users can continue using AdvocateDesk offline.',
      )
    }
    const auth = getFirebaseAuth()
    await ensureFirebasePersistence(auth)
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      const cached = saveCachedFirebaseSession(
        { uid: credential.user.uid, email: credential.user.email },
        getFirebaseProjectId(),
      )
      setState((previous) => ({
        ...previous,
        status: 'authenticated',
        user: accountFromUser(credential.user, cached?.email ?? email.trim()),
        mode: 'firebase',
        error: null,
      }))
    } catch (error) {
      logFirebaseAuthError('Sign-in', error)
      throw createFirebaseAuthError(error)
    }
  }, [])

  const signOut = useCallback(async () => {
    signingOutRef.current = true
    clearCachedFirebaseSession()
    try {
      if (isFirebaseConfigured) {
        await firebaseSignOut(getFirebaseAuth())
      }
    } catch {
      // Local sign-out must still succeed if Firebase cannot be reached.
    } finally {
      signingOutRef.current = false
      setState((previous) => ({
        ...previous,
        status: 'unauthenticated',
        user: null,
        mode: null,
        error: null,
      }))
    }
  }, [])

  const value = useMemo<FirebaseAuthContextValue>(
    () => ({ ...state, signIn, signOut, retry }),
    [state, signIn, signOut, retry],
  )

  return <FirebaseAuthContext.Provider value={value}>{children}</FirebaseAuthContext.Provider>
}

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const context = useContext(FirebaseAuthContext)
  if (!context) throw new Error('useFirebaseAuth must be used inside AuthProvider')
  return context
}
