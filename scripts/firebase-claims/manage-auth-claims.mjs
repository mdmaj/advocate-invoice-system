#!/usr/bin/env node
/**
 * Provision the Supabase Third-Party Auth role custom claim on the three equal
 * approved AdvocateDesk Firebase owners.
 *
 * Usage:
 *   npm run claims -- --project advocate-invoice-system-42628            # read-only dry-run
 *   npm run claims -- --project advocate-invoice-system-42628 --apply    # set custom claims
 *
 * Safety properties:
 *   - Server-side only; uses Firebase Admin SDK with Google ADC, never a
 *     service-account key read by this script.
 *   - Project ID must exactly match advocate-invoice-system-42628.
 *   - Only the three hard-coded approved owner UIDs are ever modified.
 *   - Existing UIDs, passwords, disabled state, email and authentication
 *     settings are never changed.
 *   - Existing unrelated custom claims are preserved when merging `role`.
 *   - Dry-run is the default; writes require --apply.
 *   - Refuses to apply if any non-approved Firebase user already has a `role`
 *     custom claim, so only the approved owners can receive the Supabase role.
 *   - Never logs tokens, keys, emails or full user records.
 */
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { getAuth } from 'firebase-admin/auth'
import {
  APPROVED_OWNERS,
  APPROVED_OWNER_UIDS,
  EXPECTED_PROJECT_ID,
  REQUIRED_ROLE,
  formatSafeError,
  initializeAdminApp,
  mergeAuthenticatedRoleClaim,
  parseProjectArg,
} from './lib/firebase-admin.mjs'

class ClaimsError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ClaimsError'
    this.code = code
  }
}

export function parseArgs(argv) {
  let apply = false
  const projectArgv = []
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') return { help: true }
    if (arg === '--apply') {
      apply = true
      continue
    }
    if (arg === '--project') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) throw new Error('--project requires a project ID value.')
      projectArgv.push('--project', value)
      index += 1
      continue
    }
    if (arg.startsWith('--project=')) {
      projectArgv.push(arg)
      continue
    }
    throw new Error(`Unknown argument: ${arg}. Use --help for usage.`)
  }
  const projectId = parseProjectArg(projectArgv)
  return { help: false, projectId, apply }
}

function printUsage() {
  console.log(`AdvocateDesk Firebase Auth custom-claim provisioning

Usage (from repository root):
  npm run firebase:claims -- --project ${EXPECTED_PROJECT_ID} [--apply]
  npm --prefix scripts/firebase-claims run claims -- --project ${EXPECTED_PROJECT_ID} [--apply]

Options:
  --project <project-id>   Required. Must exactly match ${EXPECTED_PROJECT_ID}.
                           May also be supplied through FIREBASE_PROJECT_ID.
  --apply                  Set role="${REQUIRED_ROLE}" on the three approved
                           owners. Without this flag the script is read-only.
  --help                   Show this message.

Approved owners (the only UIDs this script can modify):
  ${APPROVED_OWNERS.map((owner) => `${owner.label}: ${owner.uid}`).join('\n  ')}

Authentication:
  Uses Google Application Default Credentials (ADC), for example:
    gcloud auth application-default login
  The principal needs Firebase Auth admin access on project ${EXPECTED_PROJECT_ID}
  (firebaseauth.users.get, firebaseauth.users.list,
  firebaseauth.users.update).

Behavior:
  - Merges role="${REQUIRED_ROLE}" into existing custom claims; preserves other claims.
  - Leaves UIDs, passwords, email, disabled state and sign-in providers untouched.
  - Refuses to run if any other Firebase user has a role custom claim.
  - Does not print credentials, tokens, emails or full user records.`)
}

async function listAllUsers(auth) {
  const users = []
  let pageToken
  do {
    const page = await auth.listUsers(1000, pageToken)
    users.push(...page.users)
    pageToken = page.pageToken
  } while (pageToken)
  return users
}

async function findUnauthorizedRoleClaimUsers(auth) {
  const allUsers = await listAllUsers(auth)
  return allUsers
    .filter((user) => !APPROVED_OWNER_UIDS.has(user.uid))
    .filter((user) => user.customClaims && Object.prototype.hasOwnProperty.call(user.customClaims, 'role'))
    .map((user) => user.uid)
}

