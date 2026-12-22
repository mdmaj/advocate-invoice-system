# AdvocateDesk

AdvocateDesk is an offline-first desktop application for managing advocate panels and legal billing. It replaces manually prepared invoices and scattered records with one local workspace for advocate and company profiles, company-specific invoice templates, payments, expenses, reports and backups.

The application is designed for legal professionals who bill multiple banks, non-banking financial companies (NBFCs), housing-finance companies and asset reconstruction companies (ARCs). Each company can have its own invoice format and case details. Business data is stored locally in SQLite; no cloud account or database server is required to use the application.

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
- **Settings:** Configure invoice defaults, numbering, bank details, backups and the optional administrator PIN lock.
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
| Database | SQLite through `sql.js` (WebAssembly) |
| Renderer-to-main API | Typed Electron preload API using `contextBridge` and IPC |
| Validation | Main-process IPC and repository input validation |
| Packaging | `electron-builder`; Windows NSIS x64 installer |
| Code quality | ESLint 8, TypeScript ESLint, React Hooks and React Refresh rules |

`sql.js` runs SQLite through WebAssembly, so the application does not need a separately installed database server or native SQLite build tools.

## Architecture

```text
React renderer (src/)
        |
        | typed window.advocateDesk API
        v
Electron preload (electron/preload.ts)
        |
        | validated IPC
        v
Electron main process (electron/main.ts)
        |
        +-- IPC handlers (electron/ipc/)
        +-- Repositories and migrations (electron/database/)
        +-- Local SQLite database (sql.js)
```

- The Electron main process owns database access and business operations.
- The renderer uses typed service wrappers and does not access the database directly.
- Shared invoice template configuration, calculations and snapshots are in `src/shared/`.
- The preload exposes a limited API; Electron context isolation is enabled and renderer Node integration is disabled.
- Invoice snapshots preserve the details used to issue an invoice if advocate, company or settings data changes later.

## Project Structure

```text
.
├── electron/
│   ├── database/          # sql.js connection, seed data, migrations and repositories
│   ├── ipc/               # Main-process IPC handlers, validation and print helpers
│   ├── main.ts            # Electron lifecycle and window setup
│   └── preload.ts         # Typed renderer API
├── src/
│   ├── components/        # Shared layout and UI components
│   ├── features/          # Dashboard, advocates, companies, invoices, reports, etc.
│   ├── services/          # Typed renderer-to-IPC wrappers + Web Preview adapter
│   ├── shared/            # Invoice templates, calculations and snapshots
│   ├── types/             # Domain and API types
│   └── utils/             # Formatting and other shared utilities
├── public/                # Static assets
├── build/                 # Application packaging assets
├── package.json
├── vite.config.ts
├── vercel.json            # Vercel build configuration for Web Preview
└── electron-builder.json5
```

## Requirements

- Node.js 18 or later (Node.js 20 LTS recommended) and npm.
- Windows 10/11 x64 for the primary packaged installer.
- Electron development mode can also run on macOS and Linux, but Windows is the primary target.

## Local Setup

Clone or download the repository, open a terminal in the project directory (the directory containing `package.json`), then run:

```bash
npm install
npm run dev
```

`npm run dev` starts the Vite development server and launches the Electron desktop window. The first launch initializes the local data directory, runs database migrations and seeds demonstration records. Installing development dependencies requires access to the npm registry; using the application does not require an internet connection.

## Development Workflow

For code changes, run the relevant checks from the project directory:

```bash
npm run typecheck
npm run lint
npm run build:web
```

The project does not currently include an automated test suite. `npm run build:web` performs a TypeScript build and builds the renderer, Electron main process and preload without packaging an installer.

## Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Start Vite and the Electron application for development. |
| `npm run typecheck` | Run `tsc --noEmit`. |
| `npm run lint` | Lint TypeScript and TSX files; any warning fails the command. |
| `npm run build:web` | Type-check and build without creating an installer. |
| `npm run build` | Build and package the desktop application. |
| `npm run preview` | Preview the built renderer in a browser; browser mode runs the read-only **Web Preview**. |

## Building and Packaging

Build the production application and installer with:

```bash
npm run build
```

### Web Preview / Browser Deployment (Vercel)

When `window.advocateDesk` (the Electron preload bridge) is not present, AdvocateDesk automatically starts in **Web Preview** mode instead of showing an error screen. Web Preview is labelled in the header and displays read-only demonstration data generated in the browser; no Node.js, Electron or database APIs are used. Creating/editing records, invoice actions, PDF export, printing, backups and PIN lock show a friendly message directing users to the desktop application.

