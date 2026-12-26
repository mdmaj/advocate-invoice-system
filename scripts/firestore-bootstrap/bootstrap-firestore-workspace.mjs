#!/usr/bin/env node

/**
 * AdvocateDesk Phase 5A Firestore workspace bootstrap.
 *
 * Isolated one-time tooling. It uses firebase-admin with Google Application
 * Default Credentials (ADC) and only creates the exact workspace and owner
 * membership documents listed below. It never updates, overwrites, deletes,
 * uploads local data, or deploys rules/indexes.
 *
 * Default mode is a read-only dry-run. Pass --apply to allow creation of
 * missing target documents in a single Firestore transaction.
 */

import process from 'node:process'
import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore'

const EXPECTED_PROJECT_ID = 'advocate-invoice-system-42628'
const WORKSPACE_ID = 'advocatedesk'
const WORKSPACE_NAME = 'AdvocateDesk'
const WORKSPACE_SCHEMA_VERSION = 1
const WORKSPACE_PATH = `workspaces/${WORKSPACE_ID}`

const OWNERS = Object.freeze([
  Object.freeze({
    name: 'Mazid',
    uid: 'gptNCK1qxdV9JipddeZZJJvcdig2',
  }),
  Object.freeze({
    name: 'Noor Mohammad',
    uid: 'xUW7KqTF0BTTs0PgNqyN2kyRASK2',
  }),
  Object.freeze({
    name: 'Samrin Saniyal',
    uid: 'Tw9AouwntYdHqzwe2Ds0zDf9dO92',
  }),
])

const WORKSPACE_FIELDS = Object.freeze([
  'schemaVersion',
  'name',
  'createdAt',
  'updatedAt',
])

const MEMBER_FIELDS = Object.freeze(['uid', 'role', 'active', 'addedAt'])

class BootstrapError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'BootstrapError'
    this.code = code
  }
}

class BootstrapConflictError extends BootstrapError {
  constructor(conflicts, { alreadyPrinted = false } = {}) {
    super(
      'DOCUMENT_CONFLICT',
      'One or more existing documents do not match the expected bootstrap state. No changes were made.',
    )
    this.name = 'BootstrapConflictError'
    this.conflicts = conflicts
    this.alreadyPrinted = alreadyPrinted
  }
}

function printUsage() {
  console.log(`AdvocateDesk Firestore workspace bootstrap

Usage:
  npm run bootstrap:firestore -- --project ${EXPECTED_PROJECT_ID} [--apply]

Options:
  --project <project-id>   Required. Must exactly match ${EXPECTED_PROJECT_ID}.
                           May also be supplied through FIREBASE_PROJECT_ID.
  --apply                  Create missing workspace/membership documents in a
                           Firestore transaction. Without this flag the script
                           runs in read-only dry-run mode.
  --help                   Show this message.

Target documents (only these are accessed):
  ${WORKSPACE_PATH}
${OWNERS.map((owner) => `  ${WORKSPACE_PATH}/members/${owner.uid}`).join('\n')}

Authentication:
  Uses Google Application Default Credentials (ADC). No service-account JSON
  key is read by this script. Example:
    gcloud auth application-default login

This script never updates, overwrites, or deletes existing documents, never
uploads local/SQLite data, and never deploys Firestore rules or indexes.`)
}

function parseArgs(argv) {
  let projectArg
  let apply = false

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]

    if (arg === '--help' || arg === '-h') {
      return { help: true }
    }

    if (arg === '--apply') {
      apply = true
      continue
    }

    if (arg === '--project') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) {
        throw new BootstrapError('INVALID_ARGUMENT', '--project requires a project ID value.')
      }
      if (projectArg !== undefined && projectArg !== value) {
        throw new BootstrapError('INVALID_ARGUMENT', '--project was supplied more than once with different values.')
      }
      projectArg = value
      index += 1
      continue
    }

    if (arg.startsWith('--project=')) {
      const value = arg.slice('--project='.length)
      if (!value) {
        throw new BootstrapError('INVALID_ARGUMENT', '--project requires a project ID value.')
      }
      if (projectArg !== undefined && projectArg !== value) {
        throw new BootstrapError('INVALID_ARGUMENT', '--project was supplied more than once with different values.')
      }
      projectArg = value
      continue
    }

    throw new BootstrapError('INVALID_ARGUMENT', `Unknown argument: ${arg}. Use --help for usage.`)
  }

  const envProject = process.env.FIREBASE_PROJECT_ID?.trim()
  if (projectArg && envProject && projectArg !== envProject) {
    throw new BootstrapError(
      'INVALID_ARGUMENT',
      '--project and FIREBASE_PROJECT_ID were both supplied with different values.',
    )
  }

  const projectId = projectArg || envProject
  if (!projectId) {
    throw new BootstrapError(
      'PROJECT_REQUIRED',
      `A project ID is required. Supply --project ${EXPECTED_PROJECT_ID} or set FIREBASE_PROJECT_ID.`,
    )
  }

  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new BootstrapError(
      'PROJECT_MISMATCH',
      `Refusing to run: project ID must exactly match ${EXPECTED_PROJECT_ID}.`,
    )
  }

  return { help: false, projectId, apply }
}

