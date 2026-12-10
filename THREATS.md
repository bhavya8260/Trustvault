# TrustVault Threat Model (`THREATS.md`)

This document enumerates the attack vectors considered while designing and implementing TrustVault, the exact server-side controls that neutralize each threat, and the automated tests that verify the controls hold.

---

## Threat Matrix & Verification Map

### T1. Direct Document Access via Guessed or Leaked Document ID (IDOR — G1)
- **Attack**: An authenticated ordinary user (`Mallory`) guesses, enumerates, or receives a leaked document UUID (`/api/documents/:id`, `/api/documents/:id/view`, `/api/documents/:id/download`, or `/doc/:id`) belonging to another user (`Alice`) that was never shared with Mallory.
- **How TrustVault stops it**:
  1. Document IDs are 128-bit cryptographically random UUIDv4 identifiers (`crypto.randomUUID()`), never sequential integers.
  2. Every document endpoint runs `authorizeDocumentRequest()` -> `evaluateDocumentAccess()` (`server/security/authz.ts`) against the live SQLite database on every request.
  3. Default-deny evaluation refuses any request where `actor.id !== doc.owner_id` and no active (`revoked_at IS NULL`) `document_shares` row matches both `(document_id, actor.id)`.
  4. Both non-existent IDs and unauthorized IDs return `403 Forbidden` to prevent document existence enumeration, and every blocked attempt writes an `ACCESS_DENIED` entry to `audit_logs`.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"G1: fails closed for unauthenticated users, missing documents, and unshared users"*
  - `server/integration.test.ts` — Section 2 (*"Upload is private by default (G1)"*)

---

### T2. Direct Static File Reachability & Path Traversal (G1)
- **Attack**: An attacker attempts to bypass Express authorization by fetching uploaded files directly from a static web directory (e.g., `/uploads/secret.pdf`) or supplying a crafted filename containing `../` or null bytes (`\0`).
- **How TrustVault stops it**:
  1. Uploaded files are written to `VAULT_STORAGE_DIR` (`./data/vault_files` by default), which is **never** mounted by `express.static` or Vite static middleware.
  2. On disk, files are stored under random 32-character hex UUID keys (`crypto.randomUUID().replace(/-/g, '')`)—user-supplied filenames are never used as filesystem paths.
  3. Every disk read passes through `resolveSafeVaultPath()` (`server/security/crypto.ts`), which rejects slashes, null bytes, non-alphanumeric keys, and verifies `resolvedTarget.startsWith(resolvedBase + path.sep)`.
  4. Filenames used in `Content-Disposition` headers pass through `sanitizeFilename()` (`server/security/crypto.ts`) to strip directory segments, control characters, quotes, and header-injection delimiters.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"crypto helpers enforce path confinement, filename sanitization, and scrypt password verification"*

---

### T3. Post-Revocation Access via Saved ID, Direct Download Link, Share Token, or Browser Cache (G2)
- **Attack**: `Bob` previously had `download` access to `Alice`'s document and saved (a) the document ID, (b) the direct `/api/documents/:id/download` URL, (c) the issued `/api/shares/token/:token/view` & `/download` URLs, or (d) attempts to rely on browser/proxy HTTP caching after `Alice` revokes access.
- **How TrustVault stops it**:
  1. Revocation (`DELETE /api/documents/:id/shares/:recipientUserId` in `server/app.ts`) atomically sets `revoked_at = ISO_TIMESTAMP`, sets `revoked_by`, clears `share_token_hash = NULL`, and appends a `REVOKE` audit entry in a single SQLite transaction.
  2. There are **no** long-lived stateless JWTs or presigned storage URLs for document access; every request queries SQLite live (`WHERE revoked_at IS NULL`).
  3. All document metadata, view, download, and share-token responses send `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache`.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"G2: revoked shares are refused immediately across every action"*
  - `server/integration.test.ts` — Section 5 (*"G2: Alice revokes Bob -> EVERY path fails immediately!"*)

---

