# AdvocateDesk

AdvocateDesk is an offline-first desktop application for managing advocate panels and legal billing. It replaces manually prepared invoices and scattered records with one local workspace for advocate and company profiles, company-specific invoice templates, payments, expenses, reports and backups.

The application is designed for legal professionals who bill multiple banks, non-banking financial companies (NBFCs), housing-finance companies and asset reconstruction companies (ARCs). Each company can have its own invoice format and case details. The desktop app stores business data locally in SQLite, while the browser-based Shared Cloud workspace uses Supabase PostgreSQL and private Storage with Firebase Authentication so the workspace can be shared across users and devices.

## Product Idea and Workflow

The goal is to support the billing process from panel setup through payment tracking:

1. Add advocate profiles and client companies, then associate advocates with their panels.
2. Select or configure the appropriate invoice template for each company.
3. Create an invoice by selecting an advocate and company, entering invoice details, and adding one or more service or case entries.
4. Review the calculated totals and formatted document in the invoice preview.
5. Save as a draft for later editing, or finalize the invoice when it is ready to issue.
6. Export to PDF or print the invoice, then record full or partial payments.
7. Record expenses, review reports, and make regular database backups.

Invoice document status and payment status are tracked separately. Drafts and finalized invoices can be edited; finalized revisions recalculate totals and are recorded in the audit history. Cancelled invoices are locked.

## Features

- **Dashboard:** Billing and payment summaries, monthly activity, company summaries and recent invoices.
- **Advocate management:** Create and manage advocate profiles, panel relationships, activity status and invoice history.
- **Banks and companies:** Maintain client details, advocate associations and company-specific template settings.
- **Invoice management:** Search and filter invoices; manage drafts, finalization, cancellation, duplication and payment recording.
- **Invoice generator:** Create invoices with multiple service/case entries, dynamic template-specific fields, live totals and configurable numbering.
- **Invoice documents:** Preview, print and export formatted invoices to PDF.
- **Expenses:** Record, cancel and restore expenses, and review monthly and category summaries.
- **Reports:** View advocate, company, monthly, yearly, paid, pending, expense and revenue reports; export or print results.
- **Accounts and offline access:** Sign in with Firebase Email/Password. The browser Shared Cloud workspace uses Supabase Third-Party Auth; previously signed-in desktop users can reopen the desktop app offline.
- **Settings:** Configure invoice defaults, numbering, bank details, backups and the optional local administrator PIN lock.
- **Local data tools:** Back up and restore the database, export tables to JSON, and open the application data folder.

## Technology Stack

| Layer | Technology |
|---|---|
| Desktop runtime | Electron 30 |
| User interface | React 18, functional components and hooks |
| Language | TypeScript 5 with strict compiler checks |
| Development/build | Vite 5, `vite-plugin-electron`, `vite-plugin-electron-renderer` |
| Styling | Tailwind CSS 3, PostCSS, Autoprefixer and print stylesheets |
| Icons | Lucide React |
| Database (desktop) | SQLite through `sql.js` (WebAssembly) |
| Database and Storage (web) | Supabase PostgreSQL with RLS/write RPCs and private Supabase Storage through `@supabase/supabase-js` |
| Backend workspace | Express 4 with TypeScript, SQL.js database modules and domain services (`backend/` workspace) |
| Authentication | Firebase Authentication (Email/Password) in the renderer, with Supabase Third-Party Auth for cloud mode and local session cache for desktop |
| Renderer-to-main API | Typed Electron preload API using `contextBridge` and IPC |
| Validation | Main-process IPC and repository input validation |
| Packaging | `electron-builder`; Windows NSIS x64 installer |
| Code quality | ESLint 8, TypeScript ESLint, React Hooks and React Refresh rules |

Shared Cloud mode also uses `html2canvas` + `jsPDF` for browser-side invoice PDF generation and SHA-256 via Web Crypto for artifact integrity.

`sql.js` runs SQLite through WebAssembly, so the application does not need a separately installed database server or native SQLite build tools.

## Architecture

```text
React renderer (frontend/src/)
        |
        +-- Firebase Authentication (email/password + offline session cache)
        |
        | typed window.advocateDesk API
        v
Electron preload (frontend/electron/preload.ts)
        |
        | validated IPC
        v
Electron main process (frontend/electron/main.ts)
        |
        +-- IPC handlers (frontend/electron/ipc/) -> backend services (backend/src/services/)
        +-- Electron-owned database lifecycle: initDatabase/closeDatabase
        +-- SQL.js connection, migrations, seed and repositories (backend/src/db/)
        +-- Local SQLite database (sql.js)
```

- The Electron main process remains the sole runtime owner and initializer of the SQL.js database. It calls the backend `initDatabase(dataDirectory)` once at startup and `closeDatabase()` before quitting.
- Firebase Authentication runs in the renderer and gates access to the workspace and print routes. It is separate from the existing local PIN lock, which remains an Electron main-process feature backed by the local database.
- Electron (`window.advocateDesk`) always uses SQLite through IPC. In a browser, `frontend/src/services/api.ts` selects the direct Supabase **Shared Cloud** adapter when `VITE_ADVOCATEDESK_CLOUD_MODE=true`; if cloud mode is explicitly requested but misconfigured it shows a blocked error screen and never falls back to Browser Demo localStorage. The Express backend is not called by the browser cloud app.
- The renderer uses typed service wrappers and does not access the database directly.
- The `backend/src/db/` and `backend/src/services/` modules are reusable workspace modules consumed by the desktop IPC handlers (bundled into the Electron main process). The Express backend server in `backend/src/index.ts` is still a minimal health-check API and does not open or initialize SQLite.
- Shared domain types, invoice template configuration, calculations and snapshots are in the `shared/` workspace (`@advocatedesk/shared`), used by the frontend and backend.
- IPC channel names, preload method signatures and Electron-specific file dialog, shell, print/PDF and lifecycle handling remain in the Electron layer.
- The preload exposes a limited API; Electron context isolation is enabled and renderer Node integration is disabled.
- Invoice snapshots preserve the details used to issue an invoice if advocate, company or settings data changes later.