function initializeAdminApp(projectId) {
  if (projectId !== EXPECTED_PROJECT_ID) {
    throw new BootstrapError('PROJECT_MISMATCH', 'Project validation failed before Admin SDK initialization.')
  }

  const app = initializeApp(
    {
      projectId,
      credential: applicationDefault(),
    },
    'advocatedesk-firestore-bootstrap',
  )

  if (app.options.projectId !== EXPECTED_PROJECT_ID) {
    throw new BootstrapError(
      'PROJECT_MISMATCH',
      'Initialized Admin SDK project ID does not match the expected project.',
    )
  }

  return app
}

async function verifyOwnerUids(auth) {
  const results = []

  for (const owner of OWNERS) {
    let user
    try {
      user = await auth.getUser(owner.uid)
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : ''
      if (code === 'auth/user-not-found') {
        throw new BootstrapError(
          'AUTH_UID_NOT_FOUND',
          `Firebase Auth user was not found for ${owner.name} (${owner.uid}). No Firestore access was attempted.`,
        )
      }
      if (isPermissionDenied(error)) {
        throw new BootstrapError(
          'AUTH_PERMISSION_DENIED',
          `Firebase Auth lookup was denied. The ADC principal needs firebaseauth.users.get (for example Firebase Authentication Viewer) on project ${EXPECTED_PROJECT_ID}. No Firestore access was attempted.`,
        )
      }
      if (isAdcUnavailable(error)) {
        throw adcUnavailableError()
      }
      throw error
    }

    if (user.uid !== owner.uid) {
      throw new BootstrapError(
        'AUTH_UID_MISMATCH',
        `Firebase Auth returned a different UID than requested for ${owner.name}. No Firestore access was attempted.`,
      )
    }

    if (user.disabled === true) {
      throw new BootstrapError(
        'AUTH_USER_DISABLED',
        `Firebase Auth user ${owner.name} (${owner.uid}) is disabled. No Firestore access was attempted.`,
      )
    }

    results.push({ owner, disabled: Boolean(user.disabled) })
  }

  return results
}

function buildTargets(db) {
  const targets = [
    {
      kind: 'workspace',
      path: WORKSPACE_PATH,
      ref: db.doc(WORKSPACE_PATH),
      validate: validateWorkspaceData,
      createData: () => ({
        schemaVersion: WORKSPACE_SCHEMA_VERSION,
        name: WORKSPACE_NAME,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }),
    },
  ]

  for (const owner of OWNERS) {
    const path = `${WORKSPACE_PATH}/members/${owner.uid}`
    targets.push({
      kind: 'member',
      owner,
      path,
      ref: db.doc(path),
      validate: (data) => validateMemberData(data, owner),
      createData: () => ({
        uid: owner.uid,
        role: 'owner',
        active: true,
        addedAt: FieldValue.serverTimestamp(),
      }),
    })
  }

  return targets
}

function isFirestoreTimestamp(value) {
  if (!(value instanceof Timestamp)) {
    return false
  }

  return (
    Number.isFinite(value.seconds) &&
    Number.isFinite(value.nanoseconds) &&
    value.nanoseconds >= 0 &&
    value.nanoseconds < 1_000_000_000
  )
}

function summarizeValue(value) {
  if (value === undefined) return 'missing'
  if (value === null) return 'null'
  if (value instanceof Timestamp) return 'timestamp'
  if (typeof value === 'string') return JSON.stringify(value.length > 80 ? `${value.slice(0, 77)}...` : value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'object') return 'object'
  return typeof value
}

