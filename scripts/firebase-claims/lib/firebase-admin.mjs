/**
 * Shared trusted server-side Firebase Admin helpers for AdvocateDesk custom
 * claim provisioning and verification.
 *
 * This folder is intentionally isolated from the application workspaces. It
 * uses Google Application Default Credentials through firebase-admin and never
 * reads, writes, or logs service-account private keys.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { applicationDefault, initializeApp } from 'firebase-admin/app'

export const EXPECTED_PROJECT_ID = 'advocate-invoice-system-42628'
export const REQUIRED_ROLE = 'authenticated'

/**
 * The only Firebase UIDs allowed to receive the Supabase Third-Party Auth
 * `role: "authenticated"` custom claim. Keep this in sync with the three equal
 * approved workspace owners in supabase/migrations and workspace_members.
 */
export const APPROVED_OWNERS = Object.freeze([
  Object.freeze({
    label: 'approved owner 1 (Mazid)',
    uid: 'gptNCK1qxdV9JipddeZZJJvcdig2',
  }),
  Object.freeze({
    label: 'approved owner 2 (Noor Mohammad)',
    uid: 'xUW7KqTF0BTTs0PgNqyN2kyRASK2',
  }),
  Object.freeze({
    label: 'approved owner 3 (Samrin Saniyal)',
    uid: 'Tw9AouwntYdHqzwe2Ds0zDf9dO92',
  }),
])

export const APPROVED_OWNER_UIDS = new Set(APPROVED_OWNERS.map((owner) => owner.uid))

/**
 * Returns a new custom-claims object with the Supabase role claim merged in.
 * Unrelated existing claims are preserved untouched.
 */
export function mergeAuthenticatedRoleClaim(existingClaims) {
  const base =
    existingClaims && typeof existingClaims === 'object' && !Array.isArray(existingClaims)
      ? existingClaims
      : {}
  return { ...base, role: REQUIRED_ROLE }
}

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..')

export function parseProjectArg(argv) {
  let projectArg
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--project') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new Error('--project requires a project ID value.')
      }
      if (projectArg !== undefined && projectArg !== value) {
        throw new Error('--project was supplied more than once with different values.')
      }
      projectArg = value
      index += 1
      continue
    }
    if (arg.startsWith('--project=')) {
      const value = arg.slice('--project='.length)
      if (!value) throw new Error('--project requires a project ID value.')
      if (projectArg !== undefined && projectArg !== value) {
        throw new Error('--project was supplied more than once with different values.')
      }
      projectArg = value
      continue
    }
  }

  const envProject = process.env.FIREBASE_PROJECT_ID?.trim()
  if (projectArg && envProject && projectArg !== envProject) {
    throw new Error('--project and FIREBASE_PROJECT_ID were both supplied with different values.')
  }
  const projectId = projectArg || envProject
  if (!projectId) {
    throw new Error(`A project ID is required. Supply --project ${EXPECTED_PROJECT_ID} or set FIREBASE_PROJECT_ID.`)
  }
  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(`Refusing to run: project ID must exactly match ${EXPECTED_PROJECT_ID}.`)
  }
  return projectId
}

export function initializeAdminApp(projectId, appName) {
  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new Error('Project validation failed before Admin SDK initialization.')
  }
  const app = initializeApp(
    {
      projectId,
      credential: applicationDefault(),
    },
    appName,
  )
  if (app.options.projectId !== EXPECTED_PROJECT_ID) {
    throw new Error('Initialized Admin SDK project ID does not match the expected project.')
  }
  return app
}

export function isAdcUnavailable(error) {
  const message = typeof error?.message === 'string' ? error.message.toLowerCase() : ''
  return (
    message.includes('could not load the default credentials') ||
    message.includes('application default credentials') ||
    message.includes('default credentials were not found') ||
    message.includes('could not determine an access token') ||
    error?.code === 'app/invalid-credential'
  )
}

export function isQuotaProjectDenied(error) {
  const message = typeof error?.message === 'string' ? error.message.toLowerCase() : ''
  return message.includes('user_project_denied') || message.includes('user project denied')
}