To deploy the browser preview to Vercel, import the repository and use the included `vercel.json` (it runs `npm run build:web` and publishes `dist/`, skipping the Electron binary download). Locally, `npm run build:web && npm run preview` is enough to verify the same mode.

Generated files are written to:

- `dist/` - renderer assets.
- `dist-electron/` - Electron main and preload bundles.
- `release/<version>/` - packaged application artifacts.

The primary Windows target is an x64 NSIS installer. DMG and AppImage targets are also configured, but are not the primary distribution targets. Packaging settings are in `electron-builder.json5`.

## Environment Variables

| Variable | Purpose |
|---|---|
| `ADVOCATEDESK_DATA_DIR` | Override the application data directory. |
| `ADVOCATEDESK_DOCUMENTS_DIR` | Override the default documents directory used for exports. |
| `ADVOCATEDESK_DEBUG_PRINT` | Enable verbose logging for print windows and PDF generation. |
| `VITE_DEV_SERVER_URL` | Set by the development tooling so Electron can load the Vite app. |

## Database and Data Storage

- SQLite is run in-process with `sql.js` and persisted to a local database file.
- The default data directory is `%APPDATA%/AdvocateDesk/data`; the database file is `advocatedesk.sqlite`.
- Versioned migrations run automatically on application startup.
- A new database is seeded with demonstration data.
- Database operations use transactions where needed; invoice totals are recalculated in the main process from validated inputs.
- Invoice lifecycle and payment actions are recorded in an audit log.

The database contains records for advocates, companies, their associations, invoice templates, invoices and invoice items, invoice-number sequences, expenses, settings and invoice audit history.

Use **Settings → Data & Backup** to create or restore a database backup, export data to JSON, or open the data directory. Restoring a backup replaces the current data after creating a safety backup. Back up the database before moving the application to another computer.

## Invoice Templates, Numbering and PDF

- Templates are configured per company and support different layouts and fields. Available formats include classic tax invoices, Home Credit legal bills and IndusInd vendor invoices, along with company-specific variants.
- Every company automatically gets a primary Tax Invoice template and a companion Reimbursement Invoice template (Vastu uses its dedicated reimbursement variant). Existing companies are backfilled at startup.
- Tax invoice templates include Article 14 Order, Possession, Seizure and Property quick-add presets; Reimbursement Invoice templates include court commissioner, police, bailiff, vehicle and miscellaneous expense presets.
- Template configuration controls line-item fields, descriptions, service presets and any special validation or billing-period requirements.
- Invoice numbers use a configurable pattern with advocate/company, month, year and sequence tokens. Automatic sequence allocation is performed when saving; manual numbers are validated for duplicates when manual entry is enabled.
- Invoice and report PDFs are rendered by hidden Electron windows using dedicated print routes. Direct printing uses the system print dialog.
- Default PDF locations are under `Documents/AdvocateDesk/Invoices` and `Documents/AdvocateDesk/Reports`; users can choose another location when exporting.

## Security and Privacy

- Electron context isolation is enabled and Node.js integration is disabled in the renderer.
- The renderer can access application functions only through a typed preload API; IPC inputs are validated in the main process.
- The optional 4-8 digit administrator PIN is stored as a salted `scrypt` hash, not as plain text.
- The database and generated documents may contain private business and client information. Store backups securely and review files before sharing or publishing the repository.

## Demonstration Data

A new database includes demonstration advocates, companies and invoices so the application can be explored before entering records. Sample invoices are labelled in the application and on printouts. Default bank details are placeholders; configure them in **Settings → Bank Details** before issuing real invoices.

Before publishing this repository publicly, confirm that seed data, screenshots and example documents contain only fictional or appropriately anonymized information.

## Troubleshooting

| Issue | What to check |
|---|---|
| Desktop bridge is unavailable | Launch with `npm run dev` or the packaged application for full functionality. Without Electron (for example `npm run preview` or Vercel), the app automatically runs in read-only **Web Preview** mode. |
| PDF export does not complete | Set `ADVOCATEDESK_DEBUG_PRINT=1`, check application logs, and confirm the renderer build exists in production. |
| `sql.js` fails in a packaged app | Confirm packaging includes the `sql.js` runtime files as configured in `electron-builder.json5`. |
| Restore is rejected | Select a valid SQLite backup created by the application. |
| Lint fails on warnings | Resolve the warnings; the lint command uses a zero-warning limit. |

## Limitations

- Data is local to one computer; there is no cloud synchronization or multi-user collaboration.
- Web Preview running in a browser is a read-only demonstration with sample data and does not connect to the local SQLite database.
- Windows is the primary target platform.
- Finalized invoices cannot be edited directly; duplicate one to create a draft or cancel it and issue a replacement.
- The application uses INR and Indian number/date conventions.