## Project Structure

```text
.
├── package.json                      # npm workspaces root and orchestration scripts
├── package-lock.json
├── README.md
│
├── frontend/                         # Desktop/web workspace: React + Vite (+ Electron for desktop)
│   ├── electron/
│   │   ├── ipc/                      # Thin IPC adapters plus Electron dialog, print and PDF helpers
│   │   ├── main.ts                   # Electron lifecycle, window setup and database initialization
│   │   └── preload.ts                # Typed renderer API
│   ├── src/
│   │   ├── auth/                     # Firebase Auth provider, session restoration and offline fallback
│   │   ├── components/               # Shared layout, auth screens and UI components
│   │   ├── features/                 # Dashboard, advocates, companies, invoices, reports, etc.
│   │   ├── services/                 # IPC wrappers, Firebase client, Supabase cloud adapter, session cache and Browser Demo adapter
│   │   └── utils/                    # Formatting and other utilities
│   ├── .env.example                  # Firebase Web App and Supabase client configuration placeholders
│   ├── public/                       # Static assets
│   ├── build/                        # Application packaging assets
│   ├── package.json
│   ├── vite.config.ts                # Desktop dev/build config (renderer + Electron main/preload)
│   ├── vite.config.web.ts            # Browser-only production build config used by build:web/Vercel
│   ├── tsconfig.json / tsconfig.node.json
│   ├── tailwind.config.js / postcss.config.js
│   ├── vercel.json                   # Vercel build configuration for the static Shared Cloud web app
│   └── electron-builder.json5
│
├── backend/                          # Express + TypeScript workspace
│   ├── src/
│   │   ├── index.ts                  # Express server entry point (does not initialize SQLite)
│   │   ├── app.ts                    # Express app wiring
│   │   ├── config/                   # Environment configuration
│   │   ├── middleware/               # 404 and centralized error handling
│   │   ├── routes/                   # Route organization
│   │   ├── controllers/              # Request handlers
│   │   ├── services/                 # Advocate, company, invoice, expense, dashboard, report, settings and auth domain services
│   │   ├── db/
│   │   │   ├── connection.ts         # SQL.js connection, persistence, backup/restore and lifecycle
│   │   │   ├── migrations/           # Schema migrations
│   │   │   ├── repositories/         # Advocate, company, invoice, expense, dashboard, report, settings and auth queries
│   │   │   ├── seed.ts               # Initial demonstration data
│   │   │   └── backfill.ts           # Companion template backfill
│   │   ├── validation/               # Shared input validators
│   │   ├── types/                    # sql.js inline WASM type declaration
│   │   └── utils/                    # HTTP helpers
│   ├── package.json
│   ├── tsconfig.json
│   └── .env.example
│
├── shared/                           # @advocatedesk/shared domain package
│   ├── package.json
│   ├── tsconfig.json
│   ├── tsconfig.build.json
│   └── src/
│       ├── index.ts                  # Barrel export
│       ├── firestore.ts              # Legacy Phase 5A read-only Firestore contracts
│       ├── types/                    # Domain and API/IPC types
│       ├── invoiceTemplates.ts       # Templates, calculations and numbering helpers
│       └── invoiceSnapshot.ts        # Invoice snapshot builder
│
├── supabase/
│   ├── migrations/                   # Applied SQL migrations (schema, RLS, write RPCs, private Storage)
│   └── .temp/                        # Local CLI metadata (gitignored; never commit)
│
└── scripts/
    ├── supabase-migration/           # Audit/replay tooling for the completed SQLite-to-Supabase migration
    ├── firebase-claims/              # Isolated server-side owner custom-claim tooling
    └── firestore-bootstrap/          # Legacy Phase 5A Firestore workspace bootstrap tooling
```

## Requirements

- Node.js 20 or later (Node.js 22 LTS recommended) and npm.
- Windows 10/11 x64 for the primary packaged installer.
- Electron development mode can also run on macOS and Linux, but Windows is the primary target.

## Local Setup

Clone or download the repository, open a terminal in the repository root (the directory containing the workspace `package.json`), then run:

```bash
npm install
npm run dev
```

`npm run dev` runs the frontend Vite dev server with the Electron desktop window and the backend API dev server together. To run only the desktop app, use `npm run dev:frontend` (or `npm run dev:desktop`); to run only the backend, use `npm run dev:backend`. The desktop app's first launch initializes the local data directory, runs database migrations and seeds demonstration records.

The backend reads optional environment variables from `backend/.env` (see `backend/.env.example`). Copy the example file before starting if you want to override defaults:

```bash
cp backend/.env.example backend/.env
```

Once running, the backend health check is available at `http://127.0.0.1:4000/api/health` using the default configuration. Installing development dependencies requires access to the npm registry; using the desktop application does not require an internet connection.

### Firebase Authentication Setup

