import test from 'node:test'
import assert from 'node:assert/strict'
import { getTemplateConfig } from '@advocatedesk/shared'
import {
  containsSecretMaterial,
  evaluateCloudInputs,
  resolveSupabaseKeyEnv,
} from '../src/services/cloudConfig.ts'
import {
  CloudAccessDeniedError,
  CloudAuthenticationError,
  CloudNetworkError,
  CloudRequestError,
} from '../src/services/cloudErrors.ts'
import { SupabaseRestClient } from '../src/services/supabaseClient.ts'
import {
  CLOUD_WORKSPACE_ID,
  CloudWorkspace,
  cloudSettingsFromRows,
  fetchCloudState,
  mapCloudRowsToState,
} from '../src/services/cloudWorkspace.ts'
import {
  checkCloudWorkspaceConnection,
  createCloudApi,
  downloadCloudPdfArtifact,
  type CloudContext,
} from '../src/services/cloudApi.ts'
import { sequenceKey } from '../src/services/browserDemo/state.ts'
import {
  decodeFirebaseIdTokenPayload,
  firebaseTokenHasAuthenticatedRole,
  getFirebaseIdToken,
} from '../src/services/firebase.ts'
import {
  FIREBASE_SESSION_CACHE_KEY,
  clearCachedFirebaseSession,
  readCachedFirebaseSession,
  saveCachedFirebaseSession,
} from '../src/services/firebaseSessionCache.ts'

// Any accidental localStorage access in cloud code paths fails the test suite.
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() {
    throw new Error('localStorage must never be accessed by cloud workspace code')
  },
})

const STANDARD = getTemplateConfig('standard')

function makeTables() {
  const now = '2026-12-25T06:00:00.000Z'
  return {
    advocates: [
      {
        id: 1,
        name: 'Advocate One',
        qualification: 'B.A. LL.B.',
        address: 'Office',
        phone: '000',
        email: 'advocate@example.test',
        pan_number: 'AAAAA0000A',
        status: 'active',
        created_at: now,
        updated_at: now,
      },
      {
        id: 2,
        name: 'Advocate Two',
        qualification: 'LL.M.',
        address: '',
        phone: '',
        email: '',
        pan_number: '',
        status: 'inactive',
        created_at: now,
        updated_at: now,
      },
    ] as Record<string, unknown>[],
    companies: [
      {
        id: 1,
        name: 'Company One',
        short_name: 'CO1',
        category: 'Bank',
        address: 'Address',
        contact_details: 'Contact',
        gstin: '',
        template_key: 'standard',
        status: 'active',
        created_at: now,
        updated_at: now,
      },
    ] as Record<string, unknown>[],
    advocate_companies: [{ id: 1, advocate_id: 1, company_id: 1, created_at: now }] as Record<string, unknown>[],
    invoice_templates: [
      {
        id: 1,
        company_id: 1,
        template_name: STANDARD.label,
        template_configuration: STANDARD,
        is_default: true,
        created_at: now,
        updated_at: now,
      },
    ] as Record<string, unknown>[],
    invoices: [
      {
        id: 7,
        invoice_number: 'SS/DEC/02/2026',
        advocate_id: 1,
        company_id: 1,
        template_id: 1,
        invoice_date: '2026-12-22',
        billing_period: '',
        reference_number: 'REF-1',
        subtotal: '1000.00',
        tax_amount: '0.00',
        total_amount: '1000.00',
        amount_received: '0.00',
        document_status: 'draft',
        payment_status: 'unpaid',
        notes: 'Notes',
        metadata: { taxMode: 'none', taxRate: 0, sample: false },
        snapshot_json: { template: STANDARD, generatedAt: now },
        is_sample: false,
        created_at: now,
        updated_at: now,
      },
    ] as Record<string, unknown>[],
    invoice_items: [
      {
        id: 35,
        invoice_id: 7,
        position: 1,
        serial_number: 1,
        borrower_name: 'Borrower',
        loan_number: 'L1',
        case_number: 'C1',
        order_date: null,
        location: 'Nagpur',
        description: 'Service',
        quantity: '1.00',
        rate: '1000.00',
        amount: '1000.00',
        extra_fields: {},
      },
    ] as Record<string, unknown>[],
    invoice_audit_logs: [
      {
        id: 1,
        invoice_id: 7,
        action: 'created',
        previous_value: null,
        new_value: { invoiceNumber: 'SS/DEC/02/2026' },
        created_at: now,
        actor_firebase_uid: null,
        source: 'legacy_sqlite',
      },
    ] as Record<string, unknown>[],
    invoice_sequences: [
      {
        id: 1,
        advocate_id: 1,
        company_id: 1,
        year: 2026,
        month: 'DEC',
        prefix: 'SS/DEC',
        current_sequence: 2,
      },
    ] as Record<string, unknown>[],
    expenses: [] as Record<string, unknown>[],
    settings: [
      {
        key: 'general',
        value: {
          applicationName: 'AdvocateDesk',
          businessName: 'Business',
          tagline: 'Tagline',
          currency: 'INR',
          dateFormat: 'DD/MM/YYYY',
        },
        updated_at: now,
      },
      {
        key: 'numbering',
        value: {
          pattern: '{advocate}/{month}/{seq:2}/{year}',
          manualEntryEnabled: true,
          sequenceStart: 1,
        },
        updated_at: now,
      },
      {
        key: 'invoice',
        value: {
          defaultTaxMode: 'none',
          defaultTaxRate: 0,
          defaultPaymentTerms: 'Terms',
          defaultFooter: 'Footer',
          defaultNotes: '',
        },
        updated_at: now,
      },
      {
        key: 'bank',
        value: {
          accountHolder: 'Holder',
          accountNumber: '123',
          bankName: 'Bank',
          ifsc: 'IFSC0001',
          branch: 'Branch',
        },
        updated_at: now,
      },
      { key: 'security', value: { lockEnabled: true, pinHash: 'local-only' }, updated_at: now },
      { key: 'seed.version', value: { version: 1 }, updated_at: now },
    ] as Record<string, unknown>[],
    invoice_pdf_artifacts: [
      {
        id: 1,
        invoice_id: 7,
        bucket_id: 'invoice-pdfs',
        storage_path: 'advocatedesk/invoices/7/historical/majid123.pdf',
        sha256: 'c'.repeat(64),
        size_bytes: 1200,
        page_count: null,
        kind: 'historical_export',
        exported_at: '2026-01-01T00:00:00.000Z',
        created_at: '2026-01-01T00:00:00.000Z',
        created_by_firebase_uid: null,
        source: 'legacy_migration',
      },
      {
        id: 2,
        invoice_id: 7,
        bucket_id: 'invoice-pdfs',
        storage_path: `advocatedesk/invoices/7/current/1700000000000-${'a'.repeat(64)}.pdf`,
        sha256: 'a'.repeat(64),
        size_bytes: 2400,
        page_count: 2,
        kind: 'current_generated',
        exported_at: '2026-12-25T06:05:00.000Z',
        created_at: '2026-12-25T06:05:00.000Z',
        created_by_firebase_uid: 'uid-owner',
        source: 'app',
      },
    ] as Record<string, unknown>[],
  }
}

