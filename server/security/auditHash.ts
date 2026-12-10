import crypto from 'node:crypto';

export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export type AuditAction =
  | 'SIGNUP'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'UPLOAD'
  | 'SHARE'
  | 'REVOKE'
  | 'VIEW'
  | 'DOWNLOAD'
  | 'DELETE'
  | 'ACCESS_DENIED';

export type AuditOutcome = 'ALLOW' | 'DENY';

export interface AuditHashPayload {
  seq: number;
  id: string;
  actor_id: string | null;
  actor_email: string;
  action: AuditAction;
  document_id: string | null;
  document_title: string | null;
  target_user_id: string | null;
  target_user_email: string | null;
  permission_level: string | null;
  outcome: AuditOutcome;
  details_json: string;
  created_at: string;
  prev_hash: string;
}

export interface StoredAuditRow extends AuditHashPayload {
  ip_address: string | null;
  entry_hash: string;
}

export interface ChainVerificationResult {
  valid: boolean;
  totalEntries: number;
  headHash: string;
  brokenAtSeq: number | null;
  reason: string | null;
}

/**
 * Deterministic canonical SHA-256 hash over every security-relevant field of an audit row
 * linked to the previous row's hash. Any modification, reordering, deletion, or insertion
 * invalidates all subsequent hashes.
 */
export function computeAuditEntryHash(payload: AuditHashPayload): string {
  const canonical = JSON.stringify([
    payload.seq,
    payload.id,
    payload.actor_id ?? null,
    payload.actor_email,
    payload.action,
    payload.document_id ?? null,
    payload.document_title ?? null,
    payload.target_user_id ?? null,
    payload.target_user_email ?? null,
    payload.permission_level ?? null,
    payload.outcome,
    payload.details_json,
    payload.created_at,
    payload.prev_hash,
  ]);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Verifies an ordered array of audit rows (ordered by seq ASC) from genesis to head.
 * Detects sequence gaps, broken prev_hash links, and modified row payloads.
 */
export function verifyAuditChain(rows: StoredAuditRow[]): ChainVerificationResult {
  if (rows.length === 0) {
    return {
      valid: true,
      totalEntries: 0,
      headHash: GENESIS_HASH,
      brokenAtSeq: null,
      reason: null,
    };
  }

  let expectedPrevHash = GENESIS_HASH;
  let expectedSeq = 1;

  for (const row of rows) {
    if (row.seq !== expectedSeq) {
      return {
        valid: false,
        totalEntries: rows.length,
        headHash: expectedPrevHash,
        brokenAtSeq: row.seq,
        reason: `Sequence gap detected: expected seq ${expectedSeq}, found ${row.seq}`,
      };
    }

    if (row.prev_hash !== expectedPrevHash) {
      return {
        valid: false,
        totalEntries: rows.length,
        headHash: expectedPrevHash,
        brokenAtSeq: row.seq,
        reason: `Hash chain link mismatch at seq ${row.seq}`,
      };
    }

    const recomputed = computeAuditEntryHash({
      seq: row.seq,
      id: row.id,
      actor_id: row.actor_id,
      actor_email: row.actor_email,
      action: row.action,
      document_id: row.document_id,
      document_title: row.document_title,
      target_user_id: row.target_user_id,
      target_user_email: row.target_user_email,
      permission_level: row.permission_level,
      outcome: row.outcome,
      details_json: row.details_json,
      created_at: row.created_at,
      prev_hash: row.prev_hash,
    });

    if (recomputed !== row.entry_hash) {
      return {
        valid: false,
        totalEntries: rows.length,
        headHash: expectedPrevHash,
        brokenAtSeq: row.seq,
        reason: `Tampered payload detected at seq ${row.seq}`,
      };
    }

    expectedPrevHash = row.entry_hash;
    expectedSeq += 1;
  }

  return {
    valid: true,
    totalEntries: rows.length,
    headHash: expectedPrevHash,
    brokenAtSeq: null,
    reason: null,
  };
}
