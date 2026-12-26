# AdvocateDesk Supabase migration tooling

Historical SQLite-to-Supabase migration tooling and rollout record for
AdvocateDesk. The migration is complete: both SQL migrations were applied to
the production Supabase project, the verified historical SQLite data was
imported, the historical invoice PDF was uploaded to private Storage, and
Firebase Third-Party Auth with the three-owner custom claims is operational.
The scripts remain in the repository for audit, verification and migration from
any other source computer.

## Current verified backups

Created before any migration work:

- Backup root: `C:\Users\Mazid\AppData\Local\Temp\opencode\advocatedesk-migration-backups\20261225T065639Z`
- `copy-a\advocatedesk.sqlite` (SHA-256 `56094fc888993a0f15750d142388507fb102993425c3a7a74fb15920f9c4c61b`)
- `copy-b\advocatedesk.sqlite` (same SHA-256)
- `copy-a\majid123.pdf` and `copy-b\majid123.pdf` (SHA-256 `099280361782e43691ac58a3dcf3b6ed98381f00df0fa1548d10933404ce4fb1`)
- `backup-manifest.json`

The original files were only read:

- `C:\Users\Mazid\AppData\Roaming\AdvocateDesk\data\advocatedesk.sqlite`
- `C:\Users\Mazid\Downloads\majid123.pdf`

`C:\DevronicProjects\advocate-invoice-system\Panels.pdf` is not an invoice and
is excluded from migration and `invoice-pdfs` Storage.

Retain these backups in durable encrypted storage. Never commit the SQLite
copies, PDFs, migration payloads or reconciliation manifests to Git.

Latest pre-import backup (2026-12-26, before the approved reconciliation/import):

- Backup root: `C:\Users\Mazid\AppData\Local\Temp\opencode\advocatedesk-migration-backups\20261226T072600Z`
- `advocatedesk.sqlite` (SHA-256 `56094fc888993a0f15750d142388507fb102993425c3a7a74fb15920f9c4c61b`)
- `import-payload.json` (SHA-256 `29cd94e10041055a9363c2ce44138e323a40c80b5aa09e253b0fcc6bdadbfc91`; sensitive, never commit/upload)
- `majid123.pdf` (SHA-256 `099280361782e43691ac58a3dcf3b6ed98381f00df0fa1548d10933404ce4fb1`)
- `advocate-reconciliation.json` (private preflight snapshot/mapping manifest; sensitive, never commit/upload)

## Known limitation

Only the AppData SQLite database on this computer is available. Other
computers' local AdvocateDesk databases/PDFs are unknown and were not
accessible; migration does not wait for them. The exporter takes `--db
<sqlite-file>`, so a later import from another machine can be prepared and
merged only after an explicit collision/ID reconciliation decision.

## Numbering proof (decision 4)

Actual SQLite algorithm (`backend/src/db/repositories/invoiceRepository.ts`
`findNextNumber`/`allocateNextNumber`, mirrored in Browser Demo):

1. Start from the matching per-advocate/company/year/month/prefix
   `invoice_sequences.current_sequence`, or `numbering.sequenceStart - 1`.
2. Increment sequence and build the number using the configured pattern.
3. Loop while the candidate equals any existing invoice number
   (case-insensitive, excluding the current invoice when editing).
4. Save the final sequence on that company's sequence row.

Run the read-only proof against a backup copy:

```bash
node scripts/supabase-migration/verify-numbering.mjs --db "<backup-copy>/advocatedesk.sqlite"
```

Result for the existing Dec-2026 `SS/DEC` prefix:
- Existing rows 1–5 stay unchanged. No synthetic sequence row is inserted.
- Sibling company (existing row `id=5`, `current_sequence=1`) skips
  `SS/DEC/02/2026` and previews `SS/DEC/03/2026`.
- Invoice 7's company (no sequence row) skips `SS/DEC/01/2026` and
  `SS/DEC/02/2026`, previewing `SS/DEC/03/2026`.
- If one company allocates `03`, the next preview resolves to
  `SS/DEC/04/2026`; the case-insensitive UNIQUE index is the final guard.
- The Supabase allocator will reproduce this exact loop plus row/advisory
  locking and a case-insensitive unique invoice-number index.

## Offline export / validation