function base64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function jwtWithRole(role: string): string {
  return `${base64Url({ alg: 'HS256', typ: 'JWT' })}.${base64Url({ role, iss: 'supabase' })}.signature`
}

const VALID_KEY = 'sb_publishable_abcdefghijklmnopqrstuvwxyz'
const VALID_URL = 'https://demo-project.supabase.co'

test('firebase ID token preflight requires the Supabase role=authenticated custom claim', () => {
  const withClaim = jwtWithRole('authenticated')
  assert.equal(decodeFirebaseIdTokenPayload(withClaim)?.role, 'authenticated')
  assert.equal(firebaseTokenHasAuthenticatedRole(withClaim), true)

  // Default Firebase ID tokens have no role claim; Supabase would assign anon,
  // which must be rejected before making any cloud request.
  const defaultFirebaseToken = `${base64Url({ alg: 'RS256', kid: 'key' })}.${base64Url({
    sub: 'firebase-uid',
    aud: 'advocate-invoice-system-42628',
    iss: 'https://securetoken.google.com/advocate-invoice-system-42628',
  })}.signature`
  assert.equal(decodeFirebaseIdTokenPayload(defaultFirebaseToken)?.role, undefined)
  assert.equal(firebaseTokenHasAuthenticatedRole(defaultFirebaseToken), false)
  assert.equal(firebaseTokenHasAuthenticatedRole('not-a-jwt'), false)
})

test('cloud config resolves publishable key with anon-key compatibility alias', () => {
  assert.equal(
    resolveSupabaseKeyEnv({
      VITE_SUPABASE_PUBLISHABLE_KEY: ` ${VALID_KEY} `,
      VITE_SUPABASE_ANON_KEY: 'fallback-key',
    }),
    VALID_KEY,
  )
  assert.equal(
    resolveSupabaseKeyEnv({
      VITE_SUPABASE_PUBLISHABLE_KEY: '   ',
      VITE_SUPABASE_ANON_KEY: ' alias-key ',
    }),
    'alias-key',
  )
  assert.equal(resolveSupabaseKeyEnv({}), undefined)

  const selected = resolveSupabaseKeyEnv({ VITE_SUPABASE_ANON_KEY: VALID_KEY })
  const evaluated = evaluateCloudInputs('true', VALID_URL, selected)
  assert.equal(evaluated.status.requested, true)
  assert.equal(evaluated.status.ready, true)
})

test('cloud config remains off by default and rejects invalid modes', () => {
  const off = evaluateCloudInputs('', VALID_URL, VALID_KEY)
  assert.equal(off.status.requested, false)
  assert.equal(off.status.ready, false)
  assert.deepEqual(off.status.issues, [])
  assert.equal(off.credentials, null)

  const invalid = evaluateCloudInputs('maybe', VALID_URL, VALID_KEY)
  assert.equal(invalid.status.requested, false)
  assert.deepEqual(invalid.status.issues, ['invalid_mode'])
})

test('cloud config accepts a valid HTTPS URL with publishable or anon key', () => {
  const publishable = evaluateCloudInputs('true', `${VALID_URL}/`, VALID_KEY)
  assert.equal(publishable.status.requested, true)
  assert.equal(publishable.status.ready, true)
  assert.deepEqual(publishable.status.issues, [])
  assert.deepEqual(publishable.credentials, { url: VALID_URL, publishableKey: VALID_KEY })

  const anon = evaluateCloudInputs('supabase', VALID_URL, jwtWithRole('anon'))
  assert.equal(anon.status.ready, true)

  const invalidMode = evaluateCloudInputs('false', '', '')
  assert.equal(invalidMode.status.requested, false)
})

test('cloud config rejects secret-shaped values without echoing them', () => {
  const fakeSecret = ['sb', 'secret', 'this_must_never_be_echoed_1234567890'].join('_')
  const urlSecret = evaluateCloudInputs('true', fakeSecret, VALID_KEY)
  assert.equal(urlSecret.status.requested, true)
  assert.equal(urlSecret.status.ready, false)
  assert.equal(urlSecret.credentials, null)
  assert.ok(urlSecret.status.issues.includes('secret_material_detected'))
  assert.ok(!JSON.stringify(urlSecret.status).includes(fakeSecret))

  const serviceRoleKey = jwtWithRole('service_role')
  const keySecret = evaluateCloudInputs('true', VALID_URL, serviceRoleKey)
  assert.equal(keySecret.status.ready, false)
  assert.ok(keySecret.status.issues.includes('secret_material_detected'))
  assert.ok(!JSON.stringify(keySecret.status).includes(serviceRoleKey))

  assert.equal(containsSecretMaterial('service_role'), true)
  assert.equal(containsSecretMaterial('sbp_abcdef'), true)
  assert.equal(containsSecretMaterial('postgres://user:pass@host/db'), true)
  assert.equal(containsSecretMaterial('https://user:pass@host.example'), true)
  assert.equal(containsSecretMaterial(VALID_KEY), false)
})