### T4. Share Token Theft / Forwarding to an Unauthorized Third Party (G1 + G2)
- **Attack**: `Bob` copies his issued share token URL (`/api/shares/token/<token>/view`) and forwards it to `Mallory` (who was never granted access).
- **How TrustVault stops it**:
  1. Share token endpoints still require `requireAuth` (a valid server-side session).
  2. `evaluateDocumentAccess()` checks `share.recipient_user_id === actor.id` in addition to matching the SHA-256 hashed token (`share_token_hash`).
  3. When `Mallory` calls the endpoint with `Bob`'s token, the server refuses with `403 Forbidden` and logs `ACCESS_DENIED`.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"Share belonging to another recipient or another document must be refused"*
  - `server/integration.test.ts` — Section 3 (*"G1: Mallory cannot hijack Bob's share token!"*)

---

### T5. Permission Escalation: View-Only User Calling Download API Directly (G3)
- **Attack**: `Bob` is granted `view` permission. The UI omits the Download button, so `Bob` bypasses the UI and calls `GET /api/documents/:id/download` or `GET /api/shares/token/:token/download` directly with `curl` or browser DevTools.
- **How TrustVault stops it**:
  1. The `/download` route calls `authorizeDocumentRequest(req, res, id, 'download')`.
  2. `evaluateDocumentAccess()` requires `share.permission === 'download'` (or `isOwner`). A `view` share explicitly returns `{ allowed: false, reason: 'Download denied: user only holds view permission' }`.
  3. The server responds with `403 Forbidden` and writes an `ACCESS_DENIED` entry to `audit_logs`.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"G3: view permission permits metadata and view only; download permission permits download but not management"*
  - `server/integration.test.ts` — Section 3 (*"G3: Bob CANNOT download via direct ID or share token while permission is 'view'"*)

---

### T6. Non-Owner Sharing, Revoking, Deleting, or Reading Audit Logs (G4)
- **Attack**: `Bob` (even while holding active `download` permission) or `Mallory` calls `POST /api/documents/:id/shares`, `PATCH /api/documents/:id/shares/:userId`, `DELETE /api/documents/:id/shares/:userId`, `GET /api/documents/:id/audit`, or `DELETE /api/documents/:id` using `Alice`'s document ID.
- **How TrustVault stops it**:
  1. All management and audit routes invoke `evaluateDocumentAccess()` with actions `'share'`, `'revoke'`, `'delete'`, or `'audit'`.
  2. `evaluateDocumentAccess()` strictly limits these actions to `document.owner_id === actor.id` or `actor.role === 'admin'`.
  3. Any other authenticated user receives `403 Forbidden` and generates an `ACCESS_DENIED` audit log entry.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"G4: owner has full access; admin has governance rights..."*
  - `server/integration.test.ts` — Section 4 (*"G4: Bob (even with download permission) and Mallory CANNOT share, revoke, read audit, or delete Alice's doc"*)

---

### T7. Audit Trail Tampering, Deletion, or Erasure via Document Deletion (G5)
- **Attack**:
  1. A user attempts to edit or delete audit entries via HTTP (`PUT`/`PATCH`/`DELETE /api/audit` or `/api/audit/:id`).
  2. Someone attempts an `UPDATE` or `DELETE` SQL query against `audit_logs`.
  3. An owner deletes a document expecting its share/view/download history to disappear via `ON DELETE CASCADE`.
  4. Someone tampers with the raw SQLite file offline to rewrite historical timestamps or actors.
- **How TrustVault stops it**:
  1. Express registers explicit `405 Method Not Allowed` handlers for `PUT`, `PATCH`, and `DELETE` on `/api/audit` and `/api/audit/:id`.
  2. Migration `002_append_only_audit_trail` (`server/db/migrations.ts`) installs two SQLite triggers (`prevent_audit_logs_update` and `prevent_audit_logs_delete`) that execute `RAISE(ABORT, ...)` on any `UPDATE` or `DELETE`.
  3. `audit_logs` has **no** `ON DELETE CASCADE` foreign keys and denormalizes `document_title` and `actor_email`, while `document_ownership_registry` preserves ownership mapping after deletion so owners can still inspect historical audit logs for deleted documents.
  4. `appendAuditLog()` (`server/db/auditStore.ts`) runs in an `IMMEDIATE` transaction, assigning contiguous `seq` numbers and computing `entry_hash = SHA-256(canonical_row_fields + prev_hash)`. `GET /api/audit/verify` recomputes every hash from genesis (`seq=1`) to `HEAD` and detects any altered field, broken link, or sequence gap.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"G5: verifyAuditChain detects intact chains, tampered payloads, broken prev_hash links, and sequence gaps"*
  - `server/integration.test.ts` — Section 7 (*"G5: Audit trail completeness, immutability, preservation after delete, and hash chain verification"*)