```bash
# Summary only; no network, no writes
node scripts/supabase-migration/export-sqlite.mjs --db "<backup-copy>/advocatedesk.sqlite"

# Prepare private local payload for a later approved import (includes the
# historical invoice 7 PDF hash/size/export timestamp metadata)
node scripts/supabase-migration/export-sqlite.mjs \
  --db "<backup-copy>/advocatedesk.sqlite" \
  --historical-pdf "<backup-copy>/majid123.pdf" \
  --historical-invoice-id 7 \
  --out "<backup-dir>/import-payload.json"
```

`import-payload.json` contains sensitive business/bank data. Keep it in the
private backup directory; never commit or upload it. It intentionally excludes
`invoices.last_pdf_path` (stored only in migration manifest/artifact metadata)
and local-only settings `security`, `seed.initializedAt`, `seed.version`.
Empty item `order_date` strings become `NULL` for PostgreSQL `date`; the app
adapter maps `NULL` back to `''`. Legacy audit rows keep actor `NULL` and
`source: "legacy_sqlite"`. The payload also records `sqlite_sequence`
high-water marks (for example `invoice_items = 42` despite max item ID 42 with
preserved gaps 35–39) and the historical PDF artifact metadata:
`advocatedesk/invoices/7/historical/majid123.pdf`, SHA-256
`099280361782e43691ac58a3dcf3b6ed98381f00df0fa1548d10933404ce4fb1`, 60,683
bytes, `exported_at` `2026-12-22T11:42:15.265Z` from the legacy
`pdf_exported` audit row.

## Completed production rollout sequence (retained for audit)

The prepared SQL migrations live in `supabase/migrations/` and both were
applied to the production Supabase project. The historical invoice 7 PDF was
uploaded to private Storage and the verified historical SQLite data was
imported in reconciliation mode. The commands below record the completed
sequence and remain the reference for a future approved import from another
source machine:

1. Applied `supabase/migrations/20261225000001_initial_schema.sql` and
   `supabase/migrations/20261225000002_write_rpcs.sql` (Supabase SQL editor or
   migration tooling). `allocate_invoice_number` is internal-only; members can
   only preview numbers, and allocation happens inside the invoice-create RPC
   transaction.
2. Uploaded the historical invoice 7 PDF immutably (never current PDFs, never
   `Panels.pdf`):

```bash
# Validate hash/path against the private payload; no network
node scripts/supabase-migration/upload-historical-pdf.mjs \
  --payload "<backup-dir>/import-payload.json" \
  --file "<backup-copy>/majid123.pdf" \
  --dry-run

# Server-side upload with x-upsert:false, then read-back SHA-256 verification
# SUPABASE_SECRET_KEY is accepted as a server-only alias for SUPABASE_SERVICE_ROLE_KEY.
SUPABASE_URL="https://<project-ref>.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="<server-only secret>" \
node scripts/supabase-migration/upload-historical-pdf.mjs \
  --payload "<backup-dir>/import-payload.json" \
  --file "<backup-copy>/majid123.pdf" \
  --confirm-upload
```

The upload tool refuses to run without `--confirm-upload`, rejects publishable
keys, browser/JWT-shaped credentials and non-historical files, sends the
object immutably (`x-upsert: false`), refuses to overwrite different existing
content, verifies the read-back SHA-256 and byte size, and treats Supabase
Storage's HTTP 400 `not_found` / `NoSuchKey` response as an absent object while
keeping all other 400 responses fatal. Run its mocked-fetch and static
migration-security tests from the repository root with `npm run test:migration`
(20 tests: 15 upload tests + 5 static checks for three-owner parity, RLS/grants,
private Storage policies and non-destructive DDL).

3. Imported the private payload in one transaction. The original fresh-import
   mode refuses non-empty business tables; because the two standalone cloud
   advocate rows already existed, the completed production import used the
   explicit reconciliation mode instead. Both modes refuse a missing historical
   Storage object, restore identity sequence high-water marks, and verify
   imported rows field-by-field after commit. These commands are retained as the
   reference procedure for a future reconciliation or source machine:

```bash
# Local plan only; no connection (fresh empty target)
node scripts/supabase-migration/import-payload.mjs \
  --payload "<backup-dir>/import-payload.json" \
  --expected-source-sha256 56094fc888993a0f15750d142388507fb102993425c3a7a74fb15920f9c4c61b \
  --dry-run

# Read-only cloud preflight: writes a private local reconciliation manifest
# (exact-name local-ID -> cloud-ID mapping, identity-field comparison, cloud counts).
node scripts/supabase-migration/import-payload.mjs \
  --payload "<backup-dir>/import-payload.json" \
  --expected-source-sha256 56094fc888993a0f15750d142388507fb102993425c3a7a74fb15920f9c4c61b \
  --prepare-reconciliation "<backup-dir>/advocate-reconciliation.json"

# Dry-run every table's insert/match/skip/conflict/update counts (no connection)
node scripts/supabase-migration/import-payload.mjs \
  --payload "<backup-dir>/import-payload.json" \
  --expected-source-sha256 56094fc888993a0f15750d142388507fb102993425c3a7a74fb15920f9c4c61b \
  --reconcile-advocates "<backup-dir>/advocate-reconciliation.json" \
  --dry-run

# Approved import using the linked Supabase CLI transaction transport (no DB password)
node scripts/supabase-migration/import-payload.mjs \
  --payload "<backup-dir>/import-payload.json" \
  --expected-source-sha256 56094fc888993a0f15750d142388507fb102993425c3a7a74fb15920f9c4c61b \
  --reconcile-advocates "<backup-dir>/advocate-reconciliation.json" \
  --use-supabase-cli \
  --confirm-import

# Alternative direct Postgres transport (SUPABASE_DB_URL is a server-only direct Postgres URL)
SUPABASE_DB_URL="postgresql://..." \
PSQL_BIN="psql" \
node scripts/supabase-migration/import-payload.mjs \
  --payload "<backup-dir>/import-payload.json" \
  --expected-source-sha256 56094fc888993a0f15750d142388507fb102993425c3a7a74fb15920f9c4c61b \
  --reconcile-advocates "<backup-dir>/advocate-reconciliation.json" \
  --confirm-import
```

Reconciliation mode preserves the existing advocate IDs rather than deleting or
duplicating them. It requires an exact-name mapping with matching identity
fields (`name`, `address`, `email`, `pan_number`, `status`), allows only the
approved observed mismatches (`qualification`, `phone`, `created_at`,
`updated_at`) to be set to the exact SQLite values, refuses non-empty
non-advocate business tables, and locks plus re-checks the preflight snapshot
inside the transaction before updating. The import script never prints
`SUPABASE_DB_URL`, passwords, or business data. Do not commit or upload
`import-payload.json` or `advocate-reconciliation.json`.

## Local validation completed before the rollout

- Both prepared SQL migrations apply cleanly to a fresh ephemeral PostgreSQL 17
  database with Supabase stub roles/schemas (`auth.jwt()`, `storage.objects`).
- The synthetic-seed RLS/write-RPC suite passed (`ALL SQL TESTS PASSED`) for
  equal owners, anon/non-member denial, direct-write denial, numbering preview
  vs allocation, invoice lifecycle, settings restrictions,
  advocate/company/template/expense flows and immutable Storage/artifact rules.
- After hardening the import verification JSON parser (BOM/CRLF/backward-line
  fallback), a fresh migrated local database was rebuilt and validated again:
  - Import without the historical Storage object was refused (exit 1) with 0
    rows written.
  - With a simulated uploaded historical object row, the real private payload
    imported and verified field-by-field: `imported-and-verified`, exact counts
    advocates 2, companies 23, advocate_companies 25, invoice_templates 46,
    invoices 7, invoice_items 37, invoice_audit_logs 16, invoice_sequences 5,
    expenses 0, settings 4, plus 1 historical PDF artifact.
  - Post-import verification restored and confirmed identity sequence
    high-water marks (`invoice_items` 42 with item ID gaps 35–39,
    `invoice_audit_logs` 16, `invoices` 7, etc.; `expenses` empty at
    `is_called=false`), all 16 legacy audit rows kept `actor` NULL and
    `legacy_sqlite`, settings keys are `bank,general,invoice,numbering`, and
    artifact metadata is invoice 7 / `invoice-pdfs` /
    `advocatedesk/invoices/7/historical/majid123.pdf` / SHA-256
    `099280361782e43691ac58a3dcf3b6ed98381f00df0fa1548d10933404ce4fb1` /
    60,683 bytes / 1 page / `historical_export` /
    `2026-12-22T11:42:15.265Z` / legacy actor NULL / `legacy_migration`.
  - Post-import real-data SQL checks passed (`POST-IMPORT REAL-DATA CHECKS
    PASSED`): non-member and anon see 0 records and are denied; all three equal
    owners can read the exact records/artifact/object; direct writes, direct allocation and
    browser historical uploads are denied; RPC invoice creation uses ID 8 and
    item ID 43, allocates `SS/DEC/03/2026`, then the sibling company previews
    `SS/DEC/04/2026`; owner-attributed audit rows are written.
  - Re-running the import on the non-empty database was refused (exit 1);
    counts remained 7 invoices / 37 items / 1 artifact.
