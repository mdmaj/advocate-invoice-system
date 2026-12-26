import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  resolveServerCredentials,
  runUploadCli,
  sha256Hex,
} from '../upload-historical-pdf.mjs'

const SECRET_KEY = ['sb', 'secret', 'unit_test_fake_secret_key_value'].join('_')
const SUPABASE_URL = 'https://unit-test-project.supabase.co'
const STORAGE_PATH = 'advocatedesk/invoices/7/historical/majid123.pdf'
const PDF_BYTES = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'latin1')
const PDF_SHA = sha256Hex(PDF_BYTES)

function baseArtifact(overrides = {}) {
  return {
    invoice_id: 7,
    bucket_id: 'invoice-pdfs',
    storage_path: STORAGE_PATH,
    sha256: PDF_SHA,
    size_bytes: PDF_BYTES.length,
    page_count: 1,
    kind: 'historical_export',
    exported_at: '2026-12-22T11:42:15.265Z',
    created_by_firebase_uid: null,
    source: 'legacy_migration',
    ...overrides,
  }
}

function makeFixture(t, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advocatedesk-upload-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const artifacts = overrides.artifacts ?? [baseArtifact(overrides.artifact)]
  const payloadPath = path.join(dir, 'import-payload.json')
  fs.writeFileSync(
    payloadPath,
    JSON.stringify({ meta: { noWritesPerformed: true }, historical_pdf_artifacts: artifacts }),
  )
  const fileName = overrides.fileName ?? 'majid123.pdf'
  const pdfPath = path.join(dir, fileName)
  fs.writeFileSync(pdfPath, overrides.bytes ?? PDF_BYTES)
  return { dir, payloadPath, pdfPath, fileName }
}

