import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { openDatabase } from './db/migrations.ts';
import { createApiApp } from './app.ts';

interface TestHarness {
  baseUrl: string;
  db: ReturnType<typeof openDatabase>;
  storageDir: string;
  close: () => Promise<void>;
}

async function createHarness(): Promise<TestHarness> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trustvault-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const storageDir = path.join(tmpDir, 'vault_files');
  const db = openDatabase(dbPath);
  const app = createApiApp({
    db,
    storageDir,
    disableRateLimit: true,
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    db,
    storageDir,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function signupUser(
  baseUrl: string,
  payload: { name: string; email: string; password: string; role?: string; claimAdmin?: boolean },
) {
  const res = await fetch(`${baseUrl}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  return { status: res.status, body, token: body.sessionToken as string | undefined };
}

async function uploadTextFile(baseUrl: string, token: string, filename: string, content: string, title?: string) {
  const form = new FormData();
  form.append('file', new Blob([content], { type: 'text/plain' }), filename);
  if (title) form.append('title', title);

  const res = await fetch(`${baseUrl}/api/documents`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  return { status: res.status, body: await res.json() };
}

test('End-to-end security guarantees G1, G2, G3, G4, and G5 hold across all HTTP paths', async () => {
  const harness = await createHarness();
  try {
    const { baseUrl, db } = harness;

    // 1. Accounts & server-side sessions (cannot self-escalate via raw role field)
    const aliceSignup = await signupUser(baseUrl, {
      name: 'Alice Owner',
      email: 'alice@corp.test',
      password: 'AlicePassword123!',
      role: 'admin', // Must be ignored!
    });
    assert.equal(aliceSignup.status, 201);
    assert.equal(aliceSignup.body.user.role, 'user');
    const aliceToken = aliceSignup.token!;

    const bobSignup = await signupUser(baseUrl, {
      name: 'Bob Colleague',
      email: 'bob@corp.test',
      password: 'BobPassword123!',
    });
    assert.equal(bobSignup.status, 201);
    const bobToken = bobSignup.token!;
    const bobId = bobSignup.body.user.id as string;

    const mallorySignup = await signupUser(baseUrl, {
      name: 'Mallory Outsider',
      email: 'mallory@corp.test',
      password: 'MalloryPassword123!',
    });
    assert.equal(mallorySignup.status, 201);
    const malloryToken = mallorySignup.token!;

    // Wrong password rejected and logged
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alice@corp.test', password: 'WrongPassword!' }),
    });
    assert.equal(badLogin.status, 401);

    // 2. Upload is private by default (G1)
    const secretPayload = 'CONFIDENTIAL M&A TERM SHEET — DO NOT DISTRIBUTE';
    const uploadRes = await uploadTextFile(baseUrl, aliceToken, 'term-sheet.txt', secretPayload, 'Project Atlas Term Sheet');
    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.body.document.id as string;

    // Unauthenticated access rejected with 401
    assert.equal((await fetch(`${baseUrl}/api/documents/${docId}`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/documents/${docId}/view`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/documents/${docId}/download`)).status, 401);

    // G1: Bob & Mallory cannot reach Alice's unshared document via any endpoint
    for (const attackerToken of [bobToken, malloryToken]) {
      assert.equal(
        (await fetch(`${baseUrl}/api/documents/${docId}`, { headers: { Authorization: `Bearer ${attackerToken}` } })).status,
        403,
      );
      const viewAttempt = await fetch(`${baseUrl}/api/documents/${docId}/view`, {
        headers: { Authorization: `Bearer ${attackerToken}` },
      });
      assert.equal(viewAttempt.status, 403);
      assert.equal((await viewAttempt.text()).includes('CONFIDENTIAL'), false);

      const dlAttempt = await fetch(`${baseUrl}/api/documents/${docId}/download`, {
        headers: { Authorization: `Bearer ${attackerToken}` },
      });
      assert.equal(dlAttempt.status, 403);
    }

    // 3. G3: Share with Bob at 'view' permission -> Bob can view, CANNOT download; Mallory still denied
    const shareRes = await fetch(`${baseUrl}/api/documents/${docId}/shares`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@corp.test', permission: 'view' }),
    });
    assert.equal(shareRes.status, 201);
    const shareData = await shareRes.json();
    const bobShareToken = shareData.shareToken as string;

    // Bob can view via ID and via share token
    const bobView = await fetch(`${baseUrl}/api/documents/${docId}/view`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(bobView.status, 200);
    assert.equal(await bobView.text(), secretPayload);
    assert.match(bobView.headers.get('cache-control') || '', /no-store/);
    assert.match(bobView.headers.get('content-security-policy') || '', /sandbox/);

    const bobTokenView = await fetch(`${baseUrl}/api/shares/token/${bobShareToken}/view`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(bobTokenView.status, 200);
    assert.equal(await bobTokenView.text(), secretPayload);

    // G3: Bob CANNOT download via direct ID or share token while permission is 'view'
    const bobDownloadDenied = await fetch(`${baseUrl}/api/documents/${docId}/download`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(bobDownloadDenied.status, 403);

    const bobTokenDownloadDenied = await fetch(`${baseUrl}/api/shares/token/${bobShareToken}/download`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(bobTokenDownloadDenied.status, 403);

    // G1: Mallory cannot hijack Bob's share token!
    const malloryStolenToken = await fetch(`${baseUrl}/api/shares/token/${bobShareToken}/view`, {
      headers: { Authorization: `Bearer ${malloryToken}` },
    });
    assert.equal(malloryStolenToken.status, 403);

    // 4. Upgrade Bob to 'download' -> Bob can now download, STILL cannot share/revoke/delete/audit (G4)
    const upgradeRes = await fetch(`${baseUrl}/api/documents/${docId}/shares/${bobId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ permission: 'download' }),
    });
    assert.equal(upgradeRes.status, 200);

    const bobDownloadOk = await fetch(`${baseUrl}/api/documents/${docId}/download`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(bobDownloadOk.status, 200);
    assert.equal(await bobDownloadOk.text(), secretPayload);

    // G4: Bob (even with download permission) and Mallory CANNOT share, revoke, read audit, or delete Alice's doc
    for (const nonOwnerToken of [bobToken, malloryToken]) {
      assert.equal(
        (
          await fetch(`${baseUrl}/api/documents/${docId}/shares`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${nonOwnerToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'mallory@corp.test', permission: 'download' }),
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/documents/${docId}/shares/${bobId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${nonOwnerToken}` },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/documents/${docId}/audit`, {
            headers: { Authorization: `Bearer ${nonOwnerToken}` },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/documents/${docId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${nonOwnerToken}` },
          })
        ).status,
        403,
      );
    }

    // 5. G2: Alice revokes Bob -> EVERY path fails immediately!
    const revokeRes = await fetch(`${baseUrl}/api/documents/${docId}/shares/${bobId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(revokeRes.status, 200);

    // Immediately verify all 5 paths are refused for Bob
    assert.equal(
      (await fetch(`${baseUrl}/api/documents/${docId}`, { headers: { Authorization: `Bearer ${bobToken}` } })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/documents/${docId}/view`, { headers: { Authorization: `Bearer ${bobToken}` } })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/documents/${docId}/download`, { headers: { Authorization: `Bearer ${bobToken}` } }))
        .status,
      403,
    );
    const revokedTokenViewRes = await fetch(`${baseUrl}/api/shares/token/${bobShareToken}/view`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(revokedTokenViewRes.status, 403);
    const revokedTokenViewBody = await revokedTokenViewRes.json();

    const revokedTokenDownloadRes = await fetch(`${baseUrl}/api/shares/token/${bobShareToken}/download`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(revokedTokenDownloadRes.status, 403);

    // Token privacy: revoked token response must be identical to a bogus nonexistent token (no oracle)
    const bogusTokenRes = await fetch(`${baseUrl}/api/shares/token/nonexistentTokenId.nonexistentSecretPayload1234/view`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    assert.equal(bogusTokenRes.status, 403);
    assert.deepEqual(revokedTokenViewBody, await bogusTokenRes.json());

    // Spoofing only the tokenId prefix with a wrong secret must NOT be attributed to Alice's document
    const revokedTokenIdPrefix = bobShareToken.split('.')[0];
    const spoofedTokenRes = await fetch(`${baseUrl}/api/shares/token/${revokedTokenIdPrefix}.wrongSecretPayload1234567890/view`, {
      headers: { Authorization: `Bearer ${malloryToken}` },
    });
    assert.equal(spoofedTokenRes.status, 403);

    // Verify usable share_token_hash and plaintext token are NOT stored anywhere after revocation
    const revokedShareRow = db
      .prepare('SELECT share_token_hash, token_id, revoked_at FROM document_shares WHERE document_id = ? AND recipient_user_id = ?')
      .get(docId, bobId) as { share_token_hash: string | null; token_id: string | null; revoked_at: string | null };
    assert.equal(revokedShareRow.share_token_hash, null);
    assert.equal(revokedShareRow.token_id, null);
    assert.notEqual(revokedShareRow.revoked_at, null);

    const auditRefRow = db
      .prepare('SELECT token_id, audit_fingerprint, document_id FROM revoked_share_token_audit_refs WHERE document_id = ?')
      .get(docId) as { token_id: string; audit_fingerprint: string; document_id: string } | undefined;
    assert.ok(auditRefRow, 'Expected non-usable audit reference row for revoked token');
    assert.notEqual(auditRefRow.audit_fingerprint, bobShareToken);
    assert.notEqual(auditRefRow.token_id, bobShareToken);

    // Verify owner can see Bob's revoked share-token denials in the document's audit trail,
    // and Mallory's spoofed tokenId attempt was NOT falsely attributed to Alice's document
    const preDeleteAuditRes = await fetch(`${baseUrl}/api/documents/${docId}/audit`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(preDeleteAuditRes.status, 200);
    const preDeleteEntries = (await preDeleteAuditRes.json()).entries as Array<{
      action: string;
      actor_email: string;
      document_id: string | null;
      outcome: string;
      details_json: string;
    }>;
    const bobRevokedTokenDenials = preDeleteEntries.filter(
      (e) =>
        e.action === 'ACCESS_DENIED' &&
        e.outcome === 'DENY' &&
        e.actor_email === 'bob@corp.test' &&
        e.document_id === docId &&
        e.details_json.includes('"via":"share_token"') &&
        e.details_json.includes('Revoked share token presented'),
    );
    assert.equal(bobRevokedTokenDenials.length, 2, 'Expected both revoked share-token view & download denials in owner audit trail');
    const falseSpoofEntries = preDeleteEntries.filter(
      (e) => e.actor_email === 'mallory@corp.test' && e.details_json.includes('Revoked share token presented'),
    );
    assert.equal(falseSpoofEntries.length, 0, 'Spoofed tokenId prefix with wrong secret must not be attributed to document');
    // Ensure raw share token never appears in any audit entry
    for (const entry of preDeleteEntries) {
      assert.equal(entry.details_json.includes(bobShareToken), false);
    }

    // Verify document is gone from Bob's Shared With Me list
    const bobListRes = await fetch(`${baseUrl}/api/documents`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    });
    const bobList = await bobListRes.json();
    assert.equal(bobList.sharedWithMe.length, 0);

    // 6. Stored XSS containment: uploaded HTML is served as text/plain with nosniff + sandbox CSP
    const xssForm = new FormData();
    xssForm.append('file', new Blob(['<script>alert("xss")</script>'], { type: 'text/html' }), 'payload.html');
    const xssUpload = await fetch(`${baseUrl}/api/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: xssForm,
    });
    assert.equal(xssUpload.status, 201);
    const xssDocId = (await xssUpload.json()).document.id as string;
    const xssView = await fetch(`${baseUrl}/api/documents/${xssDocId}/view`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(xssView.status, 200);
    assert.match(xssView.headers.get('content-type') || '', /^text\/plain/);
    assert.equal(xssView.headers.get('x-content-type-options'), 'nosniff');

    // 7. G5: Audit trail completeness, immutability, preservation after delete, and hash chain verification
    // HTTP mutation endpoints must be rejected with 405
    assert.equal(
      (await fetch(`${baseUrl}/api/audit`, { method: 'DELETE', headers: { Authorization: `Bearer ${aliceToken}` } }))
        .status,
      405,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/audit/1`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${aliceToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'LOGIN' }),
        })
      ).status,
      405,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/documents/${docId}/audit`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${aliceToken}` },
        })
      ).status,
      405,
    );

    // Existence oracle check: nonexistent vs unshared UUID returns identical 403 body
    const unsharedResp = await fetch(`${baseUrl}/api/documents/${docId}`, {
      headers: { Authorization: `Bearer ${malloryToken}` },
    });
    const nonexistentResp = await fetch(`${baseUrl}/api/documents/00000000-0000-0000-0000-000000000000`, {
      headers: { Authorization: `Bearer ${malloryToken}` },
    });
    assert.equal(unsharedResp.status, 403);
    assert.equal(nonexistentResp.status, 403);
    assert.deepEqual(await unsharedResp.json(), await nonexistentResp.json());

    // Unmatched /api/* route returns 404 JSON rather than SPA HTML
    const unknownApi = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(unknownApi.status, 404);
    assert.match(unknownApi.headers.get('content-type') || '', /application\/json/);

    // SQLite triggers must block direct UPDATE or DELETE on audit_logs
    assert.throws(() => {
      db.prepare("UPDATE audit_logs SET action = 'LOGIN' WHERE seq = 1").run();
    }, /append-only/i);
    assert.throws(() => {
      db.prepare('DELETE FROM audit_logs WHERE seq = 1').run();
    }, /append-only/i);

    // Owner deletes the document; audit entries must remain readable and intact
    const deleteRes = await fetch(`${baseUrl}/api/documents/${docId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(deleteRes.status, 200);

    const docAuditRes = await fetch(`${baseUrl}/api/documents/${docId}/audit`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(docAuditRes.status, 200);
    const docAudit = (await docAuditRes.json()).entries as Array<{ action: string }>;
    const recordedActions = new Set(docAudit.map((e) => e.action));
    for (const expected of ['UPLOAD', 'SHARE', 'VIEW', 'DOWNLOAD', 'REVOKE', 'DELETE', 'ACCESS_DENIED']) {
      assert.equal(recordedActions.has(expected), true, `Missing expected audit action: ${expected}`);
    }

    // Cryptographic hash chain verification must pass across all rows
    const verifyRes = await fetch(`${baseUrl}/api/audit/verify`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(verifyRes.status, 200);
    const verification = await verifyRes.json();
    assert.equal(verification.valid, true);
    assert.ok(verification.totalEntries >= 15);
    assert.equal(verification.brokenAtSeq, null);

    // Logout revokes session server-side immediately
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await fetch(`${baseUrl}/api/documents`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(afterLogout.status, 401);
  } finally {
    await harness.close();
  }
});

test('CORS allows configured Vercel and Render origins and rejects untrusted origins', async () => {
  const harness = await createHarness();
  const { baseUrl } = harness;
  const vercelOrigin = 'https://trustvault-pi-cyan.vercel.app';
  const renderOrigin = 'https://trustvault-nbx0.onrender.com';

  try {
    // Allowed Vercel preflight
    const preflightVercel = await fetch(`${baseUrl}/api/auth/status`, {
      method: 'OPTIONS',
      headers: {
        Origin: vercelOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type, Authorization, X-Requested-With',
      },
    });
    assert.equal(preflightVercel.status, 204);
    assert.equal(preflightVercel.headers.get('access-control-allow-origin'), vercelOrigin);
    assert.equal(preflightVercel.headers.get('access-control-allow-credentials'), 'true');

    // Allowed Render origin GET
    const healthRender = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: renderOrigin },
    });
    assert.equal(healthRender.status, 200);
    assert.equal(healthRender.headers.get('access-control-allow-origin'), renderOrigin);

    // Allowed TrustVault Vercel preview deployment origin
    const previewOrigin = 'https://trustvault-git-main-preview.vercel.app';
    const preflightPreview = await fetch(`${baseUrl}/api/auth/status`, {
      method: 'OPTIONS',
      headers: {
        Origin: previewOrigin,
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(preflightPreview.status, 204);
    assert.equal(preflightPreview.headers.get('access-control-allow-origin'), previewOrigin);

    // Untrusted origin preflight is rejected without ACAO header
    const untrustedPreflight = await fetch(`${baseUrl}/api/auth/status`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil.example',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(untrustedPreflight.status, 403);
    assert.equal(untrustedPreflight.headers.get('access-control-allow-origin'), null);

    // Lookalike vercel origin is also rejected
    const lookalikePreflight = await fetch(`${baseUrl}/api/auth/status`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil-trustvault.vercel.app',
        'Access-Control-Request-Method': 'POST',
      },
    });
    assert.equal(lookalikePreflight.status, 403);
    assert.equal(lookalikePreflight.headers.get('access-control-allow-origin'), null);
  } finally {
    await harness.close();
  }
});