test('cloud config validates URL and key shape', () => {
  const insecure = evaluateCloudInputs('true', 'http://demo-project.supabase.co', VALID_KEY)
  assert.ok(insecure.status.issues.includes('insecure_url'))
  assert.equal(insecure.status.ready, false)

  const placeholderUrl = evaluateCloudInputs('true', 'https://<project-ref>.supabase.co', VALID_KEY)
  assert.ok(placeholderUrl.status.issues.includes('placeholder_url'))

  const placeholderKey = evaluateCloudInputs('true', VALID_URL, '<supabase-publishable-key>')
  assert.ok(placeholderKey.status.issues.includes('placeholder_key'))

  const missing = evaluateCloudInputs('true', '', '')
  assert.ok(missing.status.issues.includes('missing_url'))
  assert.ok(missing.status.issues.includes('missing_key'))

  const badPath = evaluateCloudInputs('true', `${VALID_URL}/rest/v1`, VALID_KEY)
  assert.ok(badPath.status.issues.includes('invalid_url'))

  const wrongRole = evaluateCloudInputs('true', VALID_URL, jwtWithRole('authenticated'))
  assert.ok(wrongRole.status.issues.includes('invalid_key'))

  const shortPublishable = evaluateCloudInputs('true', VALID_URL, 'sb_publishable_short')
  assert.ok(shortPublishable.status.issues.includes('invalid_key'))
})

