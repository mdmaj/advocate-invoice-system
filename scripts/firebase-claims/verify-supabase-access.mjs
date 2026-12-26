#!/usr/bin/env node
/**
 * Read-only live verification of Supabase PostgREST and Storage access using
 * real Firebase ID tokens.
 *
 * This script NEVER mutates Supabase schema, data, Storage objects or policies.
 * It performs only read/list requests:
 *   - PostgREST: GET workspace_members rows and POST /rpc/cloud_check_access
 *     (the RPC is a read-only membership check).
 *   - Storage API separately:
 *     - POST /storage/v1/object/list/invoice-pdfs to list object metadata.
 *       A private empty bucket legitimately returns HTTP 200 with [] here, so
 *       this is checked only for zero leaked entries, never as proof of denial.
 *     - POST /storage/v1/object/upload/sign/invoice-pdfs/<current-pdf-path>
 *       to test the Storage INSERT authorization/RLS path. It only asks for a
 *       signed upload URL and never uploads bytes or creates an object.
 *
 * Principals checked:
 *   - anonymous (publishable apikey only)
 *   - each approved owner (Firebase ID token with role="authenticated")
 *   - optional non-member Firebase user supplied with --non-member-uid
 *
 * Tokens, keys, emails, object paths and business rows are never printed;
 * only HTTP statuses, counts, booleans and sanitized error snippets are shown.
 */
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { getAuth } from 'firebase-admin/auth'
import {
  APPROVED_OWNERS,
  APPROVED_OWNER_UIDS,
  EXPECTED_PROJECT_ID,
  REQUIRED_ROLE,
  formatSafeError,
  initializeAdminApp,
  parseProjectArg,
  readFirebaseApiKey,
  readSupabasePublishableKey,
  redactText,
} from './lib/firebase-admin.mjs'

export function parseArgs(argv) {
  let supabaseUrl
  let nonMemberUid
  const projectArgv = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') return { help: true }
    if (arg === '--supabase-url') {
      supabaseUrl = argv[index + 1]
      if (!supabaseUrl || supabaseUrl.startsWith('--')) throw new Error('--supabase-url requires a value.')
      index += 1
      continue
    }
    if (arg.startsWith('--supabase-url=')) {
      supabaseUrl = arg.slice('--supabase-url='.length)
      if (!supabaseUrl) throw new Error('--supabase-url requires a value.')
      continue
    }
    if (arg === '--non-member-uid') {
      nonMemberUid = argv[index + 1]
      if (!nonMemberUid || nonMemberUid.startsWith('--')) throw new Error('--non-member-uid requires a value.')
      index += 1
      continue
    }
    if (arg.startsWith('--non-member-uid=')) {
      nonMemberUid = arg.slice('--non-member-uid='.length)
      if (!nonMemberUid) throw new Error('--non-member-uid requires a value.')
      continue
    }
    projectArgv.push(arg)
  }
  const projectId = parseProjectArg(projectArgv)
  const rawUrl = supabaseUrl || process.env.SUPABASE_URL || ''
  if (!rawUrl) {
    throw new Error('A Supabase project URL is required. Supply --supabase-url https://<project-ref>.supabase.co or set SUPABASE_URL.')
  }
  const url = rawUrl.trim().replace(/\/+$/, '')
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    throw new Error('Supabase URL must be an https://<project-ref>.supabase.co project URL.')
  }
  if (nonMemberUid && APPROVED_OWNER_UIDS.has(nonMemberUid)) {
    throw new Error('--non-member-uid must not be one of the approved owner UIDs.')
  }
  return { help: false, projectId, supabaseUrl: url, nonMemberUid }
}

function printUsage() {
  console.log(`AdvocateDesk live Supabase read-only access verification

Usage (from repository root):
  npm run firebase:verify-supabase -- --project ${EXPECTED_PROJECT_ID} \\
    --supabase-url https://<project-ref>.supabase.co \\
    [--non-member-uid <existing Firebase UID>]
  npm --prefix scripts/firebase-claims run verify:supabase -- --project ${EXPECTED_PROJECT_ID} ...

The Supabase publishable key is read from SUPABASE_PUBLISHABLE_KEY,
VITE_SUPABASE_PUBLISHABLE_KEY, VITE_SUPABASE_ANON_KEY, or frontend/.env
(VITE_SUPABASE_PUBLISHABLE_KEY, with VITE_SUPABASE_ANON_KEY as alias). Never
pass a secret/service key.
The script makes only read-only PostgREST GET/RPC, Storage list and
signed-upload-authorization requests (never an upload, so no Storage object is
created) and never prints complete Firebase ID tokens, keys, emails or business
rows.`)
}

