# AI Engineering & Prompt Log (`PROMPTS.md`)

This log records key design and implementation iterations while building **TrustVault**, specifically calling out subtle security or correctness flaws in initial drafts and the exact engineering fixes applied.

---

## Entry 1 — 2026-12-09 · Server-Side Session & Authorization Architecture (G1, G4)
- **What was asked**: Design the Express + SQLite schema and authentication middleware for TrustVault so accounts, sessions, and document permissions are enforced strictly on the server.
- **What the initial draft proposed**: Using stateless signed JWTs stored in `localStorage` with `role` and `documentIds` claims, plus returning `404 Not Found` when a document did not exist and `403 Forbidden` when it belonged to someone else.
- **What was wrong with it**:
  1. Storing tokens in `localStorage` exposes sessions to XSS and cannot be immediately revoked on logout without a server lookup anyway.
  2. Returning `404` for missing IDs vs. `403` for someone else's document creates an existence oracle, allowing an authenticated attacker to confirm which document IDs exist.
  3. Accepting a `role` field on signup (even as a convenience for testing admin views) opens trivial privilege escalation.
- **What we did instead**:
  - Replaced stateless JWTs with 256-bit opaque server-side session tokens stored as `SHA-256` hashes in SQLite (`sessions` table) with explicit `revoked_at` and `expires_at` checks on every request (`server/app.ts`, `server/security/crypto.ts`).
  - Kept the frontend token strictly in JS memory alongside an `HttpOnly` cookie and CSRF verification (`verifyCsrf`).
  - Unified unauthorized and non-existent document lookups in `authorizeDocumentRequest()` to return `403 Forbidden` while logging `ACCESS_DENIED`, and ignored any client-supplied `role` field on signup (using an atomic first-run admin bootstrap or `ADMIN_BOOTSTRAP_PASSCODE` instead).

---

## Entry 2 — 2026-12-09 · Immediate Revocation Across Share Tokens & Browser Caches (G2)
- **What was asked**: Implement document sharing with direct URLs and share tokens so colleagues can open shared documents, and revoke access immediately when removed by the owner.
- **What the initial draft proposed**: Returning a signed time-limited download URL (valid for 15 minutes) and setting standard Express `res.sendFile()` defaults when streaming files.
- **What was wrong with it**:
  1. A time-limited signed URL continues to work after the owner clicks **Revoke**, directly violating **G2 (Revoke means revoked, immediately)**.
  2. Standard `res.sendFile()` emits `ETag` and `Last-Modified` headers, allowing browsers or intermediate proxies to serve cached `304`/cached copies of a confidential document after revocation.
  3. A bearer share token that isn't bound to `recipient_user_id` could be forwarded by a recipient to an unauthorized third party.
- **What we did instead**:
  - Eliminated stateless presigned URLs completely. Both `/api/documents/:id/{view,download}` and `/api/shares/token/:token/{view,download}` require an active authenticated session and query `document_shares` live in SQLite (`WHERE revoked_at IS NULL AND recipient_user_id = actor.id`).
  - On `DELETE /api/documents/:id/shares/:recipientUserId`, a single SQLite transaction stamps `revoked_at`, clears `share_token_hash = NULL`, and appends the `REVOKE` audit record.
  - Added `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache` to every document metadata, view, and download response, verified in `server/integration.test.ts`.

---

## Entry 3 — 2026-12-09 · Enforcing View-Only vs. Download & Preventing Stored XSS (G3)
- **What was asked**: Build the inline document preview endpoint (`/api/documents/:id/view`) and download endpoint (`/api/documents/:id/download`) with strict enforcement of `view` vs. `download` permissions.
- **What the initial draft proposed**: Streaming the uploaded file with its original uploaded `file.mimetype` on `/view` and disabling the Download button in React for `view`-only users.
- **What was wrong with it**:
  1. Trusting `file.mimetype` on an inline `/view` response creates a critical **Stored XSS** vulnerability: uploading an `.html` or `.svg` file with an embedded `<script>` tag would execute JavaScript inside TrustVault's origin when another user previews it.
  2. Relying on UI button hiding is not access control—a `view`-only user could still call `/api/documents/:id/download` directly.