1. In the Firebase Console, create or select a project and add a **Web app**.
2. Enable **Authentication → Sign-in method → Email/Password**.
3. Create at least one user under **Authentication → Users**.
4. Copy `frontend/.env.example` to `frontend/.env` and fill in the Web App configuration values (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`; `VITE_FIREBASE_MEASUREMENT_ID` is optional and not required for Authentication).
5. Restart the dev server, or rebuild the desktop app so the values are included in the bundle.

Only client-side Firebase Web App configuration belongs in `frontend/.env`. Never place Firebase Admin credentials or service account private keys in any `VITE_*` variable, because those values are bundled into the application.

The first sign-in requires internet access. After a successful sign-in, AdvocateDesk saves a persistent Firebase session plus a small local session marker (UID, email, project ID and timestamps — no tokens) so the same computer can reopen offline. Signing out clears both. A first-time user, or a user who has signed out, cannot sign in without internet access.

`frontend/.env` is ignored by Git. The file is read at build/dev time by Vite, so Firebase values are baked into the renderer bundle; configure them before `npm run build` / packaging. The same `VITE_FIREBASE_*` values must be configured in the Vercel project together with the Supabase client variables and `VITE_ADVOCATEDESK_CLOUD_MODE=true` for the Shared Cloud deployment (see **Vercel Deployment** below).

### Firestore Workspace Foundation (Phase 5A - legacy read-only)

> **Current production cloud backend:** the operational shared workspace uses **Supabase PostgreSQL + private Storage** with Firebase Third-Party Auth. The Phase 5A Firestore foundation described in this section remains a read-only/status prototype and is not used for cloud data. See **Shared Supabase Cloud Workspace** below.

Phase 5A adds a read-only Firestore foundation, workspace/membership structure, security rules, and a Settings cloud status check. **SQLite remains the primary operational database for the desktop app.** Phase 5A does not synchronize data, create an outbox, resolve conflicts, or upload any existing records, bank settings, or sample/demo data.

**Delivery priority:** the React + Vite web application is the primary target for Firebase Authentication, the Firestore client foundation and browser-based cloud connectivity. The existing Electron desktop application remains functional and compatible, but Phase 5A does not add desktop-specific features or change its SQLite behavior. When Firebase is unconfigured in a browser build, the existing Firebase setup screen remains unchanged and no Firestore client is initialized.

#### Firebase and Firestore configuration

- Firebase project: **`advocate-invoice-system-42628`** (project number `755618599229`), with Email/Password Authentication enabled.
- Firestore uses the same Firebase Web App configuration already supplied through `frontend/.env` (`VITE_FIREBASE_*`). No additional environment variable is required for the workspace ID.
- Firestore database: already created in **production mode** in region **`asia-south1`**.
- Shared workspace ID: **`advocatedesk`**.
- Workspace document path: `/workspaces/advocatedesk`.
- Firebase Authentication Email/Password sign-in remains unchanged. Firestore runs only in the renderer using the existing Firebase SDK and app instance, with memory-only caching (persistent Firestore cache is not enabled).
- Firestore access is only attempted when Firebase is configured, the renderer has a genuinely authenticated Firebase session (`status: authenticated`, `mode: firebase`), and the browser reports online. Offline-cache sessions (`mode: offline-cache`) never touch Firestore.
- Never place Firebase Admin SDK credentials, service-account keys, passwords, or private keys in `frontend/.env`, `VITE_*` variables, or this repository.

#### Workspace and membership bootstrap (manual Firebase Console steps)

The renderer does **not** create workspace or membership documents, and Firestore rules deny all client writes. Bootstrap these documents manually in Firebase Console → Firestore Database → Data:

1. Confirm the Firestore database exists in production mode in `asia-south1`. Do not use test mode.
2. Create the workspace document `/workspaces/advocatedesk` with these fields:

   | Field | Type | Value |
   |---|---|---|
   | `schemaVersion` | number | `1` |
   | `name` | string | `AdvocateDesk` |
   | `createdAt` | timestamp | current timestamp |
   | `updatedAt` | timestamp | current timestamp |

3. Under `/workspaces/advocatedesk`, create the `members` subcollection and the following three documents using the exact UID as the document ID and the exact field values below.

   **Mazid — owner**

   - Document path: `/workspaces/advocatedesk/members/gptNCK1qxdV9JipddeZZJJvcdig2`
   - Fields:
     - `uid`: string — `gptNCK1qxdV9JipddeZZJJvcdig2`
     - `role`: string — `owner`
     - `active`: boolean — `true`
     - `addedAt`: timestamp — current timestamp

   **Noor Mohammad — owner**

   - Document path: `/workspaces/advocatedesk/members/xUW7KqTF0BTTs0PgNqyN2kyRASK2`
   - Fields:
     - `uid`: string — `xUW7KqTF0BTTs0PgNqyN2kyRASK2`
     - `role`: string — `owner`
     - `active`: boolean — `true`
     - `addedAt`: timestamp — current timestamp

   **Samrin Saniyal — owner**

   - Document path: `/workspaces/advocatedesk/members/Tw9AouwntYdHqzwe2Ds0zDf9dO92`
   - Fields:
     - `uid`: string — `Tw9AouwntYdHqzwe2Ds0zDf9dO92`
     - `role`: string — `owner`
     - `active`: boolean — `true`
     - `addedAt`: timestamp — current timestamp

All three users are equal `owner` members of the same workspace and can read the same shared workspace records. Role does not bypass the initial read-only security policy, and no separate admin/advocate permissions are assigned. To add or remove a workspace member later, an authorized administrator must edit the membership documents manually in Firebase Console; clients cannot change roles or membership status.

#### Automated workspace bootstrap (isolated Node.js tooling)

As an alternative to the manual Console steps, a one-time Node.js tool can create the same workspace and three owner membership documents using the Firebase Admin SDK. It lives in the isolated tooling folder `scripts/firestore-bootstrap/`, which is not an application npm workspace. `firebase-admin` is installed and pinned only there and is never a frontend, backend, shared, or root dependency.

Authentication uses Google Application Default Credentials (ADC); the script does not read or store service-account JSON keys. Never commit credentials, tokens, or key files to this repository.

```bash
# One-time: authenticate locally with ADC, for example:
#   gcloud auth application-default login
# Ensure the ADC principal has Firebase Authentication Viewer
# (firebaseauth.users.get) and Cloud Datastore User (datastore.entities.get
# and datastore.entities.create) on project advocate-invoice-system-42628.

# Install isolated tooling dependencies (once)
npm --prefix scripts/firestore-bootstrap install

# Read-only dry-run (default): verifies all three Auth UIDs then inspects only the
# four target documents. Performs no Firestore writes.
npm run bootstrap:firestore -- --project advocate-invoice-system-42628

# Create missing documents only after reviewing dry-run output
npm run bootstrap:firestore -- --project advocate-invoice-system-42628 --apply
```

Bootstrap behavior and safeguards:

- Project ID must exactly match `advocate-invoice-system-42628`. The script refuses other projects before initializing the Admin SDK.
- All three owner UIDs are verified with Firebase Auth before any Firestore access. Missing, mismatched, or disabled Auth users abort the run.
- Only `/workspaces/advocatedesk`, `/workspaces/advocatedesk/members/gptNCK1qxdV9JipddeZZJJvcdig2`, `/workspaces/advocatedesk/members/xUW7KqTF0BTTs0PgNqyN2kyRASK2`, and `/workspaces/advocatedesk/members/Tw9AouwntYdHqzwe2Ds0zDf9dO92` are read or created.
- Dry-run is the default. Writes require `--apply`.
- `--apply` runs one Firestore transaction that reads all four documents before creating anything, validates existing documents, and uses create-only semantics for missing documents.
- Existing documents are never updated, overwritten, merged, or deleted. Existing matching documents are left unchanged; mismatched fields cause the script to abort and report the conflict with no partial writes. If all four documents already exist and are valid, it reports that no writes are needed.
- Created documents use `schemaVersion: 1`, `name: "AdvocateDesk"`, `createdAt`, and `updatedAt` for the workspace, and `uid`, `role: "owner"`, `active: true`, and `addedAt` for each owner membership. Timestamps are Firestore server timestamps.
- The script does not upload SQLite data, advocates, companies, invoices, bank settings, expenses, or sample records, does not deploy `firestore.rules` or `firestore.indexes.json`, and does not implement Phase 5B sync, listeners, outbox, or conflict resolution.
- Output is limited to safe metadata and sanitized errors; credentials, tokens, and private keys are never printed.

#### Proposed Firestore collections

The shared document contracts are defined in `shared/src/firestore.ts`; no cloud records are written in Phase 5A.

- `/workspaces/advocatedesk/members/{uid}`
- `/workspaces/advocatedesk/settings/{section}` — approved shared sections: `general`, `numbering`, `invoice`, `bank`. The `bank` section structure is prepared for future sharing but existing bank settings are not uploaded in Phase 5A. The `security` section is excluded completely.
- `/workspaces/advocatedesk/advocates/{cloudId}`
- `/workspaces/advocatedesk/companies/{cloudId}`
- `/workspaces/advocatedesk/advocateCompanies/{cloudId}`
- `/workspaces/advocatedesk/invoiceTemplates/{cloudId}`
- `/workspaces/advocatedesk/invoices/{cloudId}`
  - `/workspaces/advocatedesk/invoices/{cloudId}/items/{cloudItemId}`
  - `/workspaces/advocatedesk/invoices/{cloudId}/auditLogs/{cloudAuditLogId}`
- `/workspaces/advocatedesk/expenses/{cloudId}`
- `/workspaces/advocatedesk/invoiceSequences/{cloudSequenceId}`

Cloud document IDs must be stable cloud IDs; SQLite integer IDs are local and not assumed to be globally unique. Invoice numbers are case-insensitively unique locally, and the cloud invoice contract keeps a normalized invoice number for future uniqueness checks. An invoice sequence's raw `prefix` may contain `/`, so its document ID must be a separate safe derived cloud ID with `prefix` preserved only as a field. Date-only values such as invoice dates, expense dates and order dates remain `YYYY-MM-DD` strings. Local-only data is never part of the Firestore schema: PIN hashes/salts, local lock state, local backup paths, local PDF paths, PDF binaries, local filesystem paths, and `settings/security`.

#### Security rules: review, manual deploy, and verification

Firestore configuration files are at the repository root:

- `firebase.json` — points Firebase CLI at the rules and indexes files.
- `firestore.rules` — deny-by-default security rules.
- `firestore.indexes.json` — empty Phase 5A index configuration; composite indexes will be designed when synchronization queries exist.

Rules behavior in Phase 5A:

- Unauthenticated users and non-members are denied all access.
- Reads require an immutable Firebase UID with an existing active membership document at `/workspaces/advocatedesk/members/{uid}`.
- Active members can read shared workspace data, allowed settings sections (`general`, `numbering`, `invoice`, `bank`), invoices and their `items`/`auditLogs` subcollections, and other workspace collections.
- **All client writes are denied, including writes by all three `owner` users.** Membership and workspace metadata are read-only to clients. No client can change its own role or active status. `settings/security` is never readable or writable in Firestore.
- Rules do not grant blanket access to every authenticated user.
- There are no automatic rules deployments from the application.

Review the rules before deployment. Deploy manually using one of these methods after configuring the intended project:

- **Firebase Console:** open Firestore Database → Rules, paste the contents of `firestore.rules`, review, and click **Publish**.
- **Firebase CLI:** after `firebase login` and selecting the intended project, run:

  ```bash
  firebase deploy --only firestore:rules,firestore:indexes --project <your-firebase-project-id>
  ```

  Replace `<your-firebase-project-id>` with the project ID from your local Firebase configuration. Do not commit credentials or service-account files.

Verify rules manually in the Firebase Console Rules Playground or Firebase Emulator Suite:

1. **Unauthenticated read** of `/workspaces/advocatedesk` — denied.
2. **Authenticated non-member read** — denied.
3. **Active member read** (Mazid, Noor Mohammad or Samrin Saniyal) of `/workspaces/advocatedesk`, their own member document, and allowed workspace records — allowed.
4. **Client write as either member/owner** to workspace data or settings — denied.
5. **Client write to membership documents** (including changing own role or `active`) — denied.
6. **Read/write of `settings/security`** — denied.
7. **Read of the other member's membership document** — denied by the current self-membership read rule; shared business records remain readable.

The Settings cloud indicator only shows **Connected** after a real authenticated Firestore read succeeds. In **Settings → Data & Backup → Cloud workspace**, use **Check Again** to rerun the read-only probe. Possible states are: Not configured, Checking connection, Connected, Offline, Authentication required, Access denied, and Error. The indicator is informational only and never blocks local SQLite features, authentication screens, or offline use.

## Development Workflow

For code changes, run the relevant checks from the repository root:

```bash
npm run typecheck
npm run lint
npm run test:cloud
npm run test:migration
npm run test:claims
npm run build:web
npm run build:backend
```

`npm run test:cloud` runs 23 mocked-fetch cloud adapter tests, `npm run test:migration` runs 20 mocked-fetch/static migration-security tests, and `npm run test:claims` runs 11 custom-claim tooling tests. The production Supabase migrations, historical SQLite data import and historical invoice PDF upload are complete; the migration scripts remain available for audit, verification and future imports from other computers. `npm run build:web` type-checks the app and builds only the browser renderer using `frontend/vite.config.web.ts` (React + shared workspace aliases, without the Electron plugin), so it does not compile or emit Electron main/preload bundles. Electron development and desktop packaging continue to use `frontend/vite.config.ts`. `npm run build:backend` builds the shared package and compiles the Express backend (including the reusable database and service modules) to `backend/dist/`. The Electron main bundle includes the backend database/service modules, so no separate backend process is required for desktop use.

## Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Run frontend (Vite + Electron) and backend development processes together. |
| `npm run dev:frontend` / `npm run dev:desktop` | Start Vite and the Electron desktop application for development. |
| `npm run dev:backend` | Start the backend in watch mode with `tsx`. |
| `npm run typecheck` | Type-check frontend and backend (`typecheck:frontend`, `typecheck:backend`, `typecheck:shared` are also available). |
| `npm run lint` | Lint frontend TypeScript and TSX files; any warning fails the command. |
| `npm run build:web` | Type-check and build the browser-only renderer to `frontend/dist/` without Electron compilation or an installer. |
| `npm run build` / `npm run build:frontend` | Build the desktop renderer plus Electron main/preload and package the desktop application. |
| `npm run build:backend` | Build the shared package and compile the backend. |
| `npm run build:shared` | Compile `shared/` to `shared/dist/`. |
| `npm run preview` | Preview the built renderer in a browser; with `VITE_ADVOCATEDESK_CLOUD_MODE=true` it uses Shared Cloud, otherwise Browser Demo. |
| `npm run test:cloud` | Run mocked-fetch cloud adapter tests (config gating, Firebase token role preflight, RLS/RPC calls, PDF upload/register, no localStorage fallback). |
| `npm run test:migration` | Run mocked-fetch and migration-security tests for the historical-PDF upload and import tooling. |
| `npm run test:claims` | Run offline tests for the server-side Firebase custom-claim tooling. |

## Building and Packaging

Build the production desktop application and installer with:

```bash
npm run build
```

For the static browser application (including the Vercel deployment), use `npm run build:web`; output is written to `frontend/dist/` and no Electron bundles are emitted.

### Browser Demo

Browser Demo is the local fallback for browser builds where `window.advocateDesk` (the Electron preload bridge) is absent and `VITE_ADVOCATEDESK_CLOUD_MODE` is not enabled. The Vercel production deployment does **not** use Browser Demo; it sets `VITE_ADVOCATEDESK_CLOUD_MODE=true` and runs Shared Cloud. No Node.js, Electron or SQLite APIs are used in either browser mode.

In Browser Demo mode:

- Firebase Authentication is still required to sign in (same Firebase project and authorized domains as the cloud web app).
- Advocates, companies, invoices, invoice items/audit history, expenses, settings and invoice-number sequences are stored only in **this browser's `localStorage`** (`advocatedesk.browserDemo.v1`) on this device. They survive a page refresh but are **not shared with other users, other browsers or other devices, and are not synchronized to the cloud**. The UI labels this clearly as local browser demo data.
- Full CRUD works in the browser: advocates, banks/companies and templates, invoice generation with unique numbering (per advocate + company + month), invoice items and totals/tax, finalize/revise/payment status, duplicate/cancel, expenses, reports and settings.
- Invoice/report **Print** and **Export PDF** open the print-ready document route in a new tab and call the browser's print dialog — choose **Save as PDF** there. Allow pop-ups for the site. Report CSV, JSON backups, JSON exports and restored backups are downloaded/picked as regular files.
- Restore from backup keeps a safety copy of the previous browser data in `localStorage` (`advocatedesk.browserDemo.safety.v1`). Open Data Folder and PIN lock are desktop-only; unsupported actions show a clear message.

### Vercel Deployment (Shared Cloud)

The Vercel deployment serves the static Vite web app in **Shared Cloud** mode: the browser authenticates with Firebase and talks directly to Supabase PostgREST/RPC and private Storage. No Express backend, serverless function, Electron binary or SQLite runtime is needed on Vercel.

Required Vercel project settings:

| Setting | Value |
|---|---|
| Root Directory | `frontend` |
| Framework Preset | `Vite` |
| Include source files outside of the Root Directory in the Build Step | **Enabled** (Project Settings → Build & Development Settings) |
| Install Command | `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci` |
| Build Command | `npm run build:web` |
| Output Directory | `dist` (resolves to `frontend/dist`) |

`frontend/vercel.json` sets the framework, build command, output directory and Electron-binary-skipping install command. The root npm workspace lockfile (`package-lock.json`) is used for installs. The browser build uses `frontend/vite.config.web.ts`, which keeps the `@advocatedesk/shared` and `@advocatedesk/backend` workspace aliases required by the frontend/TypeScript build but skips `vite-plugin-electron`; installing with `ELECTRON_SKIP_BINARY_DOWNLOAD=1` still avoids downloading the Electron binary for the desktop-only dev dependency.

Configure these environment variable **names** in the Vercel project for Production and any Preview environments (never commit their values):

Required for Shared Cloud and Firebase Authentication:

- `VITE_ADVOCATEDESK_CLOUD_MODE` (must be `true` for the Vercel deployment)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY` (compatibility alias accepted: `VITE_SUPABASE_ANON_KEY`)
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`

Optional Firebase client values:

- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_MEASUREMENT_ID`

If `VITE_ADVOCATEDESK_CLOUD_MODE` is missing, the browser build falls back to Browser Demo. If cloud mode is requested but the Supabase URL/key is invalid, the app shows a blocked configuration screen and never falls back to localStorage. Never place server-only secrets in Vercel frontend variables, including `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_URL`, `SUPABASE_ACCESS_TOKEN`, Firebase Admin service-account credentials or `GOOGLE_APPLICATION_CREDENTIALS`.

1. In Firebase Console → Authentication → Settings → Authorized domains, add the Vercel production domain and any preview domains used for sign-in.
2. Confirm the migrated production Supabase project URL and publishable key are configured, and that Firebase Third-Party Auth and the three owner custom claims are active.
3. Routing note: the app uses in-memory navigation plus query-param print routes on `/` (`?printInvoice=<id>`, `?printReport=1&type=<type>&filters=<json>`), so direct refresh on `/` and print routes works without a catch-all rewrite.

Locally, `npm run build:web && npm run preview` verifies the same static build (set `VITE_ADVOCATEDESK_CLOUD_MODE=true` for cloud mode).

### Shared Supabase Cloud Workspace

The production web workspace is **Shared Cloud**: set `VITE_ADVOCATEDESK_CLOUD_MODE=true` plus a valid `VITE_SUPABASE_URL` project URL and `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`). When cloud mode is enabled but misconfigured, the app shows a blocked screen and never silently falls back to Browser Demo localStorage. Electron (`window.advocateDesk`) always remains on local SQLite.