export function isPermissionDenied(error) {
  const code = error?.code
  const message = typeof error?.message === 'string' ? error.message.toLowerCase() : ''
  return (
    code === 7 ||
    code === '7' ||
    code === 'permission-denied' ||
    code === 'permission_denied' ||
    code === 'auth/permission-denied' ||
    code === 'auth/insufficient-permission' ||
    message.includes('permission_denied') ||
    message.includes('permission denied') ||
    message.includes('insufficient permissions') ||
    message.includes('insufficient permission')
  )
}

export function redactText(value) {
  return String(value)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted-token]')
    .replace(/\b(access[_-]?token|refresh[_-]?token|id[_-]?token|custom[_-]?token|secret|password|private[_-]?key|authorization|api[_-]?key)\b(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .replace(/[?&]key=[A-Za-z0-9_-]+/gi, '?key=[redacted]')
    .slice(0, 500)
}

/** Reads the public Firebase Web API key from env or frontend/.env without printing it. */
export function readFirebaseApiKey() {
  const fromEnv = (process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim()
  if (fromEnv) return fromEnv

  const envPath = path.join(REPO_ROOT, 'frontend', '.env')
  if (!fs.existsSync(envPath)) return ''
  try {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*VITE_FIREBASE_API_KEY\s*=\s*(.*)\s*$/)
      if (match) {
        return match[1].trim().replace(/^['"]|['"]$/g, '')
      }
    }
  } catch {
    // Fall through to the empty-key error.
  }
  return ''
}

/**
 * Extracts the public Supabase publishable key from an env file. The canonical
 * VITE_SUPABASE_PUBLISHABLE_KEY wins; VITE_SUPABASE_ANON_KEY is accepted as the
 * compatibility alias used by some existing deployments.
 */
export function resolveSupabasePublishableKeyFromEnvText(envText) {
  let canonical = ''
  let alias = ''
  for (const line of String(envText).split(/\r?\n/)) {
    const match = line.match(/^\s*(VITE_SUPABASE_(?:PUBLISHABLE_KEY|ANON_KEY))\s*=\s*(.*)\s*$/)
    if (!match) continue
    const value = match[2].trim().replace(/^['"]|['"]$/g, '')
    if (!value) continue
    if (match[1] === 'VITE_SUPABASE_PUBLISHABLE_KEY') canonical = value
    else alias = value
  }
  return canonical || alias
}

/** Reads the public Supabase publishable key from env or frontend/.env without printing it. */
export function readSupabasePublishableKey() {
  const fromEnv = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim()
  if (fromEnv) return fromEnv

  const envPath = path.join(REPO_ROOT, 'frontend', '.env')
  if (!fs.existsSync(envPath)) return ''
  try {
    return resolveSupabasePublishableKeyFromEnvText(fs.readFileSync(envPath, 'utf8'))
  } catch {
    // Fall through to the empty-key error.
    return ''
  }
}

export function formatSafeError(error, projectId = EXPECTED_PROJECT_ID) {
  if (isAdcUnavailable(error)) {
    return 'Google Application Default Credentials were not available. Run `gcloud auth application-default login` and retry. No credentials were logged.'
  }
  if (isQuotaProjectDenied(error)) {
    return `Firebase Auth rejected the ADC quota project (USER_PROJECT_DENIED), often because ADC still references a deleted project. Run \`gcloud auth application-default set-quota-project ${projectId}\` or set GOOGLE_CLOUD_QUOTA_PROJECT=${projectId}, then retry. No credentials were logged.`
  }
  if (isPermissionDenied(error)) {
    return `The ADC principal lacks a required Firebase Auth IAM permission on project ${projectId} (needs firebaseauth.users.get, firebaseauth.users.list, and firebaseauth.users.update). No credentials were logged.`
  }
  const code = typeof error?.code === 'string' || typeof error?.code === 'number' ? ` (${error.code})` : ''
  const message = typeof error?.message === 'string' ? redactText(error.message) : 'Unexpected error.'
  return `Operation failed${code}: ${message}`
}