function findUnexpectedFields(data, allowedFields) {
  const allowed = new Set(allowedFields)
  return Object.keys(data).filter((field) => !allowed.has(field)).sort()
}

function validateWorkspaceData(data) {
  const mismatches = []
  const unexpected = findUnexpectedFields(data, WORKSPACE_FIELDS)
  if (unexpected.length > 0) {
    mismatches.push(`unexpected field(s): ${unexpected.join(', ')}`)
  }

  if (data.schemaVersion !== WORKSPACE_SCHEMA_VERSION) {
    mismatches.push(
      `schemaVersion expected ${WORKSPACE_SCHEMA_VERSION}, found ${summarizeValue(data.schemaVersion)}`,
    )
  }

  if (data.name !== WORKSPACE_NAME) {
    mismatches.push(`name expected ${JSON.stringify(WORKSPACE_NAME)}, found ${summarizeValue(data.name)}`)
  }

  if (!isFirestoreTimestamp(data.createdAt)) {
    mismatches.push(`createdAt expected timestamp, found ${summarizeValue(data.createdAt)}`)
  }

  if (!isFirestoreTimestamp(data.updatedAt)) {
    mismatches.push(`updatedAt expected timestamp, found ${summarizeValue(data.updatedAt)}`)
  }

  return mismatches
}

function validateMemberData(data, owner) {
  const mismatches = []
  const unexpected = findUnexpectedFields(data, MEMBER_FIELDS)
  if (unexpected.length > 0) {
    mismatches.push(`unexpected field(s): ${unexpected.join(', ')}`)
  }

  if (data.uid !== owner.uid) {
    mismatches.push(`uid expected ${JSON.stringify(owner.uid)}, found ${summarizeValue(data.uid)}`)
  }

  if (data.role !== 'owner') {
    mismatches.push(`role expected "owner", found ${summarizeValue(data.role)}`)
  }

  if (data.active !== true) {
    mismatches.push(`active expected true, found ${summarizeValue(data.active)}`)
  }

  if (!isFirestoreTimestamp(data.addedAt)) {
    mismatches.push(`addedAt expected timestamp, found ${summarizeValue(data.addedAt)}`)
  }

  return mismatches
}

function inspectSnapshot(target, snapshot) {
  if (!snapshot.exists) {
    return {
      target,
      status: 'missing',
      action: 'create',
      mismatches: [],
    }
  }

  const data = snapshot.data() ?? {}
  const mismatches = target.validate(data)
  if (mismatches.length > 0) {
    return {
      target,
      status: 'conflict',
      action: 'none',
      mismatches,
    }
  }

  return {
    target,
    status: 'exists-matching',
    action: 'skip',
    mismatches: [],
  }
}

function getConflicts(plans) {
  return plans.filter((plan) => plan.status === 'conflict')
}

function assertNoConflicts(plans) {
  const conflicts = getConflicts(plans)
  if (conflicts.length > 0) {
    throw new BootstrapConflictError(conflicts)
  }
}

function printInspectionPlans(plans, apply) {
  for (const plan of plans) {
    const label = plan.target.kind === 'workspace' ? 'workspace document' : `owner membership (${plan.target.owner.name})`
    if (plan.status === 'missing') {
      console.log(`[${apply ? 'CREATE' : 'WOULD CREATE'}] ${plan.target.path} — ${label} is missing`)
    } else if (plan.status === 'exists-matching') {
      console.log(`[OK] ${plan.target.path} — ${label} already exists and matches expected fields; left unchanged`)
    } else {
      console.log(`[CONFLICT] ${plan.target.path} — ${label} does not match expected fields:`)
      for (const mismatch of plan.mismatches) {
        console.log(`  - ${mismatch}`)
      }
    }
  }
}

