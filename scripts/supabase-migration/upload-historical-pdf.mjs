#!/usr/bin/env node
/**
 * Server-side immutable upload of historical invoice PDFs to private Supabase
 * Storage (`invoice-pdfs` bucket). Gated: requires server-only credentials and
 * --confirm-upload (or --dry-run). Never uploads current PDFs or arbitrary files
 * (for example Panels.pdf); only artifacts listed as `historical_export` in the
 * private export payload are accepted, after SHA-256 and size verification.
 *
 * Usage:
 *   SUPABASE_URL="https://<project>.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="<server-only secret>" \
 *   node scripts/supabase-migration/upload-historical-pdf.mjs \
 *     --payload "<backup-dir>/import-payload.json" \
 *     --file "<backup-dir>/copy-a/majid123.pdf" \
 *     --confirm-upload
 *
 * `SUPABASE_SECRET_KEY` is accepted as an alias for `SUPABASE_SERVICE_ROLE_KEY`.
 * Prefer upload before import-payload.mjs, because the data import verifies the
 * historical object exists before inserting its artifact metadata row.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const BUCKET_ID = 'invoice-pdfs'
const USAGE =
  'Usage: [SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... (or SUPABASE_SECRET_KEY=...)] node scripts/supabase-migration/upload-historical-pdf.mjs --payload <import-payload.json> --file <historical.pdf> [--dry-run | --confirm-upload]'

class UploadCliError extends Error {
  constructor(message, exitCode = 1, showUsage = false) {
    super(message)
    this.name = 'UploadCliError'
    this.exitCode = exitCode
    this.showUsage = showUsage
  }
}

export function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function argValues(args, flag) {
  const values = []
  for (let index = 0; index < args.length - 1; index += 1) {
    if (args[index] === flag) values.push(args[index + 1])
  }
  return values
}

function readUploadPlan({ argv }) {
  const payloadPath = argValues(argv, '--payload')[0] ?? ''
  const filePaths = argValues(argv, '--file')
  const dryRun = argv.includes('--dry-run')
  const confirmUpload = argv.includes('--confirm-upload')

  if (!payloadPath) throw new UploadCliError('Missing --payload', 2, true)
  if (filePaths.length === 0) throw new UploadCliError('Missing --file', 2, true)
  if (dryRun && confirmUpload) throw new UploadCliError('Use either --dry-run or --confirm-upload', 2, true)
  if (!dryRun && !confirmUpload) {
    throw new UploadCliError('Refusing to upload without --confirm-upload (or use --dry-run)', 2, true)
  }

  let payload
  try {
    payload = JSON.parse(fs.readFileSync(path.resolve(payloadPath), 'utf8'))
  } catch (error) {
    throw new UploadCliError(`Upload refused: unable to read payload JSON (${error.code ?? 'parse error'})`)
  }
  if (!Array.isArray(payload.historical_pdf_artifacts)) {
    throw new UploadCliError('Upload refused: payload has no historical_pdf_artifacts list')
  }
  const artifacts = payload.historical_pdf_artifacts.filter(
    (artifact) => artifact?.kind === 'historical_export',
  )
  if (artifacts.length === 0) {
    throw new UploadCliError('Upload refused: payload contains no historical PDF artifacts')
  }

  const uploads = []
  const matchedFiles = new Set()
  for (const filePath of filePaths) {
    const resolved = path.resolve(filePath)
    if (!fs.existsSync(resolved)) {
      throw new UploadCliError(`Upload refused: file not found (${path.basename(resolved)})`)
    }
    const bytes = fs.readFileSync(resolved)
    const baseName = path.basename(resolved)
    const artifact = artifacts.find(
      (item) => path.basename(String(item.storage_path || '')) === baseName,
    )
    if (!artifact) {
      throw new UploadCliError(`Upload refused: ${baseName} is not a historical invoice PDF in the payload`)
    }
    if (matchedFiles.has(artifact.storage_path)) {
      throw new UploadCliError(`Upload refused: duplicate --file for ${artifact.storage_path}`)
    }
    matchedFiles.add(artifact.storage_path)
    const invoiceId = Number(artifact.invoice_id)
    const expectedPrefix = `advocatedesk/invoices/${invoiceId}/historical/`
    if (
      !Number.isInteger(invoiceId) ||
      !String(artifact.storage_path).startsWith(expectedPrefix) ||
      !/^advocatedesk\/invoices\/\d+\/historical\/[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/.test(
        String(artifact.storage_path),
      )
    ) {
      throw new UploadCliError('Upload refused: historical PDF storage path is invalid')
    }
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-', 'latin1'))) {
      throw new UploadCliError(`Upload refused: ${baseName} is not a valid PDF`)
    }
    if (sha256Hex(bytes) !== artifact.sha256) {
      throw new UploadCliError(`Upload refused: ${baseName} SHA-256 does not match the export payload`)
    }
    if (bytes.length !== Number(artifact.size_bytes)) {
      throw new UploadCliError(`Upload refused: ${baseName} size does not match the export payload`)
    }
    if (artifact.bucket_id !== BUCKET_ID) {
      throw new UploadCliError('Upload refused: historical PDF bucket must be invoice-pdfs')
    }
    uploads.push({ artifact, bytes, baseName })
  }
  for (const artifact of artifacts) {
    if (!matchedFiles.has(artifact.storage_path)) {
      throw new UploadCliError(`Upload refused: missing --file for ${artifact.storage_path}`)
    }
  }

  const plan = uploads.map(({ artifact, bytes, baseName }) => ({
    invoiceId: Number(artifact.invoice_id),
    storagePath: artifact.storage_path,
    sha256: artifact.sha256,
    sizeBytes: bytes.length,
    pageCount: artifact.page_count ?? null,
    fileName: baseName,
    kind: artifact.kind,
  }))
  return { dryRun, plan, uploads }
}

export function resolveServerCredentials(env) {
  const supabaseUrl = String(env.SUPABASE_URL ?? '')
    .trim()
    .replace(/\/+$/, '')
  const serviceKey =
    String(env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim() ||
    String(env.SUPABASE_SECRET_KEY ?? '').trim()

  if (!supabaseUrl || !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(supabaseUrl)) {
    throw new UploadCliError('SUPABASE_URL must be a valid HTTPS Supabase project URL', 2, true)
  }
  if (!serviceKey) {
    throw new UploadCliError(
      'Missing SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) server-only secret',
      2,
      true,
    )
  }
  if (serviceKey.toLowerCase().includes('sb_publishable_')) {
    throw new UploadCliError(
      'Server credential must be a server-only secret key, not a publishable key',
      2,
      true,
    )
  }
  try {
    const parts = serviceKey.split('.')
    if (parts.length === 3) {
      const claims = JSON.parse(
        Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
      )
      if (claims.role === 'anon' || claims.role === 'authenticated') {
        throw new UploadCliError(
          'Server credential must not be an anon/publishable/user JWT',
          2,
          true,
        )
      }
    }
  } catch (error) {
    if (error instanceof UploadCliError) throw error
    // Non-JWT secret keys are validated by the server on use.
  }
  return { supabaseUrl, serviceKey }
}

function redact(text, serviceKey) {
  let output = String(text ?? '')
  if (serviceKey) output = output.split(serviceKey).join('[redacted-key]')
  return output.slice(0, 300)
}

function objectUrl(supabaseUrl, objectPath, authenticated = false) {
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/')
  const prefix = authenticated ? 'object/authenticated' : 'object'
  return `${supabaseUrl}/storage/v1/${prefix}/${BUCKET_ID}/${encodedPath}`
}

async function safeError(response, action, serviceKey) {
  let detail = ''
  try {
    const text = await response.text()
    try {
      const parsed = JSON.parse(text)
      detail = parsed.message || parsed.error || ''
    } catch {
      detail = text
    }
  } catch {
    detail = ''
  }
  const safeDetail = redact(detail, serviceKey).replace(/\s+/g, ' ').trim()
  return `Storage ${action} failed with HTTP ${response.status}${safeDetail ? `: ${safeDetail}` : ''}`
}

async function uploadArtifacts({ uploads, supabaseUrl, serviceKey, fetchImpl }) {
  async function fetchExisting(artifact) {
    const response = await fetchImpl(objectUrl(supabaseUrl, artifact.storage_path, true), {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    })
    if (response.status === 404) return null
    if (!response.ok) {
      if (response.status === 400) {
        // Supabase Storage can report a missing object as HTTP 400 with a
        // JSON body whose statusCode is "404", error is "not_found" and code
        // is "NoSuchKey". Treat only that precise shape as absent.
        const text = await response.text()
        let isMissing = false
        try {
          const parsed = JSON.parse(text)
          isMissing =
            String(parsed?.statusCode) === '404' ||
            parsed?.error === 'not_found' ||
            parsed?.code === 'NoSuchKey'
        } catch {
          isMissing = false
        }
        if (isMissing) return null
        const detail = redact(text, serviceKey).replace(/\s+/g, ' ').trim()
        throw new Error(`Storage read failed with HTTP 400${detail ? `: ${detail}` : ''}`)
      }
      throw new Error(await safeError(response, 'read', serviceKey))
    }
    return new Uint8Array(await response.arrayBuffer())
  }

  const results = []
  for (const { artifact, bytes } of uploads) {
    let existing = await fetchExisting(artifact)
    let action = 'already-present'
    if (existing) {
      if (sha256Hex(Buffer.from(existing)) !== artifact.sha256) {
        throw new Error(
          `Existing object ${artifact.storage_path} has different content; refusing to overwrite`,
        )
      }
    } else {
      const response = await fetchImpl(objectUrl(supabaseUrl, artifact.storage_path), {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/pdf',
          'x-upsert': 'false',
        },
        body: bytes,
      })
      if (!response.ok) {
        const message = await safeError(response, 'upload', serviceKey)
        // A concurrent/retried upload may already have created the immutable
        // object; verify it matches instead of overwriting.
        const afterConflict = await fetchExisting(artifact)
        if (afterConflict && sha256Hex(Buffer.from(afterConflict)) === artifact.sha256) {
          action = 'already-present'
        } else {
          throw new Error(message)
        }
      } else {
        action = 'uploaded'
      }
      existing = await fetchExisting(artifact)
      if (!existing) {
        throw new Error(`Uploaded object ${artifact.storage_path} was not found on verification`)
      }
      if (existing.length !== bytes.length || sha256Hex(Buffer.from(existing)) !== artifact.sha256) {
        throw new Error(`Uploaded object ${artifact.storage_path} failed SHA-256/size verification`)
      }
    }
    results.push({
      invoiceId: Number(artifact.invoice_id),
      storagePath: artifact.storage_path,
      sha256: artifact.sha256,
      sizeBytes: bytes.length,
      action,
      verified: true,
    })
  }
  return results
}

export async function runUploadCli({
  argv = process.argv.slice(2),
  env = process.env,
  fetchImpl = fetch,
  stdout = (line) => console.log(line),
  stderr = (line) => console.error(line),
} = {}) {
  let serviceKey = ''
  try {
    const { dryRun, plan, uploads } = readUploadPlan({ argv })
    if (dryRun) {
      const result = { dryRun: true, uploadsPerformed: false, plan }
      stdout(JSON.stringify(result, null, 2))
      return { exitCode: 0, result }
    }
    const credentials = resolveServerCredentials(env)
    serviceKey = credentials.serviceKey
    const results = await uploadArtifacts({
      uploads,
      supabaseUrl: credentials.supabaseUrl,
      serviceKey,
      fetchImpl,
    })
    const result = {
      status: 'historical-pdf-uploaded-and-verified',
      uploadsPerformed: true,
      results,
    }
    stdout(JSON.stringify(result, null, 2))
    return { exitCode: 0, result }
  } catch (error) {
    if (error instanceof UploadCliError) {
      stderr(error.message)
      if (error.showUsage) stderr(USAGE)
      return { exitCode: error.exitCode }
    }
    stderr(`Upload failed: ${redact(error instanceof Error ? error.message : String(error), serviceKey)}`)
    return { exitCode: 1 }
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isMain) {
  const { exitCode } = await runUploadCli()
  process.exitCode = exitCode
}
