import type { Database } from 'sql.js'

export interface Migration {
  version: number
  name: string
  sql: string
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS advocates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        qualification TEXT NOT NULL,
        address TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        pan_number TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS companies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        contact_details TEXT NOT NULL DEFAULT '',
        gstin TEXT NOT NULL DEFAULT '',
        template_key TEXT NOT NULL DEFAULT 'standard',
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS advocate_companies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        advocate_id INTEGER NOT NULL REFERENCES advocates(id) ON DELETE CASCADE,
        company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        UNIQUE (advocate_id, company_id)
      );

      CREATE TABLE IF NOT EXISTS invoice_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        template_name TEXT NOT NULL,
        template_configuration TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_number TEXT NOT NULL UNIQUE COLLATE NOCASE,
        advocate_id INTEGER NOT NULL REFERENCES advocates(id) ON DELETE RESTRICT,
        company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
        template_id INTEGER NOT NULL REFERENCES invoice_templates(id) ON DELETE RESTRICT,
        invoice_date TEXT NOT NULL,
        billing_period TEXT NOT NULL DEFAULT '',
        reference_number TEXT NOT NULL DEFAULT '',
        subtotal REAL NOT NULL DEFAULT 0,
        tax_amount REAL NOT NULL DEFAULT 0,
        total_amount REAL NOT NULL DEFAULT 0,
        amount_received REAL NOT NULL DEFAULT 0,
        document_status TEXT NOT NULL DEFAULT 'draft' CHECK (document_status IN ('draft', 'finalized', 'cancelled')),
        payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partially_paid', 'paid')),
        notes TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '{}',
        snapshot_json TEXT NOT NULL DEFAULT '{}',
        is_sample INTEGER NOT NULL DEFAULT 0,
        last_pdf_path TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS invoice_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        position INTEGER NOT NULL DEFAULT 1,
        serial_number INTEGER NOT NULL DEFAULT 1,
        borrower_name TEXT NOT NULL DEFAULT '',
        loan_number TEXT NOT NULL DEFAULT '',
        case_number TEXT NOT NULL DEFAULT '',
        order_date TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        quantity REAL NOT NULL DEFAULT 1,
        rate REAL NOT NULL DEFAULT 0,
        amount REAL NOT NULL DEFAULT 0,
        extra_fields TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS invoice_sequences (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        advocate_id INTEGER NOT NULL REFERENCES advocates(id) ON DELETE CASCADE,
        company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
        year INTEGER NOT NULL,
        month TEXT NOT NULL,
        prefix TEXT NOT NULL,
        current_sequence INTEGER NOT NULL DEFAULT 0,
        UNIQUE (advocate_id, company_id, year, month, prefix)
      );

      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        expense_date TEXT NOT NULL,
        amount REAL NOT NULL,
        payment_method TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        advocate_id INTEGER REFERENCES advocates(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS invoice_audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        action TEXT NOT NULL,
        previous_value TEXT,
        new_value TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_invoices_advocate ON invoices(advocate_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_company ON invoices(company_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(invoice_date);
      CREATE INDEX IF NOT EXISTS idx_invoices_doc_status ON invoices(document_status);
      CREATE INDEX IF NOT EXISTS idx_invoices_payment_status ON invoices(payment_status);
      CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);
      CREATE INDEX IF NOT EXISTS idx_invoice_items_borrower ON invoice_items(borrower_name);
      CREATE INDEX IF NOT EXISTS idx_invoice_items_loan ON invoice_items(loan_number);
      CREATE INDEX IF NOT EXISTS idx_invoice_items_case ON invoice_items(case_number);
      CREATE INDEX IF NOT EXISTS idx_audit_invoice ON invoice_audit_logs(invoice_id);
      CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
      CREATE INDEX IF NOT EXISTS idx_expenses_advocate ON expenses(advocate_id);
      CREATE INDEX IF NOT EXISTS idx_templates_company ON invoice_templates(company_id);
      CREATE INDEX IF NOT EXISTS idx_advocate_companies_advocate ON advocate_companies(advocate_id);
      CREATE INDEX IF NOT EXISTS idx_advocate_companies_company ON advocate_companies(company_id);
    `,
  },
]

export function runMigrations(db: Database): number {
  db.run('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  const appliedRows = db.exec('SELECT version FROM schema_migrations')
  const applied = new Set<number>(
    appliedRows.length > 0 ? (appliedRows[0].values as unknown[][]).map((row) => Number(row[0])) : [],
  )

  for (const migration of migrations) {
    if (applied.has(migration.version)) continue
    db.run('BEGIN TRANSACTION')
    try {
      db.exec(migration.sql)
      db.run('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)', [
        migration.version,
        migration.name,
        new Date().toISOString(),
      ])
      db.run('COMMIT')
    } catch (error) {
      db.run('ROLLBACK')
      throw error
    }
  }
  return Math.max(...migrations.map((migration) => migration.version))
}