Current operational state: both Supabase migrations are applied, the historical SQLite data migration is complete, invoice 7's historical PDF is uploaded to private Storage, and Firebase Authentication with Supabase Third-Party Auth and the three owner custom claims is operational. The shared workspace is available to the three equal owner members across devices.

Cloud mode uses:

- Firebase Authentication + Supabase Third-Party Auth (Firebase ID tokens sent as the Supabase bearer token; every Firebase workspace member must have the custom claim `role: "authenticated"`). All three owners (Mazid, Noor Mohammad and Samrin Saniyal) are equal `owner` members in `workspace_members`, with no separate admin/advocate permissions.
- The official `@supabase/supabase-js` client for PostgREST reads/RPCs and private Storage uploads/downloads. Session persistence and automatic token refresh are disabled so the SDK never reads or writes `localStorage`; a live Firebase ID token is supplied per request (`forceRefresh` for writes and uploads), and network failures map to typed cloud errors without falling back to Browser Demo data.
- PostgreSQL tables/RLS/write RPCs in `supabase/migrations/` and the private `invoice-pdfs` Storage bucket (browser uploads are limited to immutable current-PDF paths; historical PDFs are server-side uploads only).
- Browser-side PDF generation from every existing template (`html2canvas` + `jsPDF`, including multi-page slicing), upload to private Storage and artifact registration by RPC. The invoice preview lists PDF export artifact metadata (kind, storage path, SHA-256, size, pages, source) and downloads private artifacts through RLS-gated authenticated Storage access — never public URLs. Invoice 7's historical PDF stays linked as `historical_export`.

