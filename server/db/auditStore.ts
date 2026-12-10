import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import {
  GENESIS_HASH,
  computeAuditEntryHash,
  verifyAuditChain,
  type AuditAction,
  type AuditOutcome,
  type ChainVerificationResult,
  type StoredAuditRow,
} from '../security/auditHash.ts';

export interface AppendAuditInput {
  actorId: string | null;
  actorEmail: string;
  action: AuditAction;
  documentId?: string | null;
  documentTitle?: string | null;
  targetUserId?: string | null;
  targetUserEmail?: string | null;
  permissionLevel?: string | null;
  outcome: AuditOutcome;
  ipAddress?: string | null;
  details?: Record<string, unknown>;
}

/**
 * Appends a single tamper-evident, hash-chained audit record inside an immediate SQLite transaction.
 * Because better-sqlite3 executes synchronously in a single transaction lock, seq numbers are
 * strictly contiguous with zero gaps and each row cryptographically commits to the entire prior history.
 */
export function appendAuditLog(db: Database.Database, input: AppendAuditInput): StoredAuditRow {
  const tx = db.transaction((): StoredAuditRow => {
    const last = db
      .prepare('SELECT seq, entry_hash FROM audit_logs ORDER BY seq DESC LIMIT 1')
      .get() as { seq: number; entry_hash: string } | undefined;

    const seq = last ? last.seq + 1 : 1;
    const prevHash = last ? last.entry_hash : GENESIS_HASH;
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const detailsJson = JSON.stringify(input.details ?? {});

    const entryHash = computeAuditEntryHash({
      seq,
      id,
      actor_id: input.actorId,
      actor_email: input.actorEmail,
      action: input.action,
      document_id: input.documentId ?? null,
      document_title: input.documentTitle ?? null,
      target_user_id: input.targetUserId ?? null,
      target_user_email: input.targetUserEmail ?? null,
      permission_level: input.permissionLevel ?? null,
      outcome: input.outcome,
      details_json: detailsJson,
      created_at: createdAt,
      prev_hash: prevHash,
    });

    db.prepare(
      `INSERT INTO audit_logs (
        seq, id, actor_id, actor_email, action,
        document_id, document_title, target_user_id, target_user_email,
        permission_level, outcome, ip_address, details_json,
        created_at, prev_hash, entry_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      seq,
      id,
      input.actorId,
      input.actorEmail,
      input.action,
      input.documentId ?? null,
      input.documentTitle ?? null,
      input.targetUserId ?? null,
      input.targetUserEmail ?? null,
      input.permissionLevel ?? null,
      input.outcome,
      input.ipAddress ?? null,
      detailsJson,
      createdAt,
      prevHash,
      entryHash,
    );

    return {
      seq,
      id,
      actor_id: input.actorId,
      actor_email: input.actorEmail,
      action: input.action,
      document_id: input.documentId ?? null,
      document_title: input.documentTitle ?? null,
      target_user_id: input.targetUserId ?? null,
      target_user_email: input.targetUserEmail ?? null,
      permission_level: input.permissionLevel ?? null,
      outcome: input.outcome,
      ip_address: input.ipAddress ?? null,
      details_json: detailsJson,
      created_at: createdAt,
      prev_hash: prevHash,
      entry_hash: entryHash,
    };
  });

  return tx.immediate();
}

/**
 * Verifies the entire append-only audit chain from seq=1 to HEAD.
 */
export function verifyDatabaseAuditChain(db: Database.Database): ChainVerificationResult {
  const rows = db.prepare('SELECT * FROM audit_logs ORDER BY seq ASC').all() as StoredAuditRow[];
  return verifyAuditChain(rows);
}