- Browser-side PDF generation was verified in real headless Chrome (temporary
  harness, removed afterward) across all six template renderers (`standard`,
  `acre`, `aditya-birla`, `au-bank`, `home-credit`, `indusind`) for normal and
  long multi-page invoices: 13/13 PDFs had a valid `%PDF-` header, `%%EOF`
  trailer and 64-hex SHA-256. Single-page cases produced 1 page (HomeCredit
  Annexure 2 pages); multi-page cases produced 3–5 pages (HomeCredit long
  annexure 3 pages). Earlier visual checks covered the 7 real invoices;
  generated current PDFs are local validation artifacts only and were **not**
  uploaded.
- Frontend cloud adapter tests (`npm run test:cloud`, mocked fetch, 23 tests)
  cover the official `@supabase/supabase-js` wire behavior (Headers,
  range-paginated reads, Uint8Array upload, authenticated GET download),
  native fetch receiver binding, config rejection/no-secret-echo, the
  `VITE_SUPABASE_ANON_KEY` compatibility alias for the publishable key,
  pagination/auth headers, RPC/Storage/error mapping (including 404
  PGRST202/PGRST205 schema and RPC mapping), PDF artifact metadata mapping, row
  mapping, RPC-backed writes, private artifact download, offline-cache marker
  safety and offline/auth-required fail-closed behavior, all with no
  localStorage access.
- Historical PDF upload script tests (`npm run test:migration`, mocked fetch,
  15 tests) cover dry-run validation, credential/URL/path gates,
  non-historical/tampered inputs, `SUPABASE_SECRET_KEY` alias, immutable
  POST/`x-upsert:false`/SHA read-back, idempotent and concurrent 409 behavior,
  overwrite refusal and error key redaction. Five additional static migration
  checks verify the three-owner seed, RLS/sequence protections, private bucket
  policies, explicit function revokes/grants and absence of destructive DDL
  (20 tests total).
- Firebase custom-claim tooling tests (`npm run test:claims`, 11 tests) cover
  the exact three-owner allowlist, Supabase publishable/anon key env alias
  resolution, claim merge preserving unrelated claims, exact project-ID guard,
  dry-run default/argument rejection, Supabase URL and non-member UID
  validation, and redaction of tokens/keys/secrets in errors.
- Frontend typecheck/lint pass and the browser-only production web build passes
  using `frontend/vite.config.web.ts` (only Vite's large-chunk warning; no
  Electron main/preload compilation). The current local `frontend/.env` (gitignored)
  holds valid browser configuration — cloud mode `true`, a reachable HTTPS
  `*.supabase.co` project URL and an `sb_publishable_*` publishable key stored
  under `VITE_SUPABASE_ANON_KEY` (supported as a compatibility alias for
  `VITE_SUPABASE_PUBLISHABLE_KEY`) — and contains no server secret. The build
  embeds only those public values.

## Live configuration state (migration completed)

`frontend/.env` resolves through the publishable/anon alias path to
`evaluateCloudInputs` (`requested: true`, `ready: true`) and contains no server
secret. The production Supabase project `jajgehymlnkoucpaysil`
(`advocate-invoice-managemet`, `ap-south-1`, active) is migrated and
operational:

- Both prepared SQL migrations (`20261225000001_initial_schema.sql` and
  `20261225000002_write_rpcs.sql`) are applied and recorded in
  `supabase_migrations.schema_migrations`.
- The workspace tables, RLS policies, write RPCs, case-insensitive
  invoice-number allocator, three equal owner `workspace_members` rows and
  private `invoice-pdfs` Storage bucket/policies are live.
