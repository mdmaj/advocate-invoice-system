import test from 'node:test'
import assert from 'node:assert/strict'
import {
  APPROVED_OWNERS,
  APPROVED_OWNER_UIDS,
  EXPECTED_PROJECT_ID,
  REQUIRED_ROLE,
  formatSafeError,
  mergeAuthenticatedRoleClaim,
  parseProjectArg,
  redactText,
  resolveSupabasePublishableKeyFromEnvText,
} from '../lib/firebase-admin.mjs'
import { parseArgs as parseClaimArgs } from '../manage-auth-claims.mjs'
import {
  isAccessDeniedResult,
  isStorageAuthorizationDenied,
  isStorageUploadAuthorizationAllowed,
  isStorageUploadAuthorizationDenied,
  parseArgs as parseSupabaseVerifyArgs,
  postgrestTableDidNotLeak,
  storageListDidNotLeak,
} from '../verify-supabase-access.mjs'

function withCleanEnv(overrides, fn) {
  const keys = ['FIREBASE_PROJECT_ID', 'SUPABASE_URL', ...Object.keys(overrides)]
  const before = new Map(keys.map((key) => [key, process.env[key]]))
  for (const key of keys) delete process.env[key]
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) process.env[key] = value
  }
  try {
    return fn()
  } finally {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('approved owner allowlist contains exactly the three expected Firebase UIDs', () => {
  assert.equal(APPROVED_OWNERS.length, 3)
  assert.deepEqual(
    APPROVED_OWNERS.map((owner) => owner.uid),
    [
      'gptNCK1qxdV9JipddeZZJJvcdig2',
      'xUW7KqTF0BTTs0PgNqyN2kyRASK2',
      'Tw9AouwntYdHqzwe2Ds0zDf9dO92',
    ],
  )
  assert.equal(APPROVED_OWNER_UIDS.size, 3)
  assert.equal(APPROVED_OWNER_UIDS.has('gptNCK1qxdV9JipddeZZJJvcdig2'), true)
  assert.equal(APPROVED_OWNER_UIDS.has('xUW7KqTF0BTTs0PgNqyN2kyRASK2'), true)
  assert.equal(APPROVED_OWNER_UIDS.has('Tw9AouwntYdHqzwe2Ds0zDf9dO92'), true)
  assert.equal(APPROVED_OWNER_UIDS.has('non-owner-test-uid'), false)
})

test('Supabase publishable key resolver prefers canonical env name and falls back to anon alias', () => {
  const publishable = 'sb_publishable_canonicalExample_1234567890'
  const alias = 'sb_publishable_aliasExample_1234567890'
  assert.equal(
    resolveSupabasePublishableKeyFromEnvText(
      `VITE_SUPABASE_PUBLISHABLE_KEY=${publishable}\nVITE_SUPABASE_ANON_KEY=${alias}\n`,
    ),
    publishable,
  )
  assert.equal(
    resolveSupabasePublishableKeyFromEnvText(`VITE_SUPABASE_ANON_KEY="${alias}"\n`),
    alias,
  )
  assert.equal(
    resolveSupabasePublishableKeyFromEnvText(`VITE_SUPABASE_PUBLISHABLE_KEY=\nVITE_SUPABASE_ANON_KEY='${alias}'\n`),
    alias,
  )
  assert.equal(resolveSupabasePublishableKeyFromEnvText(''), '')
})

test('claim merge preserves unrelated custom claims and sets only the required role', () => {
  assert.deepEqual(mergeAuthenticatedRoleClaim(null), { role: REQUIRED_ROLE })
  assert.deepEqual(mergeAuthenticatedRoleClaim(undefined), { role: REQUIRED_ROLE })
  assert.deepEqual(mergeAuthenticatedRoleClaim(['not-an-object']), { role: REQUIRED_ROLE })
  assert.deepEqual(mergeAuthenticatedRoleClaim({ tier: 'owner', role: 'legacy', feature: true }), {
    tier: 'owner',
    role: REQUIRED_ROLE,
    feature: true,
  })

  const original = { tier: 'owner' }
  const merged = mergeAuthenticatedRoleClaim(original)
  assert.equal(original.tier, 'owner')
  assert.equal('role' in original, false)
  assert.notEqual(merged, original)
})

test('project guard targets the new advocate-invoice-system-42628 Firebase project', () => {
  assert.equal(EXPECTED_PROJECT_ID, 'advocate-invoice-system-42628')
  withCleanEnv({}, () => {
    assert.throws(() => parseProjectArg(['--project', 'advocate-invoice-system']), /must exactly match/i)
  })
})

test('project guard accepts only the exact expected project ID and detects conflicting env', () => {
  withCleanEnv({}, () => {
    assert.throws(() => parseProjectArg([]), /project ID is required/i)
    assert.equal(parseProjectArg(['--project', EXPECTED_PROJECT_ID]), EXPECTED_PROJECT_ID)
    assert.equal(parseProjectArg([`--project=${EXPECTED_PROJECT_ID}`]), EXPECTED_PROJECT_ID)
    assert.throws(() => parseProjectArg(['--project', 'other-project']), /must exactly match/i)
    assert.throws(() => parseProjectArg(['--project']), /requires a project ID value/i)
  })

  withCleanEnv({ FIREBASE_PROJECT_ID: EXPECTED_PROJECT_ID }, () => {
    assert.equal(parseProjectArg([]), EXPECTED_PROJECT_ID)
    assert.equal(parseProjectArg(['--project', EXPECTED_PROJECT_ID]), EXPECTED_PROJECT_ID)
    assert.throws(() => parseProjectArg(['--project', 'other-project']), /different values/i)
  })
})

test('claim assignment CLI defaults to read-only dry-run and rejects unexpected arguments', () => {
  withCleanEnv({}, () => {
    assert.deepEqual(parseClaimArgs(['--help']), { help: true })
    assert.deepEqual(parseClaimArgs(['--project', EXPECTED_PROJECT_ID]), {
      help: false,
      projectId: EXPECTED_PROJECT_ID,
      apply: false,
    })
    assert.deepEqual(parseClaimArgs([`--project=${EXPECTED_PROJECT_ID}`, '--apply']), {
      help: false,
      projectId: EXPECTED_PROJECT_ID,
      apply: true,
    })
    assert.throws(() => parseClaimArgs([`--project=${EXPECTED_PROJECT_ID}`, '--write']), /unknown argument/i)
    assert.throws(() => parseClaimArgs(['--project', 'wrong-project']), /must exactly match/i)
  })
})

test('Supabase verifier accepts only HTTPS Supabase project URLs and a non-owner denial UID', () => {
  withCleanEnv({}, () => {
    assert.deepEqual(parseSupabaseVerifyArgs(['--help']), { help: true })
    assert.throws(
      () => parseSupabaseVerifyArgs(['--project', EXPECTED_PROJECT_ID]),
      /supabase project url is required/i,
    )
    assert.deepEqual(
      parseSupabaseVerifyArgs([
        '--project',
        EXPECTED_PROJECT_ID,
        '--supabase-url',
        'https://demo-project.supabase.co/',
        '--non-member-uid',
        'non-owner-test-uid',
      ]),
      {
        help: false,
        projectId: EXPECTED_PROJECT_ID,
        supabaseUrl: 'https://demo-project.supabase.co',
        nonMemberUid: 'non-owner-test-uid',
      },
    )
  })

  withCleanEnv({ SUPABASE_URL: ['sb', 'secret', 'exampleValueThatIsNotAUrl'].join('_') }, () => {
    assert.throws(
      () => parseSupabaseVerifyArgs(['--project', EXPECTED_PROJECT_ID]),
      /must be an https:\/\/<project-ref>\.supabase\.co/i,
    )
  })

  withCleanEnv({}, () => {
    assert.throws(
      () =>
        parseSupabaseVerifyArgs([
          '--project',
          EXPECTED_PROJECT_ID,
          '--supabase-url',
          'https://demo-project.supabase.co',
          '--non-member-uid',
          'gptNCK1qxdV9JipddeZZJJvcdig2',
        ]),
      /must not be one of the approved owner UIDs/i,
    )
  })
})

test('safe error output redacts bearer tokens, JWTs, API keys and secret-like fields', () => {
  const fakeJwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ0ZXN0LXVzZXIifQ.fake-signature-value'
  const raw =
    `Authorization: Bearer ${fakeJwt}; password=super-secret-value; ` +
    'https://example.test/path?key=AIzaFakeKeyValue1234567890 api_key=another-secret-value'
  const redacted = redactText(raw)
  assert.equal(redacted.includes(fakeJwt), false)
  assert.equal(redacted.includes('super-secret-value'), false)
  assert.equal(redacted.includes('AIzaFakeKeyValue1234567890'), false)
  assert.equal(redacted.includes('another-secret-value'), false)
  assert.match(redacted, /\[redacted/i)

  const formatted = formatSafeError(new Error(`Failed with token ${fakeJwt}`))
  assert.equal(formatted.includes(fakeJwt), false)
  assert.match(formatted, /\[redacted/i)
})

test('safe error output identifies stale ADC quota projects instead of missing IAM permissions', () => {
  const quotaError = new Error(
    'An internal error has occurred. Raw server response: "{\\"error\\":{\\"code\\":403,\\"status\\":\\"PERMISSION_DENIED\\",\\"details\\":[{\\"reason\\":\\"USER_PROJECT_DENIED\\"}]}}"',
  )
  const formattedQuota = formatSafeError(quotaError, EXPECTED_PROJECT_ID)
  assert.match(formattedQuota, /USER_PROJECT_DENIED/)
  assert.match(formattedQuota, new RegExp(`GOOGLE_CLOUD_QUOTA_PROJECT=${EXPECTED_PROJECT_ID}`))
  assert.equal(formattedQuota.includes('firebaseauth.customtokens.create'), false)

  const permissionError = Object.assign(new Error('7 PERMISSION_DENIED: caller lacks permission'), { code: 7 })
  const formattedPermission = formatSafeError(permissionError, EXPECTED_PROJECT_ID)
  assert.match(formattedPermission, /firebaseauth\.users\.get/)
  assert.match(formattedPermission, /firebaseauth\.users\.list/)
  assert.match(formattedPermission, /firebaseauth\.users\.update/)
  assert.equal(formattedPermission.includes('customtokens'), false)
})

test('Storage verification treats empty 200 listings as no leak and checks signed-upload authorization without uploading', () => {
  assert.equal(storageListDidNotLeak({ status: 200, ok: true, entriesReturned: 0 }), true)
  assert.equal(storageListDidNotLeak({ status: 200, ok: true, entriesReturned: 1 }), false)
  assert.equal(storageListDidNotLeak({ status: 200, ok: true, entriesReturned: null }), false)
  assert.equal(storageListDidNotLeak({ status: 401, ok: false, error: 'denied' }), true)
  assert.equal(storageListDidNotLeak({ status: 500, ok: false, error: 'server error' }), false)
  assert.equal(storageListDidNotLeak(null), false)

  const storageRlsDenialBody = {
    statusCode: '403',
    error: 'Unauthorized',
    message: 'new row violates row-level security policy',
    code: 'AccessDenied',
  }
  assert.equal(isStorageAuthorizationDenied(400, storageRlsDenialBody), true)
  assert.equal(isStorageAuthorizationDenied(403, null), true)
  assert.equal(isStorageAuthorizationDenied(400, { code: 'AccessDenied' }), false)
  assert.equal(isStorageAuthorizationDenied(400, { statusCode: '403', code: 'Other', message: 'bad' }), false)
  assert.equal(isStorageAuthorizationDenied(200, storageRlsDenialBody), false)

  const deniedUpload = {
    status: 400,
    ok: false,
    denied: true,
    error: 'new row violates row-level security policy',
  }
  assert.equal(isStorageUploadAuthorizationDenied(deniedUpload), true)
  assert.equal(isStorageUploadAuthorizationAllowed(deniedUpload), false)
  assert.equal(isStorageUploadAuthorizationDenied({ status: 400, ok: false, denied: false }), false)

  const allowedUpload = { status: 200, ok: true, denied: false }
  assert.equal(isStorageUploadAuthorizationAllowed(allowedUpload), true)
  assert.equal(isStorageUploadAuthorizationDenied(allowedUpload), false)
})

test('PostgREST verification distinguishes RLS-filtered empty reads from access leaks', () => {
  assert.equal(postgrestTableDidNotLeak({ status: 200, ok: true, rowsReturned: 0 }), true)
  assert.equal(postgrestTableDidNotLeak({ status: 200, ok: true, rowsReturned: 3 }), false)
  assert.equal(postgrestTableDidNotLeak({ status: 200, ok: true, rowsReturned: null }), false)
  assert.equal(postgrestTableDidNotLeak({ status: 401, ok: false, error: 'permission denied' }), true)
  assert.equal(postgrestTableDidNotLeak({ status: 404, ok: false, error: 'not found' }), false)

  assert.equal(isAccessDeniedResult({ status: 401, ok: false }), true)
  assert.equal(isAccessDeniedResult({ status: 403, ok: false }), true)
  assert.equal(
    isAccessDeniedResult({
      status: 400,
      ok: false,
      error: 'Your account is not an active owner of the AdvocateDesk workspace.',
    }),
    true,
  )
  assert.equal(isAccessDeniedResult({ status: 400, ok: false, error: 'unique constraint violated' }), false)
  assert.equal(isAccessDeniedResult({ status: 500, ok: false, error: 'permission denied' }), false)
  assert.equal(isAccessDeniedResult({ status: 200, ok: true }), false)
})