async function safeErrorMessage(response) {
  let text = ''
  try {
    text = await response.text()
  } catch {
    return ''
  }
  if (!text) return ''
  try {
    const parsed = JSON.parse(text)
    const message = parsed?.message || parsed?.error_description || parsed?.error?.message || parsed?.error
    if (typeof message === 'string') return redactText(message)
  } catch {
    // Non-JSON error body.
  }
  return redactText(text)
}

async function exchangeCustomToken(uid, apiKey) {
  const auth = getAuthForTokens()
  const customToken = await auth.createCustomToken(uid)
  let response
  try {
    response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: customToken, returnSecureToken: true }),
      },
    )
  } catch (error) {
    throw new Error(`Identity Toolkit request failed: ${redactText(error?.message ?? 'network error')}`)
  }
  if (!response.ok) {
    const safe = await safeErrorMessage(response)
    throw new Error(`Identity Toolkit token exchange failed (HTTP ${response.status}${safe ? `: ${safe}` : ''})`)
  }
  const body = await response.json()
  if (!body || typeof body.idToken !== 'string' || !body.idToken) {
    throw new Error('Identity Toolkit response did not include an ID token.')
  }
  return body.idToken
}

let tokenAuth = null
function getAuthForTokens() {
  if (!tokenAuth) throw new Error('Admin auth was not initialized before token exchange.')
  return tokenAuth
}

async function postgrestTableCheck(supabaseUrl, publishableKey, token) {
  const headers = {
    apikey: publishableKey,
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  // workspace_members contains the three seeded active owners, so this proves
  // owner reads return rows and non-member RLS returns zero rows even before
  // any business data is imported.
  const response = await fetch(
    `${supabaseUrl}/rest/v1/workspace_members?select=workspace_id&limit=5`,
    { headers },
  )
  if (response.ok) {
    let rows = null
    try {
      const body = await response.json()
      rows = Array.isArray(body) ? body.length : null
    } catch {
      rows = null
    }
    return { status: response.status, ok: true, rowsReturned: rows }
  }
  const error = await safeErrorMessage(response)
  return { status: response.status, ok: false, error: error || null }
}

async function postgrestRpcCheck(supabaseUrl, publishableKey, token) {
  const headers = {
    apikey: publishableKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/cloud_check_access`, {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  })
  if (response.ok) {
    let body = null
    try {
      body = await response.json()
    } catch {
      body = null
    }
    return {
      status: response.status,
      ok: true,
      memberCheckPassed: body?.ok === true,
      memberRole: body?.role === 'owner' || body?.role === 'member' ? body.role : null,
    }
  }
  const error = await safeErrorMessage(response)
  return { status: response.status, ok: false, error: error || null }
}

async function storageListCheck(supabaseUrl, publishableKey, token) {
  const headers = {
    apikey: publishableKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(`${supabaseUrl}/storage/v1/object/list/invoice-pdfs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      prefix: 'advocatedesk/invoices',
      limit: 1,
      offset: 0,
      sortBy: { column: 'name', order: 'asc' },
    }),
  })
  if (response.ok) {
    let entries = null
    try {
      const body = await response.json()
      entries = Array.isArray(body) ? body.length : null
    } catch {
      entries = null
    }
    return { status: response.status, ok: true, entriesReturned: entries }
  }
  const error = await safeErrorMessage(response)
  return { status: response.status, ok: false, error: error || null }
}

// Matches the current-invoice upload policy path shape. This path is used only
// to request signed-upload authorization; no upload request is ever sent.
const STORAGE_UPLOAD_AUTHORIZATION_PROBE_PATH =
  `advocatedesk/invoices/7/current/0-${'0'.repeat(64)}.pdf`