function fakeJwt(claims) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${header}.${payload}.not-a-real-signature`
}

function validEnv(overrides = {}) {
  return {
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: SECRET_KEY,
    ...overrides,
  }
}

function makeResponse(status, options = {}) {
  const bytes = options.bytes ?? Buffer.alloc(0)
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return options.text ?? ''
    },
    async arrayBuffer() {
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    },
  }
}

async function invoke({ argv, env = validEnv(), fetchImpl } = {}) {
  const stdout = []
  const stderr = []
  const fetchCalls = []
  const failFetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body })
    throw new Error('Network access is forbidden in this test')
  }
  const result = await runUploadCli({
    argv,
    env,
    fetchImpl: async (url, init = {}) => {
      if (!fetchImpl) return failFetch(url, init)
      fetchCalls.push({ url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body })
      return fetchImpl(String(url), init, fetchCalls.length)
    },
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
  })
  return { ...result, out: stdout.join('\n'), err: stderr.join('\n'), fetchCalls }
}

function assertNoSecretLeak(result) {
  assert.equal(result.out.includes(SECRET_KEY), false)
  assert.equal(result.err.includes(SECRET_KEY), false)
}

test('historical upload dry-run validates payload/file metadata without network or credentials', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--dry-run'],
    env: validEnv(),
  })
  assert.equal(result.exitCode, 0)
  assert.equal(result.fetchCalls.length, 0)
  assert.equal(result.err, '')
  assertNoSecretLeak(result)
  const parsed = JSON.parse(result.out)
  assert.equal(parsed.dryRun, true)
  assert.equal(parsed.uploadsPerformed, false)
  assert.deepEqual(parsed.plan, [
    {
      invoiceId: 7,
      storagePath: STORAGE_PATH,
      sha256: PDF_SHA,
      sizeBytes: PDF_BYTES.length,
      pageCount: 1,
      fileName: 'majid123.pdf',
      kind: 'historical_export',
    },
  ])
})

test('historical upload requires explicit confirmation and rejects both modes together', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)

  const noGate = await invoke({ argv: ['--payload', payloadPath, '--file', pdfPath] })
  assert.equal(noGate.exitCode, 2)
  assert.match(noGate.err, /Refusing to upload without --confirm-upload/)
  assert.equal(noGate.fetchCalls.length, 0)
  assertNoSecretLeak(noGate)

  const both = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--dry-run', '--confirm-upload'],
  })
  assert.equal(both.exitCode, 2)
  assert.match(both.err, /Use either --dry-run or --confirm-upload/)
  assert.equal(both.fetchCalls.length, 0)
  assertNoSecretLeak(both)
})

test('historical upload refuses non-payload files such as Panels.pdf', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  const panelsPath = path.join(path.dirname(pdfPath), 'Panels.pdf')
  fs.writeFileSync(panelsPath, PDF_BYTES)

  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', panelsPath, '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(result.exitCode, 1)
  assert.match(result.err, /Upload refused: Panels\.pdf is not a historical invoice PDF in the payload/)
  assert.equal(result.fetchCalls.length, 0)
  assertNoSecretLeak(result)
})

test('historical upload refuses tampered PDFs, wrong size, invalid PDF and non-historical artifacts', async (t) => {
  const tampered = makeFixture(t, {
    bytes: Buffer.concat([PDF_BYTES, Buffer.from('tamper\n')]),
  })
  const tamperedResult = await invoke({
    argv: ['--payload', tampered.payloadPath, '--file', tampered.pdfPath, '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(tamperedResult.exitCode, 1)
  assert.match(tamperedResult.err, /SHA-256 does not match the export payload/)
  assert.equal(tamperedResult.fetchCalls.length, 0)

  const wrongSize = makeFixture(t, { artifact: { size_bytes: PDF_BYTES.length + 1 } })
  const wrongSizeResult = await invoke({
    argv: ['--payload', wrongSize.payloadPath, '--file', wrongSize.pdfPath, '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(wrongSizeResult.exitCode, 1)
  assert.match(wrongSizeResult.err, /size does not match the export payload/)
  assert.equal(wrongSizeResult.fetchCalls.length, 0)

  const notPdf = Buffer.from('NOTPDF-1.7 content\n', 'latin1')
  const notPdfFixture = makeFixture(t, {
    bytes: notPdf,
    artifact: { sha256: sha256Hex(notPdf), size_bytes: notPdf.length },
  })
  const notPdfResult = await invoke({
    argv: ['--payload', notPdfFixture.payloadPath, '--file', notPdfFixture.pdfPath, '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(notPdfResult.exitCode, 1)
  assert.match(notPdfResult.err, /is not a valid PDF/)
  assert.equal(notPdfResult.fetchCalls.length, 0)

  const nonHistorical = makeFixture(t, {
    artifact: { kind: 'current_generated', storage_path: 'advocatedesk/invoices/7/current/123-' + PDF_SHA + '.pdf' },
    fileName: 'current.pdf',
  })
  const nonHistoricalResult = await invoke({
    argv: ['--payload', nonHistorical.payloadPath, '--file', nonHistorical.pdfPath, '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(nonHistoricalResult.exitCode, 1)
  assert.match(nonHistoricalResult.err, /contains no historical PDF artifacts/)
  assert.equal(nonHistoricalResult.fetchCalls.length, 0)
})

test('historical upload refuses invalid storage paths and missing payload files', async (t) => {
  const invalidPath = makeFixture(t, {
    artifact: { storage_path: 'advocatedesk/invoices/7/historical/../evil.pdf' },
    fileName: 'evil.pdf',
  })
  const invalidPathResult = await invoke({
    argv: ['--payload', invalidPath.payloadPath, '--file', invalidPath.pdfPath, '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(invalidPathResult.exitCode, 1)
  assert.match(invalidPathResult.err, /historical PDF storage path is invalid/)
  assert.equal(invalidPathResult.fetchCalls.length, 0)

  const missingFile = makeFixture(t)
  const missingResult = await invoke({
    argv: ['--payload', missingFile.payloadPath, '--file', path.join(missingFile.dir, 'missing.pdf'), '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(missingResult.exitCode, 1)
  assert.match(missingResult.err, /file not found/)
  assert.equal(missingResult.fetchCalls.length, 0)

  const twoArtifacts = [
    baseArtifact(),
    baseArtifact({
      invoice_id: 8,
      storage_path: 'advocatedesk/invoices/8/historical/second.pdf',
    }),
  ]
  const missingSecond = makeFixture(t, { artifacts: twoArtifacts })
  const missingSecondResult = await invoke({
    argv: ['--payload', missingSecond.payloadPath, '--file', missingSecond.pdfPath, '--confirm-upload'],
    env: validEnv(),
  })
  assert.equal(missingSecondResult.exitCode, 1)
  assert.match(missingSecondResult.err, /missing --file for advocatedesk\/invoices\/8\/historical\/second\.pdf/)
  assert.equal(missingSecondResult.fetchCalls.length, 0)
})

test('historical upload rejects missing or non-server-only credentials without echoing secrets', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  const argv = ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload']

  const missingUrl = await invoke({ argv, env: { SUPABASE_SERVICE_ROLE_KEY: SECRET_KEY } })
  assert.equal(missingUrl.exitCode, 2)
  assert.match(missingUrl.err, /SUPABASE_URL must be a valid HTTPS Supabase project URL/)
  assert.equal(missingUrl.fetchCalls.length, 0)
  assertNoSecretLeak(missingUrl)

  const insecureUrl = await invoke({
    argv,
    env: validEnv({ SUPABASE_URL: 'http://unit-test-project.supabase.co' }),
  })
  assert.equal(insecureUrl.exitCode, 2)
  assert.match(insecureUrl.err, /SUPABASE_URL must be a valid HTTPS Supabase project URL/)
  assert.equal(insecureUrl.fetchCalls.length, 0)

  const missingKey = await invoke({ argv, env: { SUPABASE_URL } })
  assert.equal(missingKey.exitCode, 2)
  assert.match(missingKey.err, /Missing SUPABASE_SERVICE_ROLE_KEY/)
  assert.equal(missingKey.fetchCalls.length, 0)

  const publishable = 'sb_publishable_fake_publishable_value'
  const publishableResult = await invoke({
    argv,
    env: validEnv({ SUPABASE_SERVICE_ROLE_KEY: publishable }),
  })
  assert.equal(publishableResult.exitCode, 2)
  assert.match(publishableResult.err, /must be a server-only secret key, not a publishable key/)
  assert.equal(publishableResult.err.includes(publishable), false)
  assert.equal(publishableResult.fetchCalls.length, 0)

  for (const role of ['anon', 'authenticated']) {
    const jwt = fakeJwt({ role, sub: 'not-a-real-user' })
    const jwtResult = await invoke({ argv, env: validEnv({ SUPABASE_SERVICE_ROLE_KEY: jwt }) })
    assert.equal(jwtResult.exitCode, 2)
    assert.match(jwtResult.err, /must not be an anon\/publishable\/user JWT/)
    assert.equal(jwtResult.err.includes(jwt), false)
    assert.equal(jwtResult.fetchCalls.length, 0)
  }
})

test('SUPABASE_SECRET_KEY alias is accepted for server-side uploads', () => {
  const credentials = resolveServerCredentials({
    SUPABASE_URL: `${SUPABASE_URL}/`,
    SUPABASE_SECRET_KEY: SECRET_KEY,
  })
  assert.deepEqual(credentials, { supabaseUrl: SUPABASE_URL, serviceKey: SECRET_KEY })
})

test('historical upload performs immutable POST with x-upsert:false and verifies read-back SHA-256', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  let uploadedBytes = null

  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: { SUPABASE_URL, SUPABASE_SECRET_KEY: SECRET_KEY },
    fetchImpl: async (url, init) => {
      if (init.method === 'GET') {
        if (!uploadedBytes) return makeResponse(404)
        return makeResponse(200, { bytes: uploadedBytes })
      }
      if (init.method === 'POST') {
        assert.equal(init.headers['x-upsert'], 'false')
        assert.equal(init.headers['Content-Type'], 'application/pdf')
        assert.equal(init.headers.apikey, SECRET_KEY)
        assert.equal(init.headers.Authorization, `Bearer ${SECRET_KEY}`)
        assert.deepEqual(Buffer.from(init.body), PDF_BYTES)
        assert.match(url, /\/storage\/v1\/object\/invoice-pdfs\/advocatedesk\/invoices\/7\/historical\/majid123\.pdf$/)
        uploadedBytes = Buffer.from(init.body)
        return makeResponse(200, { text: '{"Key":"invoice-pdfs/advocatedesk/invoices/7/historical/majid123.pdf"}' })
      }
      throw new Error(`unexpected method ${init.method}`)
    },
  })

  assert.equal(result.exitCode, 0)
  assert.equal(result.err, '')
  assertNoSecretLeak(result)
  assert.equal(result.fetchCalls.length, 3)
  assert.equal(result.fetchCalls[0].method, 'GET')
  assert.equal(
    result.fetchCalls[0].url,
    `${SUPABASE_URL}/storage/v1/object/authenticated/invoice-pdfs/advocatedesk/invoices/7/historical/majid123.pdf`,
  )
  assert.equal(result.fetchCalls[1].method, 'POST')
  assert.equal(result.fetchCalls[2].method, 'GET')
  const parsed = JSON.parse(result.out)
  assert.equal(parsed.status, 'historical-pdf-uploaded-and-verified')
  assert.equal(parsed.uploadsPerformed, true)
  assert.deepEqual(parsed.results, [
    {
      invoiceId: 7,
      storagePath: STORAGE_PATH,
      sha256: PDF_SHA,
      sizeBytes: PDF_BYTES.length,
      action: 'uploaded',
      verified: true,
    },
  ])
})

test('historical upload is idempotent when the immutable object already matches', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: validEnv(),
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'GET')
      return makeResponse(200, { bytes: PDF_BYTES })
    },
  })
  assert.equal(result.exitCode, 0)
  assert.equal(result.fetchCalls.length, 1)
  assert.equal(result.fetchCalls[0].method, 'GET')
  const parsed = JSON.parse(result.out)
  assert.equal(parsed.results[0].action, 'already-present')
  assert.equal(parsed.results[0].verified, true)
  assertNoSecretLeak(result)
})

test('historical upload refuses to overwrite an existing object with different content', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  const different = Buffer.from('%PDF-1.7\ndifferent content\n%%EOF\n', 'latin1')
  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: validEnv(),
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'GET')
      return makeResponse(200, { bytes: different })
    },
  })
  assert.equal(result.exitCode, 1)
  assert.equal(result.fetchCalls.length, 1)
  assert.equal(result.fetchCalls.some((call) => call.method === 'POST'), false)
  assert.match(result.err, /Existing object .* has different content; refusing to overwrite/)
  assertNoSecretLeak(result)
})

test('historical upload treats a concurrent already-created object as idempotent', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  let gets = 0
  const stateful = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: validEnv(),
    fetchImpl: async (_url, init) => {
      if (init.method === 'GET') {
        gets += 1
        // First GET sees 404; after the 409 conflict the object exists and matches.
        return gets >= 2 ? makeResponse(200, { bytes: PDF_BYTES }) : makeResponse(404)
      }
      if (init.method === 'POST') return makeResponse(409, { text: '{"message":"The resource already exists"}' })
      throw new Error(`unexpected method ${init.method}`)
    },
  })
  assert.equal(stateful.exitCode, 0)
  const parsed = JSON.parse(stateful.out)
  assert.equal(parsed.results[0].action, 'already-present')
  assert.equal(parsed.results[0].verified, true)
  assert.equal(stateful.fetchCalls.filter((call) => call.method === 'POST').length, 1)
  assertNoSecretLeak(stateful)
})

test('historical upload treats Supabase HTTP 400 not_found as an absent object', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  let uploadedBytes = null
  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: validEnv(),
    fetchImpl: async (_url, init) => {
      if (init.method === 'GET') {
        if (!uploadedBytes) {
          return makeResponse(400, {
            text: JSON.stringify({
              statusCode: '404',
              error: 'not_found',
              message: 'Object not found',
              code: 'NoSuchKey',
            }),
          })
        }
        return makeResponse(200, { bytes: uploadedBytes })
      }
      if (init.method === 'POST') {
        uploadedBytes = Buffer.from(init.body)
        return makeResponse(200, { text: '{}' })
      }
      throw new Error(`unexpected method ${init.method}`)
    },
  })
  assert.equal(result.exitCode, 0)
  const parsed = JSON.parse(result.out)
  assert.equal(parsed.status, 'historical-pdf-uploaded-and-verified')
  assert.equal(parsed.results[0].action, 'uploaded')
  assert.equal(parsed.results[0].verified, true)
  assertNoSecretLeak(result)
})

test('historical upload keeps unrelated HTTP 400 read errors fatal', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: validEnv(),
    fetchImpl: async (_url, init) => {
      assert.equal(init.method, 'GET')
      return makeResponse(400, { text: '{"statusCode":"400","error":"InvalidRequest"}' })
    },
  })
  assert.equal(result.exitCode, 1)
  assert.equal(result.fetchCalls.some((call) => call.method === 'POST'), false)
  assert.match(result.err, /Storage read failed with HTTP 400/)
  assertNoSecretLeak(result)
})

test('historical upload reports safe HTTP errors and redacts the service key', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  let postSeen = false
  const result = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: validEnv(),
    fetchImpl: async (_url, init) => {
      if (init.method === 'GET') return makeResponse(404)
      if (init.method === 'POST') {
        postSeen = true
        return makeResponse(403, {
          text: JSON.stringify({ message: `permission denied for key ${SECRET_KEY}` }),
        })
      }
      throw new Error(`unexpected method ${init.method}`)
    },
  })
  assert.equal(postSeen, true)
  assert.equal(result.exitCode, 1)
  assert.match(result.err, /Storage upload failed with HTTP 403/)
  assert.match(result.err, /\[redacted-key\]/)
  assertNoSecretLeak(result)
})

test('historical upload fails when read-back verification does not match the uploaded bytes', async (t) => {
  const { payloadPath, pdfPath } = makeFixture(t)
  const corrupt = Buffer.from('%PDF-1.7\ncorrupted on server\n%%EOF\n', 'latin1')
  let gets = 0
  const stateful = await invoke({
    argv: ['--payload', payloadPath, '--file', pdfPath, '--confirm-upload'],
    env: validEnv(),
    fetchImpl: async (_url, init) => {
      if (init.method === 'GET') {
        gets += 1
        // First GET checks absence; read-back GET returns corrupt content.
        return gets === 1 ? makeResponse(404) : makeResponse(200, { bytes: corrupt })
      }
      if (init.method === 'POST') return makeResponse(200, { text: '{}' })
      throw new Error(`unexpected method ${init.method}`)
    },
  })
  assert.equal(stateful.exitCode, 1)
  assert.match(stateful.err, /failed SHA-256\/size verification/)
  assertNoSecretLeak(stateful)
})
