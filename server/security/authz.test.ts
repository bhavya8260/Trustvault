import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  evaluateDocumentAccess,
  normalizePermission,
  type AuthActor,
  type DocumentRecord,
  type ShareRecord,
} from './authz.ts';
import {
  GENESIS_HASH,
  computeAuditEntryHash,
  verifyAuditChain,
  type StoredAuditRow,
} from './auditHash.ts';
import {
  computeRevokedTokenAuditFingerprint,
  extractShareTokenId,
  generateShareToken,
  hashPassword,
  resolveSafeVaultPath,
  sanitizeFilename,
  sha256Hex,
  verifyPassword,
} from './crypto.ts';

const alice: AuthActor = { id: 'user-alice', email: 'alice@example.com', name: 'Alice', role: 'user' };
const bob: AuthActor = { id: 'user-bob', email: 'bob@example.com', name: 'Bob', role: 'user' };
const charlie: AuthActor = { id: 'user-charlie', email: 'charlie@example.com', name: 'Charlie', role: 'user' };
const admin: AuthActor = { id: 'user-admin', email: 'admin@example.com', name: 'Admin', role: 'admin' };

const doc: Pick<DocumentRecord, 'id' | 'owner_id'> = {
  id: 'doc-1111',
  owner_id: alice.id,
};

function makeShare(overrides: Partial<ShareRecord> = {}): ShareRecord {
  return {
    id: 'share-1',
    document_id: doc.id,
    recipient_user_id: bob.id,
    permission: 'view',
    granted_by: alice.id,
    granted_at: '2026-12-09T10:00:00.000Z',
    revoked_at: null,
    revoked_by: null,
    share_token_hash: 'hash-1',
    ...overrides,
  };
}

test('G1: fails closed for unauthenticated users, missing documents, and unshared users', () => {
  assert.equal(evaluateDocumentAccess({ actor: null, document: doc, share: null, action: 'view' }).allowed, false);
  assert.equal(evaluateDocumentAccess({ actor: alice, document: null, share: null, action: 'view' }).allowed, false);
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: null, action: 'view' }).allowed, false);
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: null, action: 'download' }).allowed, false);
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: null, action: 'metadata' }).allowed, false);

  // Share belonging to another recipient or another document must be refused
  const wrongRecipientShare = makeShare({ recipient_user_id: bob.id });
  assert.equal(
    evaluateDocumentAccess({ actor: charlie, document: doc, share: wrongRecipientShare, action: 'view' }).allowed,
    false,
  );
  const wrongDocShare = makeShare({ document_id: 'doc-other', recipient_user_id: bob.id });
  assert.equal(
    evaluateDocumentAccess({ actor: bob, document: doc, share: wrongDocShare, action: 'view' }).allowed,
    false,
  );
});

test('G2: revoked shares are refused immediately across every action', () => {
  const revokedDownloadShare = makeShare({
    permission: 'download',
    revoked_at: '2026-12-09T10:05:00.000Z',
    revoked_by: alice.id,
  });

  for (const action of ['metadata', 'view', 'download', 'share', 'revoke', 'delete', 'audit'] as const) {
    const decision = evaluateDocumentAccess({
      actor: bob,
      document: doc,
      share: revokedDownloadShare,
      action,
    });
    assert.equal(decision.allowed, false, `Expected ${action} to be denied after revocation`);
  }
});

test('G3: view permission permits metadata and view only; download permission permits download but not management', () => {
  const viewShare = makeShare({ permission: 'view' });
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: viewShare, action: 'metadata' }).allowed, true);
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: viewShare, action: 'view' }).allowed, true);
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: viewShare, action: 'download' }).allowed, false);

  const downloadShare = makeShare({ permission: 'download' });
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: downloadShare, action: 'metadata' }).allowed, true);
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: downloadShare, action: 'view' }).allowed, true);
  assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: downloadShare, action: 'download' }).allowed, true);

  // Neither view nor download recipient may manage sharing, revoke, delete, or read audit logs
  for (const action of ['share', 'revoke', 'delete', 'audit'] as const) {
    assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: viewShare, action }).allowed, false);
    assert.equal(evaluateDocumentAccess({ actor: bob, document: doc, share: downloadShare, action }).allowed, false);
  }
});

test('G4: owner has full access; admin has governance rights without bypassing private content confidentiality', () => {
  for (const action of ['metadata', 'view', 'download', 'share', 'revoke', 'delete', 'audit'] as const) {
    assert.equal(evaluateDocumentAccess({ actor: alice, document: doc, share: null, action }).allowed, true);
  }

  for (const action of ['metadata', 'share', 'revoke', 'delete', 'audit'] as const) {
    assert.equal(evaluateDocumentAccess({ actor: admin, document: doc, share: null, action }).allowed, true);
  }
  assert.equal(evaluateDocumentAccess({ actor: admin, document: doc, share: null, action: 'view' }).allowed, false);
  assert.equal(evaluateDocumentAccess({ actor: admin, document: doc, share: null, action: 'download' }).allowed, false);
});

test('normalizePermission strictly accepts only view or download', () => {
  assert.equal(normalizePermission('view'), 'view');
  assert.equal(normalizePermission('download'), 'download');
  assert.equal(normalizePermission('owner'), null);
  assert.equal(normalizePermission('admin'), null);
  assert.equal(normalizePermission(''), null);
  assert.equal(normalizePermission(null), null);
});