Migration tooling, validation results, backup references and the completed rollout record are documented in [`scripts/supabase-migration/README.md`](scripts/supabase-migration/README.md). Never place `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, database URLs or other server secrets in `frontend/.env` or any `VITE_*` variable. Rotate any Supabase server secret that has been shared outside a secure secret store, and never copy it into repository files.

#### Missing current PDFs for invoices 1–7 (owner-triggered)

Only invoice 7 has a verified historical PDF (`majid123.pdf`, migrated as an immutable `historical_export`). The other six historical PDF files are missing, and no PDFs are fabricated. In the cloud web app, a signed-in owner opens each invoice 1–7 and clicks **Export PDF**: the browser renders the PDF from the current invoice template/data, uploads it once to `advocatedesk/invoices/<id>/current/<timestamp>-<sha256>.pdf` in private Storage (`x-upsert: false`), registers it through `cloud_register_pdf_artifact` (which appends a `pdf_exported` audit row), downloads a copy, and the artifact appears in the invoice preview's PDF Exports list. Historical and current artifacts are shown separately.

#### Firebase custom claim provisioning (`role: "authenticated"`)

Supabase Third-Party Auth reads the Firebase ID token custom claim `role` to choose the Postgres role. The applied RLS grants access only to `authenticated`; Firebase ID tokens omit `role` by default, so only the three approved workspace owners may receive `role: "authenticated"`. The renderer already checks this claim before making cloud requests and force-refreshes one token if a cached token lacks it.

Server-side tooling lives in the isolated folder `scripts/firebase-claims/` (not an application workspace). `firebase-admin` is installed only there and is never imported by the frontend, backend, shared package, or root app. It uses Google Application Default Credentials (ADC) or a temporary server-side service-account credential; never place Admin SDK keys or credentials in `frontend/.env`, `VITE_*` variables, or repository files.

```bash
# Install isolated Admin SDK tooling once
npm --prefix scripts/firebase-claims install

