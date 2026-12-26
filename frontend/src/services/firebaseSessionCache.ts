/**
 * Small local marker recorded after a successful Firebase sign-in. It contains
 * no tokens or credentials; the Firebase SDK keeps the actual refresh token in
 * its own persistent storage. The marker lets a previously authenticated local
 * user reopen AdvocateDesk when Firebase's persisted session cannot be read
 * while the computer is offline.
 */
export const FIREBASE_SESSION_CACHE_KEY = 'advocatedesk.firebase.session.v1'

export interface CachedFirebaseSession {
  version: 1
  uid: string
  email: string
  projectId: string
  signedInAt: string
  lastSeenAt: string
}

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {
    // Storage may be unavailable in restricted environments.
  }
  return null
}

function parseSession(raw: string | null, projectId: string): CachedFirebaseSession | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<CachedFirebaseSession> | null
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.email !== 'string' ||
      typeof parsed.projectId !== 'string' ||
      parsed.projectId !== projectId
    ) {
      return null
    }
    return {
      version: 1,
      uid: parsed.uid,
      email: parsed.email,
      projectId: parsed.projectId,
      signedInAt: typeof parsed.signedInAt === 'string' ? parsed.signedInAt : new Date().toISOString(),
      lastSeenAt: typeof parsed.lastSeenAt === 'string' ? parsed.lastSeenAt : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

export function readCachedFirebaseSession(
  projectId: string,
  storage: StorageLike | null = defaultStorage(),
): CachedFirebaseSession | null {
  if (!storage || !projectId) return null
  try {
    return parseSession(storage.getItem(FIREBASE_SESSION_CACHE_KEY), projectId)
  } catch {
    return null
  }
}

export function saveCachedFirebaseSession(
  user: { uid: string; email: string | null },
  projectId: string,
  storage: StorageLike | null = defaultStorage(),
): CachedFirebaseSession | null {
  if (!storage || !projectId || !user.uid) return null
  const now = new Date().toISOString()
  const existing = readCachedFirebaseSession(projectId, storage)
  const session: CachedFirebaseSession = {
    version: 1,
    uid: user.uid,
    email: user.email ?? (existing?.uid === user.uid ? existing.email : ''),
    projectId,
    signedInAt: existing?.uid === user.uid ? existing.signedInAt : now,
    lastSeenAt: now,
  }
  try {
    storage.setItem(FIREBASE_SESSION_CACHE_KEY, JSON.stringify(session))
    return session
  } catch {
    return null
  }
}

export function clearCachedFirebaseSession(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return
  try {
    storage.removeItem(FIREBASE_SESSION_CACHE_KEY)
  } catch {
    // Ignore storage failures during sign-out; in-memory state still clears.
  }
}
