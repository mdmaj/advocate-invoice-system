#!/usr/bin/env node
/**
 * Read-only verification that the approved owners can obtain a real Firebase
 * ID token carrying `role: "authenticated"`.
 *
 * How it works:
 *   - Uses Firebase Admin SDK with ADC to mint a short-lived custom token for
 *     each approved owner UID (no password required, no user writes).
 *   - Exchanges that custom token through Firebase Identity Toolkit using the
 *     public Firebase Web API key from frontend/.env (or FIREBASE_API_KEY).
 *   - Verifies the resulting ID token with Admin SDK (signature, issuer,
 *     audience, expiry, subject) and prints only safe claim metadata.
 *
 * The complete ID token, custom token, refresh token and API key are never
 * logged or written to disk.
 */
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { getAuth } from 'firebase-admin/auth'
import {
  APPROVED_OWNERS,
  EXPECTED_PROJECT_ID,
  REQUIRED_ROLE,
  formatSafeError,
  initializeAdminApp,
  parseProjectArg,
  readFirebaseApiKey,
  redactText,
} from './lib/firebase-admin.mjs'

const STANDARD_CLAIMS = new Set([
  'iss',
  'aud',
  'auth_time',
  'user_id',
  'sub',
  'iat',
  'exp',
  'email',
  'email_verified',
  'phone_number',
  'name',
  'picture',
  'firebase',
  'identities',
  'nonce',
])

export function parseArgs(argv) {
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') return { help: true }
  }
  return { help: false, projectId: parseProjectArg(argv) }
}

function printUsage() {
  console.log(`AdvocateDesk Firebase ID token claim verification (read-only)

Usage (from repository root):
  npm run firebase:verify-token -- --project ${EXPECTED_PROJECT_ID}
  npm --prefix scripts/firebase-claims run verify:token -- --project ${EXPECTED_PROJECT_ID}

Verifies that each approved owner can exchange an Admin-SDK custom token for a
real Firebase ID token whose verified claims include role="${REQUIRED_ROLE}".
The Firebase Web API key is read from FIREBASE_API_KEY, VITE_FIREBASE_API_KEY,
or frontend/.env (VITE_FIREBASE_API_KEY) and is never printed.

Output includes only safe claim metadata (UID, role, issuer/audience/subject
match booleans, custom claim keys, sign-in provider, expiry seconds). Complete
tokens, refresh tokens, emails and personal data are never printed.`)
}

async function safeErrorBody(response) {
  const text = await response.text()
  try {
    const parsed = JSON.parse(text)
    const message = parsed?.error?.message
    return typeof message === 'string' ? redactText(message) : ''
  } catch {
    return ''
  }
}

async function mintIdToken(auth, uid, apiKey) {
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
    const safeMessage = await safeErrorBody(response)
    throw new Error(`Identity Toolkit token exchange failed (HTTP ${response.status}${safeMessage ? `: ${safeMessage}` : ''})`)
  }
  const body = await response.json()
  if (!body || typeof body.idToken !== 'string' || !body.idToken) {
    throw new Error('Identity Toolkit response did not include an ID token.')
  }
  // Return only the in-memory ID token. Refresh token and other response
  // fields are intentionally discarded and never logged.
  return body.idToken
}

function summarizeVerifiedClaims(claims, expectedUid, projectId) {
  const customClaimKeys = Object.keys(claims)
    .filter((key) => !STANDARD_CLAIMS.has(key))
    .sort()
  const now = Math.floor(Date.now() / 1000)
  return {
    uid: claims.sub,
    verified: true,
    role: typeof claims.role === 'string' ? claims.role : null,
    roleMatchesRequired: claims.role === REQUIRED_ROLE,
    subjectMatches: claims.sub === expectedUid,
    issuerMatches: claims.iss === `https://securetoken.google.com/${projectId}`,
    audienceMatches: claims.aud === projectId,
    authTimePresent: Number.isFinite(claims.auth_time),
    issuedAtPresent: Number.isFinite(claims.iat),
    expiresInSeconds: Number.isFinite(claims.exp) ? Math.max(0, claims.exp - now) : null,
    signInProvider: typeof claims.firebase?.sign_in_provider === 'string' ? claims.firebase.sign_in_provider : null,
    customClaimKeys,
  }
}

async function run({ projectId }) {
  const apiKey = readFirebaseApiKey()
  if (!apiKey) {
    throw new Error('Firebase Web API key is unavailable. Set FIREBASE_API_KEY or ensure frontend/.env has VITE_FIREBASE_API_KEY.')
  }
  const app = initializeAdminApp(projectId, 'advocatedesk-id-token-verify')
  const auth = getAuth(app)
  const results = []

  for (const owner of APPROVED_OWNERS) {
    const user = await auth.getUser(owner.uid)
    if (user.disabled === true) {
      results.push({ label: owner.label, uid: owner.uid, verified: false, error: 'approved owner is disabled' })
      continue
    }
    if (user.customClaims?.role !== REQUIRED_ROLE) {
      results.push({
        label: owner.label,
        uid: owner.uid,
        verified: false,
        error: `custom claim role="${REQUIRED_ROLE}" is not assigned yet`,
      })
      continue
    }

    try {
      const idToken = await mintIdToken(auth, owner.uid, apiKey)
      const verifiedClaims = await auth.verifyIdToken(idToken, true)
      const summary = summarizeVerifiedClaims(verifiedClaims, owner.uid, projectId)
      results.push({
        label: owner.label,
        ...summary,
        passed:
          summary.verified &&
          summary.roleMatchesRequired &&
          summary.subjectMatches &&
          summary.issuerMatches &&
          summary.audienceMatches,
      })
    } catch (error) {
      results.push({
        label: owner.label,
        uid: owner.uid,
        verified: false,
        error: redactText(error instanceof Error ? error.message : String(error)),
      })
    }
  }

  console.log(
    JSON.stringify(
      {
        projectId,
        requiredRole: REQUIRED_ROLE,
        allApprovedOwnersVerified: results.every((result) => result.passed === true),
        owners: results,
      },
      null,
      2,
    ),
  )
  if (!results.every((result) => result.passed === true)) {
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