---

### T8. Stored XSS via Malicious Uploaded Files (`.html`, `.svg`, `.xml`)
- **Attack**: `Alice` or an attacker uploads `report.html` or `diagram.svg` containing `<script>...</script>` and tricks a colleague into clicking `View` so the script executes in TrustVault's origin.
- **How TrustVault stops it**:
  1. `resolveSafeInlineContentType()` (`server/app.ts`) forces `.html`, `.htm`, `.svg`, `.xml`, `.js`, and `.css` uploads to be served as `Content-Type: text/plain; charset=utf-8` on `/view`.
  2. Every `/view` response sets `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.
  3. On the React frontend (`src/components/DocumentViewerModal.tsx`), text previews are rendered strictly inside a `<pre>{textContent}</pre>` React text node—never `dangerouslySetInnerHTML` or `innerHTML`.
- **Proving tests**:
  - `server/integration.test.ts` — Section 6 (*"Stored XSS containment: uploaded HTML is served as text/plain with nosniff + sandbox CSP"*)

---

### T9. Privilege Escalation During Account Registration
- **Attack**: A user sends `{ "email": "attacker@corp.test", "password": "...", "role": "admin" }` to `POST /api/auth/signup` to gain workspace administrator privileges.
- **How TrustVault stops it**:
  1. `POST /api/auth/signup` completely ignores any `role` field in the request body.
  2. Admin creation is only permitted through the atomic bootstrap path: either matching the server-only `ADMIN_BOOTSTRAP_PASSCODE` via constant-time comparison (`timingSafeStringEqual`) or, if unset, strictly once when `COUNT(*) WHERE role = 'admin'` equals `0` inside a single SQLite transaction.
  3. Even a workspace administrator cannot read the contents of another user's private document without an explicit active share (`evaluateDocumentAccess()` separates governance rights from confidential file readability).
- **Proving tests**:
  - `server/security/authz.test.ts` — *"G4: owner has full access; admin has governance rights without bypassing private content confidentiality"*
  - `server/integration.test.ts` — Section 1 (*"cannot self-escalate via raw role field"*)

---

### T10. Session Hijacking, Post-Logout Replay, Password Cracking, and CSRF
- **Attack**:
  1. Attacker obtains database dump and tries to crack user passwords or reuse stored session tokens.
  2. Attacker replays a captured session token after the user signs out.
  3. Malicious third-party site triggers a cross-site `POST`/`DELETE` using the user's session cookie.
- **How TrustVault stops it**:
  1. Passwords are hashed server-side using `crypto.scrypt` (`N=16384, r=8, p=1`, 64-byte key, per-user 16-byte random salt) and verified with `crypto.timingSafeEqual` (`server/security/crypto.ts`).
  2. Session tokens are 256-bit opaque random values; only their `SHA-256` hash is persisted in `sessions.token_hash`, so a read-only DB leak cannot be replayed directly.
  3. `POST /api/auth/logout` stamps `sessions.revoked_at` in SQLite immediately, causing all subsequent requests with that token to return `401 Unauthorized`.
  4. Cookies are `HttpOnly`, and cookie-authenticated mutating routes require CSRF validation (`verifyCsrf` in `server/app.ts`: checks `X-Requested-With: TrustVault` or strict `Origin` === `Host` match). In-memory Bearer tokens are never written to `localStorage` or `sessionStorage`.
  5. Sliding-window per-IP rate limiting protects `/api/auth/login` and `/api/auth/signup`.
- **Proving tests**:
  - `server/security/authz.test.ts` — *"scrypt password verification"*
  - `server/integration.test.ts` — Section 1 & Section 7 (*"Logout revokes session server-side immediately"*)