test('SupabaseRestClient paginates reads and sends Firebase bearer token with publishable apikey', async () => {
  const calls: Array<{ url: string; init: RequestInit; tokenOptions: unknown }> = []
  const firstPage = Array.from({ length: 1000 }, (_, index) => ({ id: index + 1 }))
  const secondPage = [{ id: 1001 }, { id: 1002 }]
  let tokenCounter = 0
  const client = new SupabaseRestClient({
    url: `${VALID_URL}/`,
    publishableKey: VALID_KEY,
    getAccessToken: async (options) => {
      calls.push({ url: '', init: {}, tokenOptions: options })
      tokenCounter += 1
      return `firebase-id-token-${tokenCounter}`
    },
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      calls[calls.length - 1].url = url
      calls[calls.length - 1].init = init ?? {}
      const parsed = new URL(url)
      const offset = Number(parsed.searchParams.get('offset'))
      assert.equal(parsed.searchParams.get('select'), '*')
      assert.equal(parsed.searchParams.get('order'), 'id.asc')
      assert.equal(parsed.searchParams.get('limit'), '1000')
      return new Response(JSON.stringify(offset === 0 ? firstPage : secondPage), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch,
  })

  const rows = await client.selectAll<{ id: number }>('invoices', 'id')
  assert.equal(rows.length, 1002)
  assert.equal(rows[0].id, 1)
  assert.equal(rows[1001].id, 1002)
  assert.equal(calls.length, 2)
  assert.match(calls[0].url, /\/rest\/v1\/invoices\?/)
  const headers = new Headers(calls[0].init.headers)
  assert.equal(headers.get('apikey'), VALID_KEY)
  assert.equal(headers.get('authorization'), 'Bearer firebase-id-token-1')
  assert.equal(calls[0].init.method, 'GET')
})

test('SupabaseRestClient fails with a typed error when the Firebase token provider rejects', async () => {
  let fetchCalled = false
  const client = new SupabaseRestClient({
    url: VALID_URL,
    publishableKey: VALID_KEY,
    getAccessToken: async () => {
      throw new CloudAuthenticationError('Sign in with Firebase to access the shared cloud workspace.')
    },
    fetchImpl: (async () => {
      fetchCalled = true
      return new Response('[]', { status: 200 })
    }) as typeof fetch,
  })

  await assert.rejects(() => client.rpc('cloud_check_access'), CloudAuthenticationError)
  await assert.rejects(() => client.selectAll('invoices'), CloudAuthenticationError)
  await assert.rejects(
    () => client.uploadObject('invoice-pdfs', 'advocatedesk/invoices/7/current/1-abc.pdf', new Uint8Array([1]), 'application/pdf'),
    CloudAuthenticationError,
  )
  assert.equal(fetchCalled, false)
})

test('SupabaseRestClient rpc, upload, download, and error mapping', async () => {
  const requests: Array<{ url: string; init: RequestInit; tokenOptions: unknown }> = []
  const tokenCalls: unknown[] = []
  let mode: 'ok' | 'unauthorized' | 'forbidden' | 'rls' | 'server' | 'network' = 'ok'
  const client = new SupabaseRestClient({
    url: VALID_URL,
    publishableKey: VALID_KEY,
    getAccessToken: async (options) => {
      tokenCalls.push(options)
      return options?.forceRefresh ? 'fresh-token' : 'cached-token'
    },
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      requests.push({ url, init: init ?? {}, tokenOptions: tokenCalls[tokenCalls.length - 1] })
      if (url.includes('/rest/v1/rpc/')) {
        if (mode === 'unauthorized') {
          return new Response(JSON.stringify({ message: 'JWT invalid' }), { status: 401 })
        }
        if (mode === 'forbidden') {
          return new Response(JSON.stringify({ message: 'Not allowed' }), { status: 403 })
        }
        if (mode === 'rls') {
          return new Response(JSON.stringify({ code: '42501', message: 'Not an active AdvocateDesk workspace member' }), {
            status: 400,
          })
        }
        if (mode === 'server') {
          return new Response('upstream exploded', { status: 500 })
        }
        if (mode === 'network') throw new TypeError('fetch failed')
        return new Response(JSON.stringify({ ok: true, workspaceId: CLOUD_WORKSPACE_ID, role: 'owner' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/storage/v1/object/invoice-pdfs/')) {
        if ((init?.method ?? 'GET') === 'GET') {
          return new Response(new Uint8Array([37, 80, 68, 70, 45]), {
            status: 200,
            headers: { 'Content-Type': 'application/pdf' },
          })
        }
        return new Response(JSON.stringify({ Key: 'ok' }), { status: 200 })
      }
      return new Response('unexpected', { status: 404 })
    }) as typeof fetch,
  })

  const access = await client.rpc<{ ok: boolean; workspaceId: string; role: string }>(
    'cloud_check_access',
    {},
    { forceRefresh: true },
  )
  assert.deepEqual(access, { ok: true, workspaceId: CLOUD_WORKSPACE_ID, role: 'owner' })
  const rpcRequest = requests[requests.length - 1]
  assert.match(rpcRequest.url, /\/rest\/v1\/rpc\/cloud_check_access$/)
  assert.equal(rpcRequest.init.method, 'POST')
  assert.equal(rpcRequest.init.body, '{}')
  assert.deepEqual(rpcRequest.tokenOptions, { forceRefresh: true })
  const rpcHeaders = new Headers(rpcRequest.init.headers)
  assert.equal(rpcHeaders.get('authorization'), 'Bearer fresh-token')
  assert.equal(rpcHeaders.get('apikey'), VALID_KEY)

  await client.uploadObject(
    'invoice-pdfs',
    'advocatedesk/invoices/7/current/123-abc.pdf',
    new Uint8Array([1, 2, 3]),
    'application/pdf',
  )
  const upload = requests[requests.length - 1]
  assert.match(upload.url, /\/storage\/v1\/object\/invoice-pdfs\/advocatedesk\/invoices\/7\/current\/123-abc\.pdf$/)
  const uploadHeaders = new Headers(upload.init.headers)
  assert.equal(uploadHeaders.get('x-upsert'), 'false')
  assert.equal(uploadHeaders.get('content-type'), 'application/pdf')
  assert.equal(uploadHeaders.get('authorization'), 'Bearer fresh-token')
  assert.equal(uploadHeaders.get('apikey'), VALID_KEY)
  assert.ok(upload.init.body instanceof Uint8Array)
  assert.deepEqual(Array.from(upload.init.body as Uint8Array), [1, 2, 3])

  const blob = await client.downloadObject('invoice-pdfs', 'advocatedesk/invoices/7/historical/majid.pdf')
  const download = requests[requests.length - 1]
  assert.match(
    download.url,
    /\/storage\/v1\/object\/invoice-pdfs\/advocatedesk\/invoices\/7\/historical\/majid\.pdf$/,
  )
  assert.equal(download.init.method, 'GET')
  const downloadHeaders = new Headers(download.init.headers)
  assert.equal(downloadHeaders.get('authorization'), 'Bearer cached-token')
  assert.equal(await blob.text(), '%PDF-')

  const expectError = async (nextMode: typeof mode, errorClass: new (...args: never[]) => Error) => {
    mode = nextMode
    await assert.rejects(() => client.rpc('cloud_check_access'), errorClass)
  }
  await expectError('unauthorized', CloudAuthenticationError)
  await expectError('forbidden', CloudAccessDeniedError)
  await expectError('rls', CloudAccessDeniedError)
  mode = 'server'
  await assert.rejects(
    () => client.rpc('cloud_check_access'),
    (error: unknown) => error instanceof CloudRequestError && error.status === 500,
  )
  await expectError('network', CloudNetworkError)
})

test('SupabaseRestClient invokes native fetch with the global receiver and keeps custom fetchImpl support', async () => {
  let receiverWasGlobal = false
  const brandCheckedFetch = function (this: unknown) {
    receiverWasGlobal = this === globalThis
    if (!receiverWasGlobal) {
      throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
    }
    return Promise.resolve(
      new Response(JSON.stringify({ ok: true, workspaceId: CLOUD_WORKSPACE_ID, role: 'owner' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
  } as typeof fetch

  const client = new SupabaseRestClient({
    url: VALID_URL,
    publishableKey: VALID_KEY,
    getAccessToken: async () => 'test-token',
    fetchImpl: brandCheckedFetch,
  })

  const result = await client.rpc<{ ok: boolean }>('cloud_check_access')
  assert.equal(result.ok, true)
  assert.equal(receiverWasGlobal, true)
})

test('SupabaseRestClient maps genuine network failures to a single CloudNetworkError message', async () => {
  const client = new SupabaseRestClient({
    url: VALID_URL,
    publishableKey: VALID_KEY,
    getAccessToken: async () => 'test-token',
    fetchImpl: (async () => {
      throw new TypeError('Failed to fetch')
    }) as typeof fetch,
  })

  await assert.rejects(
    () => client.rpc('cloud_check_access'),
    (error: unknown) => {
      assert.ok(error instanceof CloudNetworkError)
      assert.equal(
        error.message,
        'Unable to reach the shared cloud workspace. Check your internet connection and try again.',
      )
      assert.doesNotMatch(error.message, /CloudNetworkError:/)
      return true
    },
  )
})

test('SupabaseRestClient maps PostgREST 404 PGRST202/PGRST205 to schema-not-initialized errors', async () => {
  const client = new SupabaseRestClient({
    url: VALID_URL,
    publishableKey: VALID_KEY,
    getAccessToken: async () => 'test-token',
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input)
      const body = url.includes('/rest/v1/rpc/')
        ? {
            code: 'PGRST202',
            message: 'Could not find the function public.cloud_check_access without parameters in the schema cache',
          }
        : {
            code: 'PGRST205',
            message: "Could not find the table 'public.advocates' in the schema cache",
          }
      return new Response(JSON.stringify(body), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch,
  })

  await assert.rejects(
    () => client.rpc('cloud_check_access'),
    (error: unknown) => {
      assert.ok(error instanceof CloudRequestError)
      assert.equal(error.status, 404)
      assert.equal(error.code, 'PGRST202')
      assert.match(error.message, /RPC/i)
      assert.match(error.message, /not initialized/i)
      assert.match(error.message, /migrations/i)
      return true
    },
  )

  await assert.rejects(
    () => client.selectAll('advocates'),
    (error: unknown) => {
      assert.ok(error instanceof CloudRequestError)
      assert.equal(error.status, 404)
      assert.equal(error.code, 'PGRST205')
      assert.match(error.message, /table/i)
      assert.match(error.message, /not initialized/i)
      assert.match(error.message, /migrations/i)
      return true
    },
  )
})

test('cloud row mapping preserves ids, relationships, sequence data, audit and eligible settings', () => {
  const tables = makeTables()
  const state = mapCloudRowsToState({
    advocates: tables.advocates as never[],
    companies: tables.companies as never[],
    advocateCompanies: tables.advocate_companies as never[],
    templates: tables.invoice_templates as never[],
    invoices: tables.invoices as never[],
    items: tables.invoice_items as never[],
    audits: tables.invoice_audit_logs as never[],
    sequences: tables.invoice_sequences as never[],
    expenses: tables.expenses as never[],
    settings: tables.settings as never[],
    artifacts: tables.invoice_pdf_artifacts as never[],
  })

  assert.deepEqual(
    state.advocates.map((item) => [item.id, item.name, item.status]),
    [
      [1, 'Advocate One', 'active'],
      [2, 'Advocate Two', 'inactive'],
    ],
  )
  const company = state.companies[0]
  assert.equal(company.id, 1)
  assert.deepEqual(company.advocateIds, [1])
  assert.equal(state.templates[0].templateConfiguration.variant, 'standard')
  assert.equal(state.templates[0].isDefault, true)

  const invoice = state.invoices[0]
  assert.equal(invoice.id, 7)
  assert.equal(invoice.invoiceNumber, 'SS/DEC/02/2026')
  assert.equal(invoice.isSample, false)
  assert.equal(invoice.subtotal, 1000)
  assert.equal(invoice.totalAmount, 1000)
  assert.equal(invoice.lastPdfPath, `advocatedesk/invoices/7/current/1700000000000-${'a'.repeat(64)}.pdf`)
  assert.equal(invoice.pdfArtifacts?.length, 2)
  assert.deepEqual(
    invoice.pdfArtifacts?.map((artifact) => [artifact.id, artifact.kind, artifact.pageCount, artifact.source]),
    [
      [2, 'current_generated', 2, 'app'],
      [1, 'historical_export', null, 'legacy_migration'],
    ],
  )
  assert.equal(invoice.pdfArtifacts?.[0].bucketId, 'invoice-pdfs')
  assert.equal(invoice.pdfArtifacts?.[0].sha256, 'a'.repeat(64))
  assert.equal(invoice.pdfArtifacts?.[0].sizeBytes, 2400)
  assert.equal(invoice.pdfArtifacts?.[1].exportedAt, '2026-01-01T00:00:00.000Z')
  assert.equal(invoice.items[0].id, 35)
  assert.equal(invoice.items[0].orderDate, '')
  assert.equal(invoice.items[0].borrowerName, 'Borrower')
  assert.equal(invoice.auditLogs[0].action, 'created')
  assert.equal(invoice.auditLogs[0].previousValue, null)
  assert.equal(
    state.sequences[sequenceKey(1, 1, 2026, 'DEC', 'SS/DEC')],
    2,
  )
  assert.equal(state.expenses.length, 0)
  assert.equal(state.nextIds.advocate, 3)
  assert.equal(state.nextIds.item, 36)
  assert.equal(state.nextIds.invoice, 8)

  assert.equal(state.settings.general.businessName, 'Business')
  assert.equal(state.settings.numbering.pattern, '{advocate}/{month}/{seq:2}/{year}')
  assert.equal(state.settings.bank.ifsc, 'IFSC0001')
  assert.deepEqual(state.settings.security, { lockEnabled: false, hasPin: false })

  const settings = cloudSettingsFromRows([
    { key: 'security', value: { lockEnabled: true, hasPin: true } },
    { key: 'seed.initializedAt', value: '2026-01-01' },
    { key: 'general', value: { businessName: 'Only Business' } },
  ])
  assert.deepEqual(settings.security, { lockEnabled: false, hasPin: false })
  assert.equal(settings.general.businessName, 'Only Business')
  assert.equal(settings.bank.accountHolder, 'AdvocateDesk')
})

test('fetchCloudState reads all workspace tables through the client', async () => {
  const tables = makeTables()
  const seen: string[] = []
  const fake = {
    async selectAll(table: string) {
      seen.push(table)
      return structuredClone((tables as Record<string, unknown[]>)[table] ?? [])
    },
  } as unknown as SupabaseRestClient
  const state = await fetchCloudState(fake)
  assert.deepEqual(seen.sort(), [
    'advocate_companies',
    'advocates',
    'companies',
    'expenses',
    'invoice_audit_logs',
    'invoice_items',
    'invoice_pdf_artifacts',
    'invoice_sequences',
    'invoice_templates',
    'invoices',
    'settings',
  ])
  assert.equal(state.invoices.length, 1)
  assert.equal(state.invoices[0].items.length, 1)
  assert.equal(state.invoices[0].pdfArtifacts?.length, 2)
})

class FakeCloudClient {
  tables: Record<string, Record<string, unknown>[]>
  rpcCalls: Array<{ fn: string; args: Record<string, unknown>; options: unknown }> = []
  handlers = new Map<string, (args: Record<string, unknown>) => unknown>()
  uploads: Array<{ bucket: string; path: string; size: number }> = []
  failUpload: Error | null = null

  constructor(tables: Record<string, Record<string, unknown>[]>) {
    this.tables = structuredClone(tables)
  }

  onRpc(fn: string, handler: (args: Record<string, unknown>) => unknown) {
    this.handlers.set(fn, handler)
  }

  async selectAll(table: string) {
    return structuredClone(this.tables[table] ?? [])
  }

  async rpc(fn: string, args: Record<string, unknown> = {}, options?: unknown) {
    this.rpcCalls.push({ fn, args: structuredClone(args), options })
    const handler = this.handlers.get(fn)
    if (handler) return handler(args)
    return {}
  }

  async uploadObject(bucket: string, path: string, bytes: Uint8Array) {
    if (this.failUpload) throw this.failUpload
    this.uploads.push({ bucket, path, size: bytes.byteLength })
  }

  async downloadObject() {
    return new Blob(['%PDF-'])
  }
}

function makeCloudApi(tables = makeTables(), overrides: Partial<CloudContext> = {}) {
  const fake = new FakeCloudClient(tables)
  const client = fake as unknown as SupabaseRestClient
  const context: CloudContext = { client, workspace: new CloudWorkspace(client), ...overrides }
  return { fake, api: createCloudApi(context) }
}

test('cloud API reads workspace data and previews invoice numbers without localStorage', async () => {
  const { fake, api } = makeCloudApi()
  fake.onRpc('next_invoice_number_preview', () => 'SS/DEC/03/2026')

  const settings = await api.settings.get()
  assert.equal(settings.bank.bankName, 'Bank')
  assert.deepEqual(settings.security, { lockEnabled: false, hasPin: false })

  const invoices = await api.invoices.list()
  assert.equal(invoices.length, 1)
  assert.equal(invoices[0].invoiceNumber, 'SS/DEC/02/2026')
  assert.equal(invoices[0].advocateName, 'Advocate One')
  assert.equal(invoices[0].companyShortName, 'CO1')

  const invoice = await api.invoices.get(7)
  assert.equal(invoice.items.length, 1)
  assert.equal(invoice.items[0].id, 35)
  assert.equal(invoice.auditLogs.length, 1)

  const dashboard = await api.dashboard.get()
  assert.equal(dashboard.stats.totalInvoices, 1)
  assert.equal(dashboard.stats.totalBilled, 1000)

  const next = await api.invoices.nextNumber({
    advocateId: 1,
    companyId: 1,
    invoiceDate: '2026-12-25',
  })
  assert.deepEqual(next, { invoiceNumber: 'SS/DEC/03/2026', previewOnly: true })
  const call = fake.rpcCalls.find((item) => item.fn === 'next_invoice_number_preview')
  assert.deepEqual(call?.args, { p_advocate_id: 1, p_company_id: 1, p_invoice_date: '2026-12-25' })

  const info = await api.app.getInfo()
  assert.match(info.version, /Cloud Workspace/)
  assert.equal(info.isDesktop, false)
  await assert.rejects(() => api.settings.restore(), /Cloud restore is disabled/i)
  await assert.rejects(() => api.auth.setPin('1234'), /local-only/i)
})

test('cloud API writes go through RPCs and reload state', async () => {
  const { fake, api } = makeCloudApi()
  const rpcNames: string[] = []
  const now = new Date().toISOString()

  fake.onRpc('cloud_create_invoice', (args) => {
    const payload = args.p_payload as Record<string, unknown>
    const items = args.p_items as Record<string, unknown>[]
    const id = Math.max(...fake.tables.invoices.map((row) => Number(row.id))) + 1
    const invoiceNumber = args.p_auto_number ? 'SS/DEC/03/2026' : String(payload.invoiceNumber)
    fake.tables.invoices.push({
      id,
      invoice_number: invoiceNumber,
      advocate_id: payload.advocateId,
      company_id: payload.companyId,
      template_id: payload.templateId,
      invoice_date: payload.invoiceDate,
      billing_period: payload.billingPeriod,
      reference_number: payload.referenceNumber,
      subtotal: payload.subtotal,
      tax_amount: payload.taxAmount,
      total_amount: payload.totalAmount,
      amount_received: 0,
      document_status: 'draft',
      payment_status: 'unpaid',
      notes: payload.notes,
      metadata: payload.metadata,
      snapshot_json: payload.snapshot,
      is_sample: false,
      created_at: now,
      updated_at: now,
    })
    for (const item of items) {
      fake.tables.invoice_items.push({
        id: 100 + fake.tables.invoice_items.length,
        invoice_id: id,
        position: item.position,
        serial_number: item.serialNumber,
        borrower_name: item.borrowerName,
        loan_number: item.loanNumber,
        case_number: item.caseNumber,
        order_date: item.orderDate || null,
        location: item.location,
        description: item.description,
        quantity: item.quantity,
        rate: item.rate,
        amount: item.amount,
        extra_fields: item.extraFields,
      })
    }
    fake.tables.invoice_audit_logs.push({
      id: 50,
      invoice_id: id,
      action: payload.auditAction ?? 'created',
      previous_value: null,
      new_value: { invoiceNumber },
      created_at: now,
      actor_firebase_uid: 'uid',
      source: 'app',
    })
    return { id, invoiceNumber }
  })

  fake.onRpc('cloud_update_invoice', (args) => {
    const payload = args.p_payload as Record<string, unknown>
    const row = fake.tables.invoices.find((item) => Number(item.id) === Number(args.p_id))!
    Object.assign(row, {
      invoice_number: payload.manualNumber ?? row.invoice_number,
      subtotal: payload.subtotal,
      tax_amount: payload.taxAmount,
      total_amount: payload.totalAmount,
      notes: payload.notes,
      metadata: payload.metadata,
      snapshot_json: payload.snapshot,
      updated_at: now,
    })
    return { id: args.p_id, invoiceNumber: row.invoice_number }
  })

  fake.onRpc('cloud_finalize_invoice', (args) => {
    const row = fake.tables.invoices.find((item) => Number(item.id) === Number(args.p_id))!
    row.document_status = 'finalized'
    return { id: args.p_id }
  })
  fake.onRpc('cloud_record_invoice_payment', (args) => {
    const row = fake.tables.invoices.find((item) => Number(item.id) === Number(args.p_id))!
    row.amount_received = Number(row.amount_received) + Number(args.p_amount)
    row.payment_status = Number(row.amount_received) >= Number(row.total_amount) ? 'paid' : 'partially_paid'
    return { id: args.p_id }
  })
  fake.onRpc('cloud_mark_invoice_unpaid', (args) => {
    const row = fake.tables.invoices.find((item) => Number(item.id) === Number(args.p_id))!
    row.amount_received = 0
    row.payment_status = 'unpaid'
    return { id: args.p_id }
  })
  fake.onRpc('cloud_mark_invoice_paid', (args) => {
    const row = fake.tables.invoices.find((item) => Number(item.id) === Number(args.p_id))!
    row.amount_received = row.total_amount
    row.payment_status = 'paid'
    return { id: args.p_id }
  })
  fake.onRpc('cloud_cancel_invoice', (args) => {
    const row = fake.tables.invoices.find((item) => Number(item.id) === Number(args.p_id))!
    row.document_status = 'cancelled'
    return { id: args.p_id }
  })
  fake.onRpc('cloud_update_settings', (args) => {
    const payload = args.p_payload as Record<string, unknown>
    for (const [key, value] of Object.entries(payload)) {
      const existing = fake.tables.settings.find((row) => row.key === key)
      if (existing) existing.value = value
      else fake.tables.settings.push({ key, value, updated_at: now })
    }
    return { updatedKeys: Object.keys(payload) }
  })

  const originalRpc = fake.rpc.bind(fake)
  fake.rpc = async (fn: string, args?: Record<string, unknown>, options?: unknown) => {
    rpcNames.push(fn)
    return originalRpc(fn, args, options)
  }

  const created = await api.invoices.create({
    advocateId: 1,
    companyId: 1,
    templateId: 1,
    invoiceNumber: '',
    autoNumber: true,
    invoiceDate: '2026-12-25',
    billingPeriod: '',
    referenceNumber: 'REF-2',
    notes: 'New draft',
    metadata: { taxMode: 'none', taxRate: 0 },
    items: [
      {
        id: 0,
        position: 1,
        serialNumber: 1,
        borrowerName: 'Borrower 2',
        loanNumber: '',
        caseNumber: '',
        orderDate: '',
        location: '',
        description: 'Service two',
        quantity: 2,
        rate: 500,
        amount: 0,
        extraFields: {},
      },
    ],
  } as never)

  assert.equal(created.id, 8)
  assert.equal(created.invoiceNumber, 'SS/DEC/03/2026')
  assert.equal(created.documentStatus, 'draft')
  assert.equal(created.subtotal, 1000)
  assert.equal(created.taxAmount, 0)
  assert.equal(created.totalAmount, 1000)
  assert.equal(created.items[0].description, 'Service two')
  const createCall = fake.rpcCalls.find((item) => item.fn === 'cloud_create_invoice')
  assert.equal(createCall?.args.p_auto_number, true)
  assert.equal(createCall?.options && (createCall.options as { forceRefresh?: boolean }).forceRefresh, true)
  const createPayload = createCall?.args.p_payload as Record<string, unknown>
  assert.equal(createPayload.autoNumber, undefined)
  assert.equal(createPayload.invoiceNumber, undefined)
  assert.equal(createPayload.subtotal, 1000)
  assert.equal(createPayload.totalAmount, 1000)
  assert.equal((createPayload.metadata as Record<string, unknown>).taxMode, 'none')
  const createItems = createCall?.args.p_items as Record<string, unknown>[]
  assert.equal(createItems[0].amount, 1000)
  assert.equal(createItems[0].position, 1)
  assert.equal(createItems[0].serialNumber, 1)
  assert.equal(createItems[0].description, 'Service two')

  const updated = await api.invoices.update(created.id, {
    advocateId: 1,
    companyId: 1,
    templateId: 1,
    invoiceNumber: 'MANUAL/01/2026',
    autoNumber: false,
    invoiceDate: '2026-12-25',
    billingPeriod: '',
    referenceNumber: 'REF-2',
    notes: 'Updated draft',
    metadata: { taxMode: 'none', taxRate: 0 },
    items: [
      {
        id: 0,
        position: 1,
        serialNumber: 1,
        borrowerName: 'Borrower 2',
        loanNumber: '',
        caseNumber: '',
        orderDate: '',
        location: '',
        description: 'Service two',
        quantity: 2,
        rate: 500,
        amount: 0,
        extraFields: {},
      },
    ],
  } as never)
  assert.equal(updated.invoiceNumber, 'MANUAL/01/2026')
  assert.equal(updated.notes, 'Updated draft')
  const updateCall = fake.rpcCalls.find((item) => item.fn === 'cloud_update_invoice')
  const updatePayload = updateCall?.args.p_payload as Record<string, unknown>
  assert.equal(updatePayload.manualNumber, 'MANUAL/01/2026')
  assert.equal(updatePayload.invoiceNumber, undefined)

  const finalized = await api.invoices.finalize(created.id)
  assert.equal(finalized.documentStatus, 'finalized')
  const partial = await api.invoices.recordPayment(created.id, { amount: 400, note: 'Part' })
  assert.equal(partial.amountReceived, 400)
  assert.equal(partial.paymentStatus, 'partially_paid')
  const unpaid = await api.invoices.markUnpaid(created.id)
  assert.equal(unpaid.amountReceived, 0)
  assert.equal(unpaid.paymentStatus, 'unpaid')
  const paid = await api.invoices.markPaid(created.id)
  assert.equal(paid.amountReceived, 1000)
  assert.equal(paid.paymentStatus, 'paid')
  const cancelled = await api.invoices.cancel(created.id, 'Duplicate billing')
  assert.equal(cancelled.documentStatus, 'cancelled')
  const cancelCall = fake.rpcCalls.find((item) => item.fn === 'cloud_cancel_invoice')
  assert.deepEqual(cancelCall?.args, { p_id: 8, p_reason: 'Duplicate billing' })

  const savedSettings = await api.settings.update({
    general: {
      applicationName: 'AdvocateDesk',
      businessName: 'Cloud Business',
      tagline: 'Tagline',
      currency: 'INR',
      dateFormat: 'DD/MM/YYYY',
    },
  })
  assert.equal(savedSettings.general.businessName, 'Cloud Business')
  const settingsCall = fake.rpcCalls.find((item) => item.fn === 'cloud_update_settings')
  assert.deepEqual(Object.keys(settingsCall?.args.p_payload as Record<string, unknown>), ['general'])

  assert.ok(rpcNames.includes('cloud_create_invoice'))
  assert.ok(rpcNames.includes('cloud_update_invoice'))
  assert.ok(rpcNames.includes('cloud_finalize_invoice'))
  assert.ok(rpcNames.includes('cloud_record_invoice_payment'))
  assert.ok(rpcNames.includes('cloud_mark_invoice_paid'))
  assert.ok(rpcNames.includes('cloud_mark_invoice_unpaid'))
  assert.ok(rpcNames.includes('cloud_cancel_invoice'))
  assert.ok(rpcNames.includes('cloud_update_settings'))
})

test('cloud API PDF export generates, uploads privately, registers artifact and downloads', async () => {
  const sha256 = 'a'.repeat(64)
  const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])
  const generatedFor: number[] = []
  const delivered: Array<{ fileName: string; size: number }> = []
  const { fake, api } = makeCloudApi(makeTables(), {
    generatePdf: async (invoice) => {
      generatedFor.push(invoice.id)
      return {
        fileName: 'invoice-SS-DEC-02-2026.pdf',
        pageCount: 2,
        sha256,
        blob: new Blob([bytes], { type: 'application/pdf' }),
        bytes,
      }
    },
    deliverPdf: async (blob, fileName) => {
      delivered.push({ fileName, size: blob.size })
    },
  })
  fake.onRpc('cloud_register_pdf_artifact', () => ({ id: 1 }))

  const result = await api.invoices.exportPdf(7)
  assert.deepEqual(result, { canceled: false, path: 'invoice-SS-DEC-02-2026.pdf' })
  assert.deepEqual(generatedFor, [7])

  assert.equal(fake.uploads.length, 1)
  const upload = fake.uploads[0]
  assert.equal(upload.bucket, 'invoice-pdfs')
  assert.match(upload.path, new RegExp(`^advocatedesk/invoices/7/current/\\d+-${sha256}\\.pdf$`))
  assert.equal(upload.size, bytes.byteLength)

  const registerCall = fake.rpcCalls.find((item) => item.fn === 'cloud_register_pdf_artifact')
  assert.ok(registerCall)
  assert.deepEqual(registerCall.options, { forceRefresh: true })
  const args = registerCall.args
  assert.equal(args.p_invoice_id, 7)
  assert.equal(args.p_storage_path, upload.path)
  assert.equal(args.p_sha256, sha256)
  assert.equal(args.p_size_bytes, bytes.byteLength)
  assert.equal(args.p_page_count, 2)
  assert.match(String(args.p_exported_at), /^\d{4}-\d{2}-\d{2}T/)

  assert.deepEqual(delivered, [{ fileName: 'invoice-SS-DEC-02-2026.pdf', size: bytes.byteLength }])
})

test('cloud PDF artifact download uses authenticated Storage access and never public URLs', async () => {
  const requested: Array<{ bucket: string; path: string }> = []
  const delivered: Array<{ fileName: string; size: number }> = []
  const context: CloudContext = {
    client: {
      async downloadObject(bucket: string, objectPath: string) {
        requested.push({ bucket, path: objectPath })
        return new Blob(['%PDF-1.7'], { type: 'application/pdf' })
      },
    } as unknown as SupabaseRestClient,
    workspace: {} as CloudWorkspace,
    deliverPdf: async (blob, fileName) => {
      delivered.push({ fileName, size: blob.size })
    },
  }
  const artifact = {
    bucketId: 'invoice-pdfs',
    storagePath: `advocatedesk/invoices/7/current/1700000000000-${'a'.repeat(64)}.pdf`,
  }
  const fileName = await downloadCloudPdfArtifact(artifact, context)
  assert.equal(fileName, `1700000000000-${'a'.repeat(64)}.pdf`)
  assert.deepEqual(requested, [
    { bucket: 'invoice-pdfs', path: `advocatedesk/invoices/7/current/1700000000000-${'a'.repeat(64)}.pdf` },
  ])
  assert.deepEqual(delivered, [{ fileName, size: 8 }])

  await assert.rejects(
    () =>
      downloadCloudPdfArtifact(artifact, {
        ...context,
        client: {
          async downloadObject() {
            throw new CloudAccessDeniedError('Your account is not an active member.')
          },
        } as unknown as SupabaseRestClient,
      }),
    CloudAccessDeniedError,
  )
})

test('cloud API PDF export never registers or downloads when private upload fails', async () => {
  const bytes = new Uint8Array([37, 80, 68, 70, 45])
  let delivered = false
  const { fake, api } = makeCloudApi(makeTables(), {
    generatePdf: async () => ({
      fileName: 'invoice-SS-DEC-02-2026.pdf',
      pageCount: 1,
      sha256: 'b'.repeat(64),
      blob: new Blob([bytes], { type: 'application/pdf' }),
      bytes,
    }),
    deliverPdf: async () => {
      delivered = true
    },
  })
  fake.failUpload = new Error('Storage upload denied')

  await assert.rejects(() => api.invoices.exportPdf(7), /Storage upload denied/)
  assert.equal(fake.uploads.length, 0)
  assert.equal(fake.rpcCalls.some((item) => item.fn === 'cloud_register_pdf_artifact'), false)
  assert.equal(delivered, false)
})

test('cloud API propagates write failures without falling back to localStorage', async () => {
  const { fake, api } = makeCloudApi()
  fake.onRpc('cloud_finalize_invoice', () => {
    throw new CloudAccessDeniedError('Your account is not an active member of the workspace.')
  })
  await assert.rejects(() => api.invoices.finalize(7), CloudAccessDeniedError)
  const row = fake.tables.invoices[0]
  assert.equal(row.document_status, 'draft')
})

test('offline-cache marker stores no tokens and is scoped to the Firebase project', () => {
  const store = new Map<string, string>()
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
  }
  const saved = saveCachedFirebaseSession(
    { uid: 'uid-owner', email: 'owner@example.test' },
    'advocate-invoice-system-42628',
    storage,
  )
  assert.ok(saved)
  assert.equal(saved.version, 1)
  const raw = store.get(FIREBASE_SESSION_CACHE_KEY) ?? ''
  assert.doesNotMatch(raw, /token|refresh|password|secret/i)
  assert.equal(readCachedFirebaseSession('another-firebase-project', storage), null)
  assert.equal(readCachedFirebaseSession('advocate-invoice-system-42628', storage)?.uid, 'uid-owner')

  const refreshed = saveCachedFirebaseSession(
    { uid: 'uid-owner', email: null },
    'advocate-invoice-system-42628',
    storage,
  )
  assert.equal(refreshed?.email, 'owner@example.test')
  assert.equal(refreshed?.signedInAt, saved.signedInAt)

  clearCachedFirebaseSession(storage)
  assert.equal(readCachedFirebaseSession('advocate-invoice-system-42628', storage), null)
})

test('cloud token provider fails closed offline and never falls back to browser-demo storage', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const setOnline = (onLine: boolean) => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine },
      configurable: true,
      writable: true,
    })
  }
  try {
    setOnline(false)
    await assert.rejects(() => getFirebaseIdToken(), CloudNetworkError)
    setOnline(true)
    await assert.rejects(
      () => getFirebaseIdToken({ forceRefresh: true }),
      CloudAuthenticationError,
    )
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete (globalThis as { navigator?: unknown }).navigator
  }
})