# Read-only dry-run: verifies all three owner UIDs and shows planned changes
npm run firebase:claims -- --project advocate-invoice-system-42628

# Assign/merge role="authenticated" on the three approved owners only
npm run firebase:claims -- --project advocate-invoice-system-42628 --apply
```

Claim assignment requirements and behavior:

- The ADC principal or temporary service-account credential needs Firebase Auth admin permissions on project `advocate-invoice-system-42628` (`firebaseauth.users.get`, `firebaseauth.users.list`, `firebaseauth.users.update`, for example `roles/firebaseauth.admin`).
- The project ID must exactly match `advocate-invoice-system-42628`.
- Only the three hard-coded approved owner UIDs in `scripts/firebase-claims/lib/firebase-admin.mjs` are ever modified. All three must exist and be enabled.
- The script merges `role: "authenticated"` into existing custom claims, preserving unrelated claims. It never changes UIDs, passwords, email, disabled state, or sign-in providers.
- The script refuses to run if any non-approved Firebase user already has a `role` custom claim, and verifies after `--apply` that only the three approved owners have it.
- If Firebase Auth returns `USER_PROJECT_DENIED` even though those IAM permissions are present, ADC's quota project still points at a deleted legacy project. Run `gcloud auth application-default set-quota-project advocate-invoice-system-42628`, or prefix the command with `GOOGLE_CLOUD_QUOTA_PROJECT=advocate-invoice-system-42628`.
- Existing signed-in users do not need to be recreated. The frontend forces a token refresh when a cached ID token lacks the claim; signing out and back in also picks it up.

Verification:

```bash
# Verify real Firebase ID token claims safely (prints only claim metadata, never tokens)
npm run firebase:verify-token -- --project advocate-invoice-system-42628