async function runBootstrap({ projectId, apply }) {
  console.log(`AdvocateDesk Firestore workspace bootstrap`)
  console.log(`Mode: ${apply ? 'APPLY (writes enabled)' : 'DRY RUN (read-only; no writes)'}`)
  console.log(`Project ID: ${projectId}`)
  console.log(`Workspace: ${WORKSPACE_ID}`)
  console.log('')

  const app = initializeAdminApp(projectId)

  console.log('Firebase Auth preflight:')
  const verifiedOwners = await verifyOwnerUids(getAuth(app))
  for (const { owner } of verifiedOwners) {
    console.log(`[OK] ${owner.name} — UID exists in Firebase Auth (${owner.uid}), disabled=false`)
  }
  console.log('')

  const db = getFirestore(app)
  const targets = buildTargets(db)

  console.log('Firestore inspection:')
  if (!apply) {
    const snapshots = await db.getAll(...targets.map((target) => target.ref))
    const plans = snapshots.map((snapshot, index) => inspectSnapshot(targets[index], snapshot))
    printInspectionPlans(plans, false)
    const conflicts = getConflicts(plans)
    if (conflicts.length > 0) {
      throw new BootstrapConflictError(conflicts, { alreadyPrinted: true })
    }

    const missingCount = plans.filter((plan) => plan.status === 'missing').length
    console.log('')
    if (missingCount === 0) {
      console.log(`All ${plans.length} target documents already exist and match expected fields. No writes are needed.`)
    } else {
      console.log(
        `Dry-run complete: ${missingCount} document(s) would be created and ${plans.length - missingCount} existing document(s) would be left unchanged. No writes were performed.`,
      )
      console.log('Re-run with --apply to create the missing document(s).')
    }
  } else {
    const plans = await db.runTransaction(async (transaction) => {
      const snapshots = await transaction.getAll(...targets.map((target) => target.ref))
      const transactionPlans = snapshots.map((snapshot, index) => inspectSnapshot(targets[index], snapshot))
      assertNoConflicts(transactionPlans)

      for (const plan of transactionPlans) {
        if (plan.status === 'missing') {
          transaction.create(plan.target.ref, plan.target.createData())
        }
      }

      return transactionPlans
    })

    printInspectionPlans(plans, true)
    const createdCount = plans.filter((plan) => plan.status === 'missing').length
    console.log('')
    if (createdCount === 0) {
      console.log(`All ${plans.length} target documents already exist and match expected fields. No writes were needed.`)
    } else {
      console.log(
        `Bootstrap complete: created ${createdCount} document(s) and left ${plans.length - createdCount} existing document(s) unchanged.`,
      )
    }
  }
}

function isAdcUnavailable(error) {
  const message = typeof error?.message === 'string' ? error.message.toLowerCase() : ''
  return (
    message.includes('could not load the default credentials') ||
    message.includes('application default credentials') ||
    message.includes('default credentials were not found') ||
    message.includes('could not determine an access token') ||
    error?.code === 'app/invalid-credential'
  )
}

function isPermissionDenied(error) {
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

function adcUnavailableError() {
  return new BootstrapError(
    'ADC_UNAVAILABLE',
    'Google Application Default Credentials were not available. Run `gcloud auth application-default login` (or configure ADC with an impersonated service account) and retry. No credentials were logged and no Firestore writes were performed.',
  )
}

function redactText(text) {
  return String(text)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g, '[redacted-token]')
    .replace(/\b(access[_-]?token|refresh[_-]?token|id[_-]?token|secret|password|private[_-]?key|authorization)\b(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
    .slice(0, 500)
}

function formatError(error) {
  if (error instanceof BootstrapConflictError) {
    return null
  }

  if (error instanceof BootstrapError) {
    return `[${error.code}] ${error.message}`
  }

  if (isAdcUnavailable(error)) {
    return adcUnavailableError().message
  }

  if (isPermissionDenied(error)) {
    return `[PERMISSION_DENIED] The ADC principal lacks a required IAM permission on project ${EXPECTED_PROJECT_ID}. Firestore operations need datastore.entities.get and datastore.entities.create (or Cloud Datastore User); Auth verification needs firebaseauth.users.get. No partial transaction writes were committed.`
  }

  const code = typeof error?.code === 'string' || typeof error?.code === 'number' ? ` (${error.code})` : ''
  const message = typeof error?.message === 'string' ? redactText(error.message) : 'Unexpected error.'
  return `[ERROR] Operation failed${code}: ${message}`
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    printUsage()
    return
  }

  await runBootstrap(options)
}

main().catch((error) => {
  if (error instanceof BootstrapConflictError) {
    if (!error.alreadyPrinted) {
      printInspectionPlans(error.conflicts, false)
      console.error('')
    }
    console.error(`[${error.code}] ${error.message}`)
  } else {
    console.error(formatError(error))
  }
  process.exitCode = 1
})
