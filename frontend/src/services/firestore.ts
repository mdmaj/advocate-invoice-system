import {
  doc,
  getDoc,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  type Firestore,
} from 'firebase/firestore'
import {
  FIRESTORE_COLLECTIONS,
  FIRESTORE_WORKSPACE_ID,
  FIRESTORE_WORKSPACE_PATH,
  type FirestoreWorkspaceRole,
} from '@advocatedesk/shared'
import { getFirebaseApp, getFirebaseAuth, isFirebaseConfigured } from './firebase'

export type FirestoreCloudStatus =
  | 'not-configured'
  | 'checking'
  | 'connected'
  | 'offline'
  | 'authentication-required'
  | 'access-denied'
  | 'error'

export type FirestoreProbeStatus = Exclude<FirestoreCloudStatus, 'checking'>

export interface FirestoreAuthSnapshot {
  status: 'loading' | 'authenticated' | 'unauthenticated' | 'unconfigured' | 'error'
  mode: 'firebase' | 'offline-cache' | null
  isOnline: boolean
  uid: string | null
}

export interface FirestoreConnectionResult {
  status: FirestoreProbeStatus
  message: string
  workspaceId: string
  checkedAt: string
  role?: FirestoreWorkspaceRole
  code?: string
}

const PROBE_TIMEOUT_MS = 12000

let firestoreClient: Firestore | null = null

class FirestoreProbeTimeoutError extends Error {
  constructor() {
    super('Firestore connectivity probe timed out.')
    this.name = 'FirestoreProbeTimeoutError'
  }
}

function getFirestoreClient(): Firestore {
  if (firestoreClient) return firestoreClient
  const app = getFirebaseApp()
  try {
    // Explicitly use memory-only cache. Persistent Firestore cache is not part
    // of Phase 5A; SQLite remains the primary local database.
    firestoreClient = initializeFirestore(app, { localCache: memoryLocalCache() })
  } catch {
    // Reuse the existing instance if Firestore was already initialized (for
    // example after a development hot reload).
    firestoreClient = getFirestore(app)
  }
  return firestoreClient
}

function result(
  status: FirestoreProbeStatus,
  message: string,
  extra: Partial<Pick<FirestoreConnectionResult, 'role' | 'code'>> = {},
): FirestoreConnectionResult {
  return {
    status,
    message,
    workspaceId: FIRESTORE_WORKSPACE_ID,
    checkedAt: new Date().toISOString(),
    ...extra,
  }
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code
  }
  return ''
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new FirestoreProbeTimeoutError()), timeoutMs)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function mapProbeError(error: unknown): FirestoreConnectionResult {
  if (error instanceof FirestoreProbeTimeoutError) {
    return result('offline', 'Cloud workspace check timed out. Local data remains available.')
  }

  const code = errorCode(error)
  switch (code) {
    case 'permission-denied':
      return result(
        'access-denied',
        'Your account is not an active member of the AdvocateDesk workspace.',
        { code },
      )
    case 'unauthenticated':
      return result(
        'authentication-required',
        'Sign in with a live Firebase session to access the cloud workspace.',
        { code },
      )
    case 'unavailable':
    case 'deadline-exceeded':
    case 'cancelled':
      return result(
        'offline',
        'The cloud workspace is unreachable right now. Local data remains available.',
        { code },
      )
    default:
      console.warn(`[Firestore] Workspace probe failed with code: ${code || 'unknown'}`)
      return result(
        'error',
        'Unable to verify the cloud workspace. Local data remains available.',
        code ? { code } : {},
      )
  }
}

/**
 * Read-only Phase 5A workspace probe.
 *
 * Firestore is only touched when Firebase is configured, the renderer has a
 * genuinely authenticated Firebase session (never an offline-cache session),
 * and the browser reports online. The probe performs real authenticated reads
 * of the workspace and the signed-in user's membership document. It never
 * writes data, attaches listeners, accesses SQLite, or synchronizes records.
 */
export async function checkFirestoreWorkspaceAccess(
  authSnapshot: FirestoreAuthSnapshot,
): Promise<FirestoreConnectionResult> {
  if (!isFirebaseConfigured || authSnapshot.status === 'unconfigured') {
    return result(
      'not-configured',
      'Firebase Web App configuration is missing. Local data remains available.',
    )
  }

  if (authSnapshot.status !== 'authenticated' || !authSnapshot.uid) {
    return result(
      'authentication-required',
      'Sign in with Firebase Authentication to check the cloud workspace.',
    )
  }

  if (authSnapshot.mode !== 'firebase') {
    return authSnapshot.isOnline
      ? result(
          'authentication-required',
          'A live Firebase sign-in is required. Offline-cache sessions cannot access Firestore.',
        )
      : result('offline', 'You are offline. Local data remains available.')
  }

  if (!authSnapshot.isOnline) {
    return result('offline', 'You are offline. Local data remains available.')
  }

  let currentUid = ''
  try {
    const currentUser = getFirebaseAuth().currentUser
    if (!currentUser || currentUser.uid !== authSnapshot.uid) {
      return result(
        'authentication-required',
        'A live Firebase sign-in is required to access the cloud workspace.',
      )
    }
    currentUid = currentUser.uid
  } catch (error) {
    return mapProbeError(error)
  }

  try {
    const db = getFirestoreClient()
    const [workspaceSnapshot, memberSnapshot] = await withTimeout(
      Promise.all([
        getDoc(doc(db, FIRESTORE_WORKSPACE_PATH)),
        getDoc(doc(db, FIRESTORE_WORKSPACE_PATH, FIRESTORE_COLLECTIONS.members, currentUid)),
      ]),
      PROBE_TIMEOUT_MS,
    )

    if (!workspaceSnapshot.exists() || !memberSnapshot.exists()) {
      return result(
        'error',
        'The workspace or membership document is missing. Follow the Firestore workspace bootstrap steps in README.',
      )
    }

    const member = memberSnapshot.data() as { uid?: unknown; role?: unknown; active?: unknown } | undefined
    if (member?.uid !== currentUid || member?.active !== true) {
      return result(
        'access-denied',
        'Your account is not an active member of the AdvocateDesk workspace.',
        { code: 'membership-inactive' },
      )
    }

    const role: FirestoreWorkspaceRole | undefined =
      member.role === 'owner' || member.role === 'member' ? member.role : undefined

    return result(
      'connected',
      'Authenticated read succeeded for the shared AdvocateDesk workspace.',
      role ? { role } : {},
    )
  } catch (error) {
    return mapProbeError(error)
  }
}