# Read-only live check of PostgREST and Storage separately with Firebase ID tokens
# (uses SUPABASE_PUBLISHABLE_KEY or frontend/.env publishable key; never a secret key)
npm run firebase:verify-supabase -- --project advocate-invoice-system-42628 \
  --supabase-url https://<project-ref>.supabase.co \
  --non-member-uid <existing non-owner Firebase UID>
```

The Supabase verification script performs only read-only PostgREST `GET`/`cloud_check_access` RPC calls and Storage list requests; it never changes schema, data, objects, or policies. It reports HTTP statuses/counts/booleans only and never logs tokens, keys, emails, object paths, or business rows. `firebase:verify-token` and custom-token minting require a service-account credential with private key (via `GOOGLE_APPLICATION_CREDENTIALS` outside the repository) or equivalent signing capability; an ADC authorized-user account with only `roles/firebaseauth.admin` can update claims but may not be able to mint verification custom tokens.

Future users:

- Never assign claims from the browser or automatically to open sign-ups.
- Keep the approved owner/member UIDs synchronized across `scripts/firebase-claims/lib/firebase-admin.mjs`, the Supabase `workspace_members` rows, and the owner allowlists in the Supabase migrations.
- When a future member is explicitly approved, add that UID to the server-side allowlist; run the dry-run, then `--apply` to merge the claim, verify the token, and add/verify their active `workspace_members` row.
- For automated provisioning at scale, use a trusted server-side Firebase Admin SDK Cloud Function or blocking auth function that checks an authoritative server-side allowlist/workspace membership before setting `role: "authenticated"`. Do not use an unauthenticated client-callable endpoint.
- When access is removed, deactivate/remove the workspace membership and remove the `role` custom claim server-side so a disabled or removed user cannot obtain an authenticated Supabase session.

Generated files are written to:

- `frontend/dist/` - browser renderer assets produced by `npm run build:web` (and by the desktop build's renderer step).
- `frontend/dist-electron/` - Electron main and preload bundles produced only by desktop dev/build (`npm run build` / `vite`); not emitted by `npm run build:web`.
- `frontend/release/<version>/` - packaged application artifacts.
- `backend/dist/` - compiled backend JavaScript.
- `shared/dist/` - compiled shared package consumed by the backend.

The primary Windows target is an x64 NSIS installer. DMG and AppImage targets are also configured, but are not the primary distribution targets. Packaging settings are in `frontend/electron-builder.json5`.

## Environment Variables

| Variable | Purpose |
|---|---|
| `ADVOCATEDESK_DATA_DIR` | Override the desktop application data directory. |
| `ADVOCATEDESK_DOCUMENTS_DIR` | Override the default documents directory used for exports. |
| `ADVOCATEDESK_DEBUG_PRINT` | Enable verbose logging for print windows and PDF generation. |
| `VITE_DEV_SERVER_URL` | Set by the development tooling so Electron can load the Vite app. |
| `VITE_FIREBASE_API_KEY` | Firebase Web App API key (client-side configuration; see `frontend/.env.example`). |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Authentication domain (client-side configuration). |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID (client-side configuration). |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase Storage bucket name (client-side configuration; not used by Shared Cloud, which uses private Supabase Storage). |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase messaging sender ID (client-side configuration). |
| `VITE_FIREBASE_APP_ID` | Firebase Web App ID (client-side configuration). |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional Firebase Analytics measurement ID (not required for Authentication). |
| `VITE_ADVOCATEDESK_CLOUD_MODE` | Shared Cloud toggle (`true` enables Supabase cloud mode; required in Vercel; unset/`false` uses Browser Demo in a browser). |
| `VITE_SUPABASE_URL` | Supabase project URL (client-side; must be `https://<project-ref>.supabase.co`, never a secret key). |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable client key (never a service-role/secret key). |
| `VITE_SUPABASE_ANON_KEY` | Compatibility alias for `VITE_SUPABASE_PUBLISHABLE_KEY`; only publishable/anon client keys are accepted. |
| `NODE_ENV` | Backend runtime environment (`development` by default). |
| `HOST` | Backend listen host (`127.0.0.1` by default). |
| `PORT` | Backend listen port (`4000` by default). |

Backend environment files live under `backend/` and are not exposed to the frontend or Vercel build. Frontend Firebase/Supabase client configuration lives in `frontend/.env` locally (gitignored; see `frontend/.env.example`) and is supplied as environment variables in Vercel for the static web deployment. Firebase Admin credentials, Supabase service-role/secret keys and service account keys must never be added to the frontend or any `VITE_*` variable.

## Database and Data Storage

- SQLite is run in-process with `sql.js` and persisted to a local database file.
- The default data directory is `%APPDATA%/AdvocateDesk/data`; the database file is `advocatedesk.sqlite`.
- Versioned migrations run automatically on application startup.
- A new database is seeded with demonstration data.
- Database operations use transactions where needed; invoice totals are recalculated in the main process from validated inputs.
- Invoice lifecycle and payment actions are recorded in an audit log.

The database contains records for advocates, companies, their associations, invoice templates, invoices and invoice items, invoice-number sequences, expenses, settings and invoice audit history.

Use **Settings → Data & Backup** to create or restore a database backup, export data to JSON, or open the data directory. Restoring a backup replaces the current data after creating a safety backup. Back up the database before moving the application to another computer.

In opt-in **Shared Cloud** mode the web app uses Supabase PostgreSQL tables with row-level security for the same business records (excluding local-only PIN/security and seed metadata) and a private `invoice-pdfs` Storage bucket for PDFs. Cloud restore is disabled in this release; use Supabase backups and Export JSON.

## Invoice Templates, Numbering and PDF