- **What we did instead**:
  - Enforced permission checks in pure server-side policy `evaluateDocumentAccess()` (`server/security/authz.ts`), returning `403 Forbidden` + `ACCESS_DENIED` audit log whenever a `view`-only user hits `/download` or `/api/shares/token/:token/download`.
  - Added `resolveSafeInlineContentType()` (`server/app.ts`) to force HTML, SVG, XML, and script uploads to `Content-Type: text/plain; charset=utf-8` on `/view`, paired with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.
  - Rendered text previews in React inside a plain `<pre>{textContent}</pre>` text node (`src/components/DocumentViewerModal.tsx`).

---

## Entry 4 — 2026-12-09 · Append-Only, Tamper-Evident Audit Trail & Post-Delete Preservation (G5)
- **What was asked**: Create an `audit_logs` table that records every upload, share, revoke, view, download, login, and denial, cannot be altered or deleted through the app, and allows owners/admins to inspect it.
- **What the initial draft proposed**: Adding `document_id TEXT REFERENCES documents(id) ON DELETE CASCADE` to `audit_logs` and relying solely on omitting `PUT`/`DELETE` routes in Express for immutability.
- **What was wrong with it**:
  1. `ON DELETE CASCADE` on `audit_logs.document_id` would silently destroy a document's entire audit history the moment an owner deleted the file—creating an audit gap and violating **G5**.
  2. Similarly, querying owner audit logs by joining `documents` would make a deleted document's audit records vanish from the owner's view.
  3. Relying only on missing HTTP routes does not make the trail tamper-evident or protected at the database layer.
- **What we did instead**:
  - Removed all `ON DELETE CASCADE` constraints from `audit_logs` and denormalized `document_title` and `actor_email` on every entry (`server/db/migrations.ts`).
  - Added a `document_ownership_registry` table (`003_document_ownership_audit_index`) that retains `(document_id, owner_id, deleted_at)` so owners can still inspect audit trails for documents they previously deleted.
  - Installed SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers (`RAISE(ABORT, ...)`) directly in migration `002_append_only_audit_trail` plus explicit HTTP `405 Method Not Allowed` handlers on `/api/audit*`.
  - Added contiguous `seq` numbering and a SHA-256 hash chain (`prev_hash` -> `entry_hash`) inside an `IMMEDIATE` transaction (`server/db/auditStore.ts`, `server/security/auditHash.ts`), plus a live `/api/audit/verify` verification endpoint.

---

## Entry 5 — 2026-12-09 · Admin Role Confidentiality Boundary (G1 + G4)
- **What was asked**: Support an administrator role who can inspect workspace-wide audit logs and govern documents while ensuring confidential files aren't unnecessarily exposed.
- **What the initial draft proposed**: Short-circuiting `if (actor.role === 'admin') return { allowed: true }` at the top of `evaluateDocumentAccess()`.
- **What was wrong with it**:
  - Granting admins blanket read/download access to every private document breaks the principle of least privilege: a security auditor/admin needs visibility into audit logs, sharing tables, revocation, and deletion governance, not automatic access to private M&A or HR file contents that were never shared with them.
- **What we did instead**:
  - Refined `evaluateDocumentAccess()` (`server/security/authz.ts`) so workspace admins hold governance actions (`audit`, `metadata`, `share`, `revoke`, `delete`) across the workspace, while `view` and `download` of confidential file bytes still require being the document owner or holding an explicit active share. Added explicit unit tests verifying this boundary in `server/security/authz.test.ts`.

---

## Entry 6 — 2026-12-09 · End-to-End Automated Security Tests & UI Accessibility
- **What was asked**: Build automated tests proving G1–G5 and verify the full user journey in a real browser.
- **What the initial draft proposed**: Testing only pure authorization helper functions in isolation without hitting the actual Express HTTP routes, multer file storage, or SQLite triggers.
- **What was wrong with it**:
  - Unit tests alone cannot catch route-wiring bugs (such as forgetting `requireAuth` on a single endpoint, mishandling multipart uploads, or missing `Cache-Control: no-store` headers).
- **What we did instead**:
  - Paired fast pure unit tests (`server/security/authz.test.ts`) with a full-stack HTTP + isolated SQLite integration test suite (`server/integration.test.ts`) that spins up the real Express app and exercises multi-user flows (Alice, Bob, Mallory) across every endpoint, share token, revocation, XSS upload, and database trigger.
  - Verified the live UI end-to-end in headless Chromium via `playwright-cli`, confirming account signup, private uploads, sharing, view-only restrictions, instant revocation, audit chain verification, and mobile responsiveness.