async function storageUploadAuthorizationCheck(supabaseUrl, publishableKey, token) {
  const headers = {
    apikey: publishableKey,
    Accept: 'application/json',
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(
    `${supabaseUrl}/storage/v1/object/upload/sign/invoice-pdfs/${STORAGE_UPLOAD_AUTHORIZATION_PROBE_PATH}`,
    { method: 'POST', headers },
  )
  if (response.ok) {
    // Never retain or log the signed URL/token body. No object is created
    // unless that URL is used for an upload, which this verifier never does.
    await response.arrayBuffer().catch(() => undefined)
    return { status: response.status, ok: true, denied: false }
  }
  let body = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  const denied = isStorageAuthorizationDenied(response.status, body)
  const rawMessage =
    typeof body?.message === 'string'
      ? body.message
      : typeof body?.error === 'string'
        ? body.error
        : ''
  return {
    status: response.status,
    ok: false,
    denied,
    ...(rawMessage ? { error: redactText(rawMessage) } : {}),
  }
}

export function isAccessDeniedResult(result) {
  if (!result || result.ok === true) return false
  if (result.status === 401 || result.status === 403) return true
  if (result.status === 400) {
    const error = typeof result.error === 'string' ? result.error : ''
    return /row-level security|permission denied|not an active|insufficient privilege/i.test(error)
  }
  return false
}

export function isStorageAuthorizationDenied(httpStatus, body) {
  if (httpStatus >= 200 && httpStatus < 300) return false
  if (httpStatus === 401 || httpStatus === 403) return true
  if (!body || typeof body !== 'object') return false
  const bodyStatus = Number(body.statusCode)
  const code = typeof body.code === 'string' ? body.code : ''
  const message = typeof body.message === 'string' ? body.message : ''
  if (
    (bodyStatus === 401 || bodyStatus === 403) &&
    (code === 'AccessDenied' || /row-level security|unauthorized|permission/i.test(message))
  ) {
    return true
  }
  return code === 'AccessDenied' && /row-level security|unauthorized|permission/i.test(message)
}

export function postgrestTableDidNotLeak(result) {
  if (!result) return false
  if (result.ok === true && result.status === 200) return result.rowsReturned === 0
  return isAccessDeniedResult(result)
}

export function storageListDidNotLeak(result) {
  if (!result) return false
  if (result.ok === true && result.status === 200) return result.entriesReturned === 0
  return isAccessDeniedResult(result)
}

export function isStorageUploadAuthorizationDenied(result) {
  return Boolean(result) && result.ok === false && result.denied === true
}

export function isStorageUploadAuthorizationAllowed(result) {
  return Boolean(result) && result.status === 200 && result.ok === true && result.denied === false
}

function deniedStatus(result) {
  return isAccessDeniedResult(result)
}

async function run({ projectId, supabaseUrl, nonMemberUid }) {
  const publishableKey = readSupabasePublishableKey()
  if (!publishableKey) {
    throw new Error('Supabase publishable key is unavailable. Set SUPABASE_PUBLISHABLE_KEY or ensure frontend/.env has VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).')
  }
  if (!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(publishableKey)) {
    throw new Error('Refusing to run: Supabase key must be a publishable key (sb_publishable_...), never a secret/service key.')
  }
  const apiKey = readFirebaseApiKey()
  if (!apiKey) {
    throw new Error('Firebase Web API key is unavailable. Set FIREBASE_API_KEY or ensure frontend/.env has VITE_FIREBASE_API_KEY.')
  }

  const app = initializeAdminApp(projectId, 'advocatedesk-supabase-access-verify')
  tokenAuth = getAuth(app)

  const principalResults = []

  // Anonymous principal: publishable key only, no Firebase bearer token.
  principalResults.push({
    principal: 'anonymous',
    roleClaim: null,
    postgrestRead: await postgrestTableCheck(supabaseUrl, publishableKey, null),
    postgrestRpc: await postgrestRpcCheck(supabaseUrl, publishableKey, null),
    storageList: await storageListCheck(supabaseUrl, publishableKey, null),
    storageUploadSign: await storageUploadAuthorizationCheck(supabaseUrl, publishableKey, null),
  })

  for (const owner of APPROVED_OWNERS) {
    const user = await tokenAuth.getUser(owner.uid)
    if (user.disabled === true) {
      principalResults.push({
        principal: owner.label,
        uid: owner.uid,
        roleClaim: null,
        error: 'approved owner is disabled',
      })
      continue
    }
    if (user.customClaims?.role !== REQUIRED_ROLE) {
      principalResults.push({
        principal: owner.label,
        uid: owner.uid,
        roleClaim: null,
        error: `custom claim role="${REQUIRED_ROLE}" is not assigned`,
      })
      continue
    }
    try {
      const token = await exchangeCustomToken(owner.uid, apiKey)
      const verified = await tokenAuth.verifyIdToken(token, true)
      if (verified.sub !== owner.uid || verified.role !== REQUIRED_ROLE) {
        throw new Error('Verified Firebase ID token claims did not match the approved owner.')
      }
      principalResults.push({
        principal: owner.label,
        uid: owner.uid,
        roleClaim: verified.role,
        postgrestRead: await postgrestTableCheck(supabaseUrl, publishableKey, token),
        postgrestRpc: await postgrestRpcCheck(supabaseUrl, publishableKey, token),
        storageList: await storageListCheck(supabaseUrl, publishableKey, token),
        storageUploadSign: await storageUploadAuthorizationCheck(supabaseUrl, publishableKey, token),
      })
    } catch (error) {
      principalResults.push({
        principal: owner.label,
        uid: owner.uid,
        roleClaim: null,
        error: redactText(error instanceof Error ? error.message : String(error)),
      })
    }
  }

  if (nonMemberUid) {
    try {
      const user = await tokenAuth.getUser(nonMemberUid)
      if (user.disabled === true) throw new Error('non-member user is disabled')
      if (user.customClaims?.role) {
        throw new Error('non-member user unexpectedly has a role custom claim; refusing to mint a verification token')
      }
      const token = await exchangeCustomToken(nonMemberUid, apiKey)
      const verified = await tokenAuth.verifyIdToken(token, true)
      if (verified.sub !== nonMemberUid) throw new Error('Verified non-member token subject mismatch.')
      principalResults.push({
        principal: 'non-member',
        uid: verified.sub,
        roleClaim: typeof verified.role === 'string' ? verified.role : null,
        postgrestRead: await postgrestTableCheck(supabaseUrl, publishableKey, token),
        postgrestRpc: await postgrestRpcCheck(supabaseUrl, publishableKey, token),
        storageList: await storageListCheck(supabaseUrl, publishableKey, token),
        storageUploadSign: await storageUploadAuthorizationCheck(supabaseUrl, publishableKey, token),
      })
    } catch (error) {
      principalResults.push({
        principal: 'non-member',
        uid: nonMemberUid,
        roleClaim: null,
        error: redactText(error instanceof Error ? error.message : String(error)),
      })
    }
  }

  const anonymous = principalResults.find((item) => item.principal === 'anonymous')
  const owners = principalResults.filter((item) => item.principal.startsWith('approved owner'))
  const nonMember = principalResults.find((item) => item.principal === 'non-member')

  const checks = {
    anonymousPostgrestTableNoLeak: postgrestTableDidNotLeak(anonymous?.postgrestRead),
    anonymousPostgrestRpcDenied: isAccessDeniedResult(anonymous?.postgrestRpc),
    anonymousStorageListNoLeak: storageListDidNotLeak(anonymous?.storageList),
    anonymousStorageUploadDenied: isStorageUploadAuthorizationDenied(anonymous?.storageUploadSign),
    ownersPostgrestAllowed:
      owners.length === APPROVED_OWNERS.length &&
      owners.every(
        (owner) =>
          owner.postgrestRead?.status === 200 &&
          Number(owner.postgrestRead?.rowsReturned) > 0 &&
          owner.postgrestRpc?.status === 200 &&
          owner.postgrestRpc?.memberCheckPassed === true,
      ),
    ownersStorageReadAllowed:
      owners.length === APPROVED_OWNERS.length &&
      owners.every(
        (owner) =>
          owner.storageList?.status === 200 &&
          owner.storageList?.ok === true &&
          Number.isInteger(owner.storageList?.entriesReturned),
      ),
    ownersStorageUploadAllowed:
      owners.length === APPROVED_OWNERS.length &&
      owners.every((owner) => isStorageUploadAuthorizationAllowed(owner.storageUploadSign)),
    ...(nonMember
      ? {
          nonMemberPostgrestTableNoLeak: postgrestTableDidNotLeak(nonMember.postgrestRead),
          nonMemberPostgrestRpcDenied: isAccessDeniedResult(nonMember.postgrestRpc),
          nonMemberStorageListNoLeak: storageListDidNotLeak(nonMember.storageList),
          nonMemberStorageUploadDenied: isStorageUploadAuthorizationDenied(nonMember.storageUploadSign),
        }
      : {}),
  }

  console.log(
    JSON.stringify(
      {
        projectId,
        supabaseUrl,
        readOnly: true,
        requiredClaim: { role: REQUIRED_ROLE },
        checks,
        allPassed: Object.values(checks).every(Boolean),
        principals: principalResults,
        note: 'Only HTTP statuses, counts, booleans and sanitized errors are shown. No tokens, keys, emails, object paths or business rows were logged.',
      },
      null,
      2,
    ),
  )
  if (!Object.values(checks).every(Boolean)) {
    process.exitCode = 1
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    printUsage()
    return
  }
  await run(options)
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isDirectRun) {
  main().catch((error) => {
    console.error(`[ERROR] ${formatSafeError(error)}`)
    process.exitCode = 1
  })
}
