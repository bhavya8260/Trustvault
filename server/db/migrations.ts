import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: '001_initial_vault_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
        storage_key TEXT NOT NULL UNIQUE,
        sha256_checksum TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_documents_owner_id ON documents(owner_id);

      CREATE TABLE IF NOT EXISTS document_shares (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        permission TEXT NOT NULL CHECK (permission IN ('view', 'download')),
        granted_by TEXT NOT NULL REFERENCES users(id),
        granted_at TEXT NOT NULL,
        revoked_at TEXT,
        revoked_by TEXT REFERENCES users(id),
        share_token_hash TEXT UNIQUE
      );

      CREATE INDEX IF NOT EXISTS idx_shares_doc_recipient ON document_shares(document_id, recipient_user_id);
      CREATE INDEX IF NOT EXISTS idx_shares_recipient_active ON document_shares(recipient_user_id, revoked_at);
      CREATE INDEX IF NOT EXISTS idx_shares_token_hash ON document_shares(share_token_hash);
    `,
  },
  {
    version: 2,
    name: '002_append_only_audit_trail',
    sql: `
      -- Intentionally NO ON DELETE CASCADE on document_id or actor_id so deleting a document
      -- never erases historical audit evidence (G5).
      CREATE TABLE IF NOT EXISTS audit_logs (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        actor_id TEXT,
        actor_email TEXT NOT NULL,
        action TEXT NOT NULL CHECK (action IN (
          'SIGNUP',
          'LOGIN',
          'LOGIN_FAILED',
          'LOGOUT',
          'UPLOAD',
          'SHARE',
          'REVOKE',
          'VIEW',
          'DOWNLOAD',
          'DELETE',
          'ACCESS_DENIED'
        )),
        document_id TEXT,
        document_title TEXT,
        target_user_id TEXT,
        target_user_email TEXT,
        permission_level TEXT,
        outcome TEXT NOT NULL CHECK (outcome IN ('ALLOW', 'DENY')),
        ip_address TEXT,
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        prev_hash TEXT NOT NULL,
        entry_hash TEXT NOT NULL UNIQUE
      );

      CREATE INDEX IF NOT EXISTS idx_audit_document_id ON audit_logs(document_id);
      CREATE INDEX IF NOT EXISTS idx_audit_actor_id ON audit_logs(actor_id);
      CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action);
      CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at);

      -- Database-enforced append-only immutability triggers (G5)
      CREATE TRIGGER IF NOT EXISTS prevent_audit_logs_update
      BEFORE UPDATE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Audit logs are append-only and cannot be modified');
      END;

      CREATE TRIGGER IF NOT EXISTS prevent_audit_logs_delete
      BEFORE DELETE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'Audit logs are append-only and cannot be deleted');
      END;
    `,
  },
  {
    version: 3,
    name: '003_document_ownership_audit_index',
    sql: `
      -- Track document ownership history even after deletion so owners can always review
      -- historical audit trails for documents they previously owned and deleted.
      CREATE TABLE IF NOT EXISTS document_ownership_registry (
        document_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_doc_registry_owner ON document_ownership_registry(owner_id);
    `,
  },
  {
    version: 4,
    name: '004_revoked_share_token_audit_refs',
    sql: `
      ALTER TABLE document_shares ADD COLUMN token_id TEXT;

      -- Audit-only association table for revoked/superseded share tokens.
      -- Stores only a non-secret token_id and a one-way domain-separated audit_fingerprint
      -- (never the plaintext token and never the usable share_token_hash).
      -- Intentionally NO ON DELETE CASCADE on document_id so historical audit attribution
      -- remains intact even after document deletion.
      CREATE TABLE IF NOT EXISTS revoked_share_token_audit_refs (
        id TEXT PRIMARY KEY,
        token_id TEXT NOT NULL UNIQUE,
        audit_fingerprint TEXT NOT NULL,
        share_id TEXT NOT NULL,
        document_id TEXT NOT NULL,
        document_title TEXT NOT NULL,
        recipient_user_id TEXT NOT NULL,
        revoked_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_revoked_token_audit_token_id
        ON revoked_share_token_audit_refs(token_id);
      CREATE INDEX IF NOT EXISTS idx_revoked_token_audit_document_id
        ON revoked_share_token_audit_refs(document_id);
    `,
  },
];

export function openDatabase(dbPath: string): Database.Database {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  runMigrations(db);
  return db;
}

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<number>(
    (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(
      (r) => r.version,
    ),
  );

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }
    const applyTx = db.transaction(() => {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      );
    });
    applyTx();
  }
}