- The historical SQLite data migration is complete and was verified
  field-by-field after import. The historical invoice 7 PDF (`majid123.pdf`) was
  uploaded immutably and linked as a `historical_export` artifact.
- Firebase Third-Party Auth is configured for Firebase project
  `advocate-invoice-system-42628`. The `role: "authenticated"` custom claim has
  been assigned to the three approved owners (Mazid, Noor Mohammad and Samrin
  Saniyal) and verified with real Firebase ID tokens. Anonymous and non-member
  access remains denied by RLS.
- Firebase Authentication and the browser Shared Cloud workspace are
  operational. The local SQLite backup copies and historical PDF backup remain
  verified.

Security and operational requirements:

- Never place `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`,
  `SUPABASE_DB_URL`, `SUPABASE_ACCESS_TOKEN`, Firebase Admin credentials or
  private keys, or migration payloads/manifests in repository files,
  `frontend/.env`, `VITE_*` variables or Vercel frontend environment variables.
- Rotate in Supabase any server secret that was ever exposed outside a secure
  secret store or pasted into a `VITE_*` value.
- Server-only migration and Firebase claim tooling receives credentials only at
  execution time from environment variables or ADC outside the repository; the
  scripts never log secrets, tokens or business rows.
- If cloud mode is requested but its configuration or schema is unavailable,
  the app fails closed with a clear error and never falls back to Browser Demo
  localStorage. Set `VITE_ADVOCATEDESK_CLOUD_MODE=false` only for an intentional
  local Browser Demo build.

### Firebase Third-Party Auth configuration (completed)

The production prerequisites below are configured; the steps remain as
reference for rebuilding or extending the environment:

1. The Firebase project **`advocate-invoice-system-42628`** is registered under
   Supabase Dashboard → Authentication → Sign In / Providers → Third-Party Auth
   → Add provider → Firebase Auth (provider ID: Firebase project ID
   `advocate-invoice-system-42628`). The provider points at the active Firebase
   project, not the deleted legacy project. If using Supabase CLI configuration,
   mirror it in `supabase/config.toml` (not needed for the hosted Dashboard
   setting):

   ```toml
   [auth.third_party.firebase]
   enabled = true
   project_id = "advocate-invoice-system-42628"
   ```
2. The initial schema migration seeds exactly these three Firebase UIDs as equal
   active `owner` rows in `public.workspace_members`; they are verified live:
   - Mazid — `gptNCK1qxdV9JipddeZZJJvcdig2`
   - Noor Mohammad — `xUW7KqTF0BTTs0PgNqyN2kyRASK2`
   - Samrin Saniyal — `Tw9AouwntYdHqzwe2Ds0zDf9dO92`

   All three have identical RLS/RPC access; there are no separate admin or
   advocate roles, and clients have no write access to `workspace_members`.
3. The Firebase custom claim `role: 'authenticated'` is assigned to all three
   owner accounts using the isolated server-side Admin SDK tooling in
   `scripts/firebase-claims/` (see its README and the root README):
   `npm run firebase:claims -- --project advocate-invoice-system-42628 [--apply]`.
   Default Firebase ID tokens omit this claim; Supabase would then assign the
   `anon` Postgres role, and the authenticated-only RLS/grants deny access. The
   frontend rejects such tokens with an explicit message instead of making
   futile cloud requests. Verify claims and live PostgREST/Storage separately
   with `firebase:verify-token` and `firebase:verify-supabase` using
   `--project advocate-invoice-system-42628`.
4. Existing signed-in owners only need to sign out/in (or force-refresh the ID
   token) if a cached token lacks `role: 'authenticated'`; the frontend also
   force-refreshes one token when needed.
5. Keep `auth.jwt()->>'sub'` (not `auth.uid()`) for Firebase UIDs in
   policies/RPCs, as already implemented.

Only invoice 7's verified historical PDF (`majid123.pdf`) exists; the six other
historical PDFs are missing and must not be fabricated. In the cloud web app, an
owner can trigger **Export PDF** for each invoice 1–7 in the UI: the app
generates the current PDF from the invoice data/template, uploads it immutably
to `advocatedesk/invoices/<id>/current/...` in private Storage, registers the
artifact (`current_generated`) with a `pdf_exported` audit row, and makes it
downloadable from the invoice preview's PDF Exports list. Historical and current
artifacts are shown separately.