test('G5: verifyAuditChain detects intact chains, tampered payloads, broken prev_hash links, and sequence gaps', () => {
  const row1Payload = {
    seq: 1,
    id: 'audit-1',
    actor_id: alice.id,
    actor_email: alice.email,
    action: 'UPLOAD' as const,
    document_id: doc.id,
    document_title: 'Board Deck.pdf',
    target_user_id: null,
    target_user_email: null,
    permission_level: 'owner',
    outcome: 'ALLOW' as const,
    details_json: '{}',
    created_at: '2026-12-09T10:00:00.000Z',
    prev_hash: GENESIS_HASH,
  };
  const row1: StoredAuditRow = {
    ...row1Payload,
    ip_address: '127.0.0.1',
    entry_hash: computeAuditEntryHash(row1Payload),
  };

  const row2Payload = {
    seq: 2,
    id: 'audit-2',
    actor_id: alice.id,
    actor_email: alice.email,
    action: 'SHARE' as const,
    document_id: doc.id,
    document_title: 'Board Deck.pdf',
    target_user_id: bob.id,
    target_user_email: bob.email,
    permission_level: 'view',
    outcome: 'ALLOW' as const,
    details_json: '{}',
    created_at: '2026-12-09T10:01:00.000Z',
    prev_hash: row1.entry_hash,
  };
  const row2: StoredAuditRow = {
    ...row2Payload,
    ip_address: '127.0.0.1',
    entry_hash: computeAuditEntryHash(row2Payload),
  };

  const ok = verifyAuditChain([row1, row2]);
  assert.equal(ok.valid, true);
  assert.equal(ok.totalEntries, 2);
  assert.equal(ok.headHash, row2.entry_hash);

  // Tampering with actor_email on row 1 breaks verification at seq 1
  const tampered = verifyAuditChain([{ ...row1, actor_email: 'fake@example.com' }, row2]);
  assert.equal(tampered.valid, false);
  assert.equal(tampered.brokenAtSeq, 1);

  // Deleting row 1 leaves a sequence gap at seq 2
  const gap = verifyAuditChain([row2]);
  assert.equal(gap.valid, false);
  assert.equal(gap.brokenAtSeq, 2);

  // Reordering rows breaks sequence/chain verification
  const reordered = verifyAuditChain([row2, row1]);
  assert.equal(reordered.valid, false);
  assert.equal(reordered.brokenAtSeq, 2);

  // Even if sequence numbers were swapped, prev_hash mismatch catches reordering
  const swappedSeq = verifyAuditChain([
    { ...row2, seq: 1 },
    { ...row1, seq: 2 },
  ]);
  assert.equal(swappedSeq.valid, false);
  assert.equal(swappedSeq.brokenAtSeq, 1);

  // Corrupting prev_hash link on row 2 breaks verification at seq 2
  const brokenLink = verifyAuditChain([row1, { ...row2, prev_hash: 'f'.repeat(64) }]);
  assert.equal(brokenLink.valid, false);
  assert.equal(brokenLink.brokenAtSeq, 2);
});

test('crypto helpers enforce path confinement, filename sanitization, and scrypt password verification', async () => {
  const baseDir = path.resolve('/tmp/trustvault-test-vault');
  const safe = resolveSafeVaultPath(baseDir, 'a1b2c3d4e5f67890');
  assert.equal(safe.startsWith(baseDir + path.sep), true);

  assert.throws(() => resolveSafeVaultPath(baseDir, '../etc/passwd'));
  assert.throws(() => resolveSafeVaultPath(baseDir, 'sub/file12345'));
  assert.throws(() => resolveSafeVaultPath(baseDir, 'bad\0key12345'));
  assert.throws(() => resolveSafeVaultPath(baseDir, '..'));

  assert.equal(sanitizeFilename('../../secret";\r\nfilename.pdf'), 'secret____filename.pdf');
  assert.equal(sanitizeFilename(''), 'document');

  const hash = await hashPassword('CorrectHorseBattery99!');
  assert.equal(hash.startsWith('scrypt$'), true);
  assert.equal(await verifyPassword('CorrectHorseBattery99!', hash), true);
  assert.equal(await verifyPassword('WrongPassword!', hash), false);
});

test('share token helpers separate lookup IDs from secrets and derive non-usable revoked-token audit fingerprints', () => {
  const { rawToken, tokenId } = generateShareToken();
  assert.equal(extractShareTokenId(rawToken), tokenId);
  assert.equal(rawToken.startsWith(`${tokenId}.`), true);

  // Malformed or legacy tokens must not extract a lookup ID
  assert.equal(extractShareTokenId('plainopaquevaluewithoutdot'), null);
  assert.equal(extractShareTokenId('short.secretvalue1234567890'), null);
  assert.equal(extractShareTokenId(`${tokenId}.tiny`), null);
  assert.equal(extractShareTokenId(`${tokenId}.part1.part2`), null);
  assert.equal(extractShareTokenId(`../traversal.${'a'.repeat(32)}`), null);

  // Revoked-token audit fingerprint is domain-separated, deterministic, and distinct from usable token hash
  const usableTokenHash = sha256Hex(rawToken);
  const fpA = computeRevokedTokenAuditFingerprint('share-1', usableTokenHash);
  const fpA2 = computeRevokedTokenAuditFingerprint('share-1', usableTokenHash);
  const fpB = computeRevokedTokenAuditFingerprint('share-2', usableTokenHash);
  assert.equal(fpA, fpA2);
  assert.notEqual(fpA, usableTokenHash);
  assert.notEqual(fpA, fpB);
});