test('cloud connection check reports connected, offline, auth-required, access-denied and error states', async () => {
  const makeContext = (rpc: () => Promise<unknown>): CloudContext => {
    const client = { rpc } as unknown as SupabaseRestClient
    return { client, workspace: new CloudWorkspace(client) }
  }
  const connected = await checkCloudWorkspaceConnection(
    makeContext(async () => ({ ok: true, workspaceId: CLOUD_WORKSPACE_ID, role: 'owner' })),
  )
  assert.equal(connected.status, 'connected')
  assert.equal(connected.role, 'owner')

  const offline = await checkCloudWorkspaceConnection(
    makeContext(async () => {
      throw new CloudNetworkError('offline')
    }),
  )
  assert.equal(offline.status, 'offline')

  const auth = await checkCloudWorkspaceConnection(
    makeContext(async () => {
      throw new CloudAuthenticationError('sign in')
    }),
  )
  assert.equal(auth.status, 'authentication-required')

  const denied = await checkCloudWorkspaceConnection(
    makeContext(async () => {
      throw new CloudAccessDeniedError('denied')
    }),
  )
  assert.equal(denied.status, 'access-denied')
  assert.equal(denied.message, 'denied')

  const missingClaim = await checkCloudWorkspaceConnection(
    makeContext(async () => {
      throw new CloudAccessDeniedError('missing role="authenticated" custom claim')
    }),
  )
  assert.equal(missingClaim.status, 'access-denied')
  assert.match(missingClaim.message, /role="authenticated"/)

  const failed = await checkCloudWorkspaceConnection(
    makeContext(async () => {
      throw new CloudRequestError('boom', 500)
    }),
  )
  assert.equal(failed.status, 'error')
  assert.equal(failed.message, 'boom')
})