async function getUserOrFail(auth, uid) {
  try {
    return await auth.getUser(uid)
  } catch (error) {
    if (error?.code === 'auth/user-not-found') {
      throw new ClaimsError('AUTH_UID_NOT_FOUND', `Firebase Auth user was not found for ${uid}. No claims were changed.`)
    }
    throw error
  }
}

function claimKeys(claims) {
  return Object.keys(claims ?? {}).sort()
}

function safeRole(claims) {
  const value = claims?.role
  return typeof value === 'string' ? value : value === undefined ? null : typeof value
}

async function run({ projectId, apply }) {
  const app = initializeAdminApp(projectId, 'advocatedesk-auth-claims')
  const auth = getAuth(app)

  try {
    const unauthorizedBefore = await findUnauthorizedRoleClaimUsers(auth)
    if (unauthorizedBefore.length > 0) {
      throw new ClaimsError(
        'UNAUTHORIZED_ROLE_CLAIM',
        `Refusing to continue: ${unauthorizedBefore.length} non-approved Firebase user(s) already have a role custom claim. Review and remove those claims first. No changes were made.`,
      )
    }

    const plans = []
    for (const owner of APPROVED_OWNERS) {
      const user = await getUserOrFail(auth, owner.uid)
      if (user.uid !== owner.uid) {
        throw new ClaimsError('AUTH_UID_MISMATCH', `Firebase Auth returned a different UID for ${owner.label}. No claims were changed.`)
      }
      if (user.disabled === true) {
        throw new ClaimsError('AUTH_USER_DISABLED', `Approved owner ${owner.label} (${owner.uid}) is disabled in Firebase Auth. No claims were changed.`)
      }

      const existingClaims = user.customClaims ?? {}
      const desiredClaims = mergeAuthenticatedRoleClaim(existingClaims)
      const needsUpdate = existingClaims.role !== REQUIRED_ROLE
      plans.push({ owner, existingClaims, desiredClaims, needsUpdate })
    }

    const results = []
    let updatedCount = 0
    for (const plan of plans) {
      let action = 'unchanged'
      if (plan.needsUpdate) {
        if (apply) {
          await auth.setCustomUserClaims(plan.owner.uid, plan.desiredClaims)
          updatedCount += 1
          action = 'updated'
        } else {
          action = 'would-update'
        }
      }

      const after = await getUserOrFail(auth, plan.owner.uid)
      const finalClaims = after.customClaims ?? {}
      if (apply) {
        if (!isDeepStrictEqual(finalClaims, plan.desiredClaims)) {
          throw new ClaimsError('CLAIM_VERIFICATION_FAILED', `Post-update claim verification failed for ${plan.owner.label} (${plan.owner.uid}).`)
        }
      }

      results.push({
        label: plan.owner.label,
        uid: plan.owner.uid,
        disabled: Boolean(after.disabled),
        roleBefore: safeRole(plan.existingClaims),
        roleAfter: safeRole(finalClaims),
        claimKeysBefore: claimKeys(plan.existingClaims),
        claimKeysAfter: claimKeys(finalClaims),
        action,
      })
    }

    const unauthorizedAfter = await findUnauthorizedRoleClaimUsers(auth)
    if (apply && unauthorizedAfter.length > 0) {
      throw new ClaimsError(
        'UNAUTHORIZED_ROLE_CLAIM',
        `Verification failed: ${unauthorizedAfter.length} non-approved Firebase user(s) have a role custom claim.`,
      )
    }

    console.log(
      JSON.stringify(
        {
          mode: apply ? 'apply' : 'dry-run',
          projectId,
          requiredRole: REQUIRED_ROLE,
          approvedOwners: results,
          writesPerformed: apply && updatedCount > 0,
          updatedOwners: updatedCount,
          allApprovedOwnersHaveRole: results.every((result) => result.roleAfter === REQUIRED_ROLE),
          onlyApprovedOwnersHaveRole: unauthorizedAfter.length === 0,
          note: apply
            ? 'Existing Firebase sessions refresh custom claims on the next token issuance; the app forces a token refresh when the claim is missing. UIDs/passwords/sign-in behavior were not changed.'
            : 'Dry-run only. Re-run with --apply to set the custom claims on the three approved owners.',
        },
        null,
        2,
      ),
    )
  } catch (error) {
    if (error instanceof ClaimsError) {
      console.error(`[${error.code}] ${error.message}`)
    } else {
      console.error(formatSafeError(error, projectId))
    }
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