- Templates are configured per company and support different layouts and fields. Available formats include classic tax invoices, Home Credit legal bills and IndusInd vendor invoices, along with company-specific variants.
- Every company automatically gets a primary Tax Invoice template and a companion Reimbursement Invoice template (Vastu uses its dedicated reimbursement variant). Existing companies are backfilled at startup.
- Tax invoice templates include Article 14 Order, Possession, Seizure and Property quick-add presets; Reimbursement Invoice templates include court commissioner, police, bailiff, vehicle and miscellaneous expense presets.
- Template configuration controls line-item fields, descriptions, service presets and any special validation or billing-period requirements.
- Invoice numbers use a configurable pattern with advocate/company, month, year and sequence tokens. Automatic sequence allocation is performed when saving; manual numbers are validated for duplicates when manual entry is enabled.
- Invoice and report PDFs are rendered by hidden Electron windows using dedicated print routes. Direct printing uses the system print dialog.
- In browser modes (Browser Demo and Shared Cloud), **Export PDF** renders the same React invoice templates in the browser with `html2canvas` + `jsPDF`, including multi-page splitting. In cloud mode the generated PDF is uploaded once to private Supabase Storage with a SHA-256 digest, registered as an immutable artifact and listed/downloadable from the invoice preview; Electron's SQLite PDF path is unchanged.
- Default PDF locations are under `Documents/AdvocateDesk/Invoices` and `Documents/AdvocateDesk/Reports`; users can choose another location when exporting.

## Security and Privacy

- Electron context isolation is enabled and Node.js integration is disabled in the renderer.
- The renderer can access application functions only through a typed preload API; IPC inputs are validated in the main process.
- Firebase Authentication uses Email/Password sign-in and persistent browser-local storage. After one successful sign-in on a computer, the saved session allows offline access; sign-out clears it.
- The optional 4-8 digit administrator PIN is a separate local lock stored as a salted `scrypt` hash in the local settings, not as plain text and not in Firebase.
- Firebase client configuration is not a secret, but Firebase Admin credentials and service account keys must never be placed in frontend files or `VITE_*` variables.
- Cloud mode keeps the Supabase service-role/secret key and database URL strictly server-side; only the project URL and publishable/anon key reach the browser. PDF Storage is private (no public URLs) and accessed through short-lived authenticated SDK requests, and the browser never logs credentials, tokens or PDF contents.
- The database and generated documents may contain private business and client information. Store backups securely and review files before sharing or publishing the repository.

## Demonstration Data

A new database includes demonstration advocates, companies and invoices so the application can be explored before entering records. Sample invoices are labelled in the application and on printouts. Default bank details are placeholders; configure them in **Settings → Bank Details** before issuing real invoices.

Before publishing this repository publicly, confirm that seed data, screenshots and example documents contain only fictional or appropriately anonymized information.

## Troubleshooting

| Issue | What to check |
|---|---|
| Desktop bridge is unavailable | Launch with `npm run dev` or the packaged application for full SQLite desktop behavior. In a browser, Shared Cloud runs when `VITE_ADVOCATEDESK_CLOUD_MODE=true` is validly configured; otherwise the app uses **Browser Demo** backed by this browser's `localStorage`. |
| Firebase setup screen appears | Add the required `VITE_FIREBASE_*` Web App values to `frontend/.env`, then restart dev or rebuild the app. For Vercel, set them in Project Settings → Environment Variables. |
| Sign-in fails offline | The first sign-in requires internet access. Previously signed-in users can reopen offline with their saved session. |
| Sign-in shows `auth/invalid-credential` | Firebase returns this generic code for a wrong password or for an email that has no user in the configured Firebase project (account enumeration protection). Confirm the exact email/password and create the user under Firebase Console → Authentication → Users if needed. |
| PDF export does not complete | Set `ADVOCATEDESK_DEBUG_PRINT=1`, check application logs, and confirm the renderer build exists in production. In cloud mode, check the Firebase session, membership and Storage policies; failed uploads never fall back to localStorage and never register/download an artifact. |
| Cloud mode shows a blocked configuration screen | Fix the listed `VITE_SUPABASE_URL` (HTTPS project URL, never a secret key) and `VITE_SUPABASE_PUBLISHABLE_KEY`, then rebuild. Remove and rotate any secret-shaped value placed in `frontend/.env`. |
| Cloud mode loads but actions fail with `PGRST205` / table not found in schema cache | Confirm the deployed app uses the migrated production Supabase URL/key (and is not pointed at an old or empty project). The production schema is applied; verify the Supabase schema cache/project settings and read-only access with `npm run firebase:verify-supabase`. Cloud mode fails closed and does not fall back to Browser Demo; set `VITE_ADVOCATEDESK_CLOUD_MODE=false` locally only if you intentionally need Browser Demo. |
| Cloud mode says authentication/access is required | Sign in with Firebase while online. The account must be an active member of `workspace_members` and its Firebase ID token must carry the custom claim `role: "authenticated"`; sign out/in after assigning the claim. Cloud mode never falls back to Browser Demo data while offline. |
| `sql.js` fails in a packaged app | Confirm packaging includes the `sql.js` runtime files as configured in `frontend/electron-builder.json5`. |
| Restore is rejected | Select a valid SQLite backup created by the application. |
| Lint fails on warnings | Resolve the warnings; the lint command uses a zero-warning limit. |

## Limitations

- Desktop (Electron) data stays local to one computer in SQLite; there is no automatic sync between local SQLite and the cloud. Shared multi-user collaboration is available in the web **Shared Cloud** mode (Supabase PostgreSQL + private Storage) used by the Vercel deployment, with live Firebase Authentication and Supabase Third-Party Auth already configured and operational. The legacy Firestore foundation (Phase 5A) remains read-only and is not used for cloud sync.
- A new Firebase sign-in requires internet access. Offline access is available only on a computer where the user has successfully signed in before and has not signed out.
- Browser Demo running in a browser stores its data only in that browser's `localStorage` on that device. It does not connect to the local SQLite database and is not shared or synchronized between users/browsers (not even between the three workspace owners), to Supabase or to Firestore. Download a backup from Settings → Data & Backup to move or preserve data.
- Windows is the primary target platform.
- Finalized invoices cannot be edited directly; duplicate one to create a draft or cancel it and issue a replacement.
- The application uses INR and Indian number/date conventions.
