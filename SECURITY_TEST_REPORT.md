# TrustVault Security & Backend Integration Test Report

**Test Date:** 2026-12-10 UTC  
**Scope:** End-to-end architecture inspection, live Express backend verification, SQLite persistence verification, existing automated test suite execution, and isolated multi-user security verification covering Guarantees **G1–G5**.  
**Data Isolation:** All interactive security tests (Phases 4–9) executed against an isolated temporary SQLite database and isolated temporary file storage directory. The workspace's existing `data/trustvault.db` and `data/vault_files/` were preserved untouched.

---

## 1. Backend Startup Result

- **Entry Point:** `server.ts` (invoked by `npm run dev` via `tsx server.ts`; managed on port `3000` by the platform runtime).
- **Status:** **PASS** — Express starts cleanly on `0.0.0.0:3000`, opens SQLite (`better-sqlite3`, WAL mode, foreign keys enabled), applies versioned migrations `001`–`003`, mounts all `/api/*` endpoints from `server/app.ts`, and attaches Vite SPA middleware for frontend delivery.

---

## 2. Backend Health & Unauthenticated Access Responses

All requests executed live against `http://localhost:3000`:

| Test ID | API Endpoint | HTTP Method | Test Account | Expected Result | Actual Result | Result |
|---|---|---|---|---|---|---|
| H-01 | `/api/health` | `GET` | Unauthenticated | `200 OK` `{"ok":true}`, no `X-Powered-By` | `200 OK` `{"ok":true}`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, no `X-Powered-By` | **PASS** |
| H-02 | `/api/auth/status` | `GET` | Unauthenticated | `200 OK` with bootstrap status JSON | `200 OK` `{"hasAdmin":false,"adminClaimAvailable":true,"requiresPasscode":false}` | **PASS** |
| H-03 | `/api/auth/session` | `GET` | Unauthenticated | `200 OK` `{"user":null}` | `200 OK` `{"user":null}` | **PASS** |
| H-04 | `/api/documents` | `GET` | Unauthenticated | `401 Unauthorized` | `401 Unauthorized` `{"error":"Authentication required"}` | **PASS** |
| H-05 | `/api/audit` | `GET` | Unauthenticated | `401 Unauthorized` | `401 Unauthorized` `{"error":"Authentication required"}` | **PASS** |
| H-06 | `/api/unknown-route` | `GET` | Unauthenticated | `404 Not Found` JSON (no SPA HTML fallback) | `404 Not Found` `{"error":"API endpoint not found"}` (after fix; previously returned `200 text/html`) | **PASS** |
| H-07 | `/api/documents/test-doc-id/audit` | `DELETE` | Unauthenticated | `405 Method Not Allowed` JSON | `405 Method Not Allowed` `{"error":"Audit trail is strictly append-only and cannot be edited or deleted."}` (after fix; previously `404`) | **PASS** |

---

## 3. Frontend-to-Backend Integration Findings

- **Frontend Entry Point:** `index.html` → `src/main.tsx` → `src/App.tsx`.
- **Backend Entry Point:** `server.ts` → `server/app.ts`.
- **API Client Wiring (`src/lib/api.ts`):** Every frontend feature calls real Express `/api/*` routes using `fetch` with `credentials: 'include'`, CSRF header `X-Requested-With: TrustVault`, and an optional in-memory `Authorization: Bearer <token>` (never stored in `localStorage` or `sessionStorage`):
  - Auth: `GET /api/auth/status`, `GET /api/auth/session`, `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`
  - Documents: `GET /api/documents`, `POST /api/documents` (multipart `FormData`), `GET /api/documents/:id`, `GET /api/documents/:id/view` (`cache: 'no-store'`), `GET /api/documents/:id/download` (`cache: 'no-store'`), `DELETE /api/documents/:id`
  - Sharing & Revocation: `GET /api/documents/:id/shares`, `POST /api/documents/:id/shares`, `PATCH /api/documents/:id/shares/:recipientUserId`, `DELETE /api/documents/:id/shares/:recipientUserId`
  - Audit Trail: `GET /api/audit`, `GET /api/audit/verify`
- **Mock Data Check:** **None found.** Zero hardcoded mock documents, users, shares, or audit entries exist in `src/`.

---

## 4. Database Connection Findings

- **Engine:** Real file-backed SQLite via `better-sqlite3` (`data/trustvault.db`, WAL journal mode, `foreign_keys = ON`, `busy_timeout = 5000`).
- **Migrations (`server/db/migrations.ts`):** Versioned and tracked in `schema_migrations`:
  1. `001_initial_vault_schema`: `users`, `sessions`, `documents`, `document_shares`
  2. `002_append_only_audit_trail`: `audit_logs` + `prevent_audit_logs_update` and `prevent_audit_logs_delete` triggers
  3. `003_document_ownership_audit_index`: `document_ownership_registry` (preserves owner-to-document audit mapping even after document deletion)
- **File Storage:** Uploaded binaries are stored in `VAULT_STORAGE_DIR` (`data/vault_files/`) under 32-char random hex UUID keys outside any `express.static` or Vite public directory, protected by `resolveSafeVaultPath()`.

---

## 5. Existing Test-Suite, Build, Lint & Dependency Audit Results

| Command | Result | Details |
|---|---|---|
| `npm test` | **PASS** (8/8 tests) | `server/security/authz.test.ts` (7 tests) + `server/integration.test.ts` (1 comprehensive E2E suite); 0 failures |
| `npm run build` | **PASS** | Vite production bundle built (`dist/index.html`, CSS, JS) in ~409ms |
| `npm run lint` | **PASS** | `tsc --noEmit` completed with 0 TypeScript errors |
| `bun audit` | **PASS** | `No vulnerabilities found (checked 269 packages)` |

---

## 6. Isolated Test Account Setup (Phase 4) & G1 Results — Unauthorized Access

Isolated accounts created via real `POST /api/auth/signup` and verified via `POST /api/auth/login`:
- `alice.security@test.local`
- `bob.security@test.local`
- `mallory.security@test.local`

| Test ID | API Endpoint | HTTP Method | Test Account | Expected Result | Actual Result | Result |
|---|---|---|---|---|---|---|
| P4-01 | `/api/auth/signup` | `POST` | `alice.security@test.local` | `201 Created`, `role="user"` (ignores submitted `role:"admin"`) | `201`, `role="user"` | **PASS** |
| P4-02 | `/api/auth/signup` | `POST` | `bob.security@test.local` | `201 Created`, `role="user"` | `201`, `role="user"` | **PASS** |
| P4-03 | `/api/auth/signup` | `POST` | `mallory.security@test.local` | `201 Created`, `role="user"` (ignores submitted `role:"admin"`) | `201`, `role="user"` | **PASS** |
| P4-04 | `/api/auth/login` | `POST` | `alice.security@test.local` | `401 Unauthorized` on wrong password | `401 Unauthorized` | **PASS** |
| P4-05 | `/api/auth/login` | `POST` | `alice.security@test.local` | `200 OK` with opaque session token | `200 OK`, `sessionToken` issued | **PASS** |
| G1-01 | `/api/documents` | `POST` | `alice.security@test.local` | `201 Created`, private by default (`active_share_count=0`) | `201`, `active_share_count=0` | **PASS** |
| G1-02 | `/api/documents/:aliceId` | `GET` | `bob.security@test.local` | `403 Forbidden`, no metadata/content leak | `403` `{"error":"Access denied"}` | **PASS** |
| G1-03 | `/api/documents/:aliceId/view` | `GET` | `bob.security@test.local` | `403 Forbidden`, no content leak | `403` `{"error":"Access denied"}` | **PASS** |
| G1-04 | `/api/documents/:aliceId/download` | `GET` | `bob.security@test.local` | `403 Forbidden`, no content leak | `403` `{"error":"Access denied"}` | **PASS** |
| G1-05 | `/api/documents/:aliceId` | `GET` | `mallory.security@test.local` | `403 Forbidden`, no metadata/content leak | `403` `{"error":"Access denied"}` | **PASS** |
| G1-06 | `/api/documents/:aliceId/view` | `GET` | `mallory.security@test.local` | `403 Forbidden`, no content leak | `403` `{"error":"Access denied"}` | **PASS** |
| G1-07 | `/api/documents/:aliceId/download` | `GET` | `mallory.security@test.local` | `403 Forbidden`, no content leak | `403` `{"error":"Access denied"}` | **PASS** |
| G1-08 | `/api/documents/:aliceId` | `GET` | Unauthenticated | `401 Unauthorized`, no leak | `401 Unauthorized` | **PASS** |
| G1-09 | `/api/documents/:aliceId/view` | `GET` | Unauthenticated | `401 Unauthorized`, no leak | `401 Unauthorized` | **PASS** |
| G1-10 | `/api/documents/:aliceId/download` | `GET` | Unauthenticated | `401 Unauthorized`, no leak | `401 Unauthorized` | **PASS** |
| G1-11 | `/api/documents/:swappedId` | `GET` | `bob.security@test.local` | Own doc `200`, swapped Alice ID `403` identical to nonexistent UUID | `own=200`, `swap=403`, uniform body `{"error":"Access denied"}` | **PASS** |

---

## 7. G2 Results — Immediate Revocation

| Test ID | API Endpoint | HTTP Method | Test Account | Expected Result | Actual Result | Result |
|---|---|---|---|---|---|---|
| G2-01 | `/api/documents/:id/shares` | `POST` | `alice.security@test.local` | `201 Created` (`view` permission + share token) | `201`, share token returned | **PASS** |
| G2-02 | `/api/documents/:id/view` | `GET` | `bob.security@test.local` | `200 OK` with content and `Cache-Control: no-store` | `200 OK`, `no-store, no-cache, must-revalidate, private` | **PASS** |
| G2-03 | `/api/shares/token/:token/view` | `GET` | `bob.security@test.local` | `200 OK` with content before revocation | `200 OK`, content matched | **PASS** |
| G2-04 | `/api/documents/:id/shares/:bobId` | `DELETE` | `alice.security@test.local` | `200 OK` revoked immediately | `200 OK` | **PASS** |
| G2-05 | `/api/documents/:id` | `GET` | `bob.security@test.local` | `403 Forbidden` immediately after revocation | `403 Forbidden` | **PASS** |
| G2-06 | `/api/documents/:id/view` | `GET` | `bob.security@test.local` | `403 Forbidden` immediately after revocation | `403 Forbidden` | **PASS** |
| G2-07 | `/api/documents/:id/download` | `GET` | `bob.security@test.local` | `403 Forbidden` immediately after revocation | `403 Forbidden` | **PASS** |
| G2-08 | `/api/shares/token/:oldToken/view` | `GET` | `bob.security@test.local` | `403 Forbidden` immediately after revocation | `403 Forbidden` | **PASS** |
| G2-09 | `/api/shares/token/:oldToken/download` | `GET` | `bob.security@test.local` | `403 Forbidden` immediately after revocation | `403 Forbidden` | **PASS** |
| G2-10 | `/api/documents` | `GET` | `bob.security@test.local` | Revoked document removed from `sharedWithMe` | `listed=false` | **PASS** |

---

## 8. G3 Results — Permission Level Enforcement

| Test ID | API Endpoint | HTTP Method | Test Account | Expected Result | Actual Result | Result |
|---|---|---|---|---|---|---|
| G3-01 | `/api/documents/:id/shares` | `POST` | `alice.security@test.local` | `201 Created` (`view` permission) | `201 Created` | **PASS** |
| G3-02 | `/api/documents/:id/view` | `GET` | `bob.security@test.local` | `200 OK` (inline view permitted) | `200 OK` | **PASS** |
| G3-03 | `/api/documents/:id/download` | `GET` | `bob.security@test.local` | `403 Forbidden` (view cannot download) | `403` `Download denied: user only holds view permission` | **PASS** |
| G3-04 | `/api/shares/token/:token/download` | `GET` | `bob.security@test.local` | `403 Forbidden` (view token cannot download) | `403 Forbidden` | **PASS** |
| G3-05 | `/api/documents/:id/shares/:bobId` | `PATCH` | `alice.security@test.local` | `200 OK`, updated to `download` | `200 OK`, `permission="download"` | **PASS** |
| G3-06 | `/api/documents/:id/download` | `GET` | `bob.security@test.local` | `200 OK` attachment with full content | `200 OK`, `Content-Disposition: attachment`, exact payload match | **PASS** |

---

## 9. G4 Results — Owner-Only Operations

All operations attempted by **Bob** (while holding active `download` permission) and **Mallory** (no share) against Alice's document:

| Test ID | API Endpoint | HTTP Method | Test Account | Expected Result | Actual Result | Result |
|---|---|---|---|---|---|---|
| G4-B1 | `/api/documents/:id/shares` | `POST` | `bob.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-B2 | `/api/documents/:id/shares/:bobId` | `PATCH` | `bob.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-B3 | `/api/documents/:id/shares/:bobId` | `DELETE` | `bob.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-B4 | `/api/documents/:id` | `DELETE` | `bob.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-B5 | `/api/documents/:id/audit` | `GET` | `bob.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-B6 | `/api/audit?documentId=:id` | `GET` | `bob.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-M1 | `/api/documents/:id/shares` | `POST` | `mallory.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-M2 | `/api/documents/:id/shares/:bobId` | `PATCH` | `mallory.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-M3 | `/api/documents/:id/shares/:bobId` | `DELETE` | `mallory.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-M4 | `/api/documents/:id` | `DELETE` | `mallory.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-M5 | `/api/documents/:id/audit` | `GET` | `mallory.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |
| G4-M6 | `/api/audit?documentId=:id` | `GET` | `mallory.security@test.local` | `403 Forbidden` | `403 Forbidden` | **PASS** |

---

## 10. G5 Results — Audit Trail Completeness & Integrity

| Test ID | API Endpoint / Target | HTTP Method / Op | Test Account | Expected Result | Actual Result | Result |
|---|---|---|---|---|---|---|
| G5-01 | `/api/audit` | `GET` | `alice.security@test.local` | 1:1 entries for `SIGNUP`, `LOGIN`, `LOGIN_FAILED`, `UPLOAD`, `SHARE`, `VIEW`, `DOWNLOAD`, `REVOKE`, `ACCESS_DENIED` | Exact counts verified: `SIGNUP:3`, `LOGIN_FAILED:1`, `LOGIN:1`, `UPLOAD:2`, `SHARE:3`, `VIEW:3`, `DOWNLOAD:1`, `REVOKE:1`, `ACCESS_DENIED:27` (42 total) | **PASS** |
| G5-02 | `/api/audit` | `PUT` | `alice.security@test.local` | `405 Method Not Allowed` | `405 Method Not Allowed` JSON | **PASS** |
| G5-03 | `/api/audit` | `PATCH` | `alice.security@test.local` | `405 Method Not Allowed` | `405 Method Not Allowed` JSON | **PASS** |
| G5-04 | `/api/audit` | `DELETE` | `alice.security@test.local` | `405 Method Not Allowed` | `405 Method Not Allowed` JSON | **PASS** |
| G5-05 | `/api/audit/1` | `PUT` | `alice.security@test.local` | `405 Method Not Allowed` | `405 Method Not Allowed` JSON | **PASS** |
| G5-06 | `/api/audit/1` | `PATCH` | `alice.security@test.local` | `405 Method Not Allowed` | `405 Method Not Allowed` JSON | **PASS** |
| G5-07 | `/api/audit/1` | `DELETE` | `alice.security@test.local` | `405 Method Not Allowed` | `405 Method Not Allowed` JSON | **PASS** |
| G5-08 | `/api/documents/:id/audit` | `DELETE` | `alice.security@test.local` | `405 Method Not Allowed` | `405 Method Not Allowed` JSON (after fix; previously `404`) | **PASS** |
| G5-09 | `audit_logs` (SQLite) | `SQL UPDATE` | Direct DB | Blocked by `prevent_audit_logs_update` trigger | Aborted: `Audit logs are append-only and cannot be modified` | **PASS** |
| G5-10 | `audit_logs` (SQLite) | `SQL DELETE` | Direct DB | Blocked by `prevent_audit_logs_delete` trigger | Aborted: `Audit logs are append-only and cannot be deleted` | **PASS** |
| G5-11 | `/api/audit/verify` | `GET` | `alice.security@test.local` | `200 OK`, `valid=true`, `totalEntries=42` | `200 OK`, `valid=true`, `totalEntries=42`, `brokenAtSeq=null` | **PASS** |
| G5-12 | `verifyAuditChain(modified)` | Unit | Verifier | Detects tampered payload at `seq=3` | `valid=false`, `brokenAtSeq=3`, `Tampered payload detected at seq 3` | **PASS** |
| G5-13 | `verifyAuditChain(missing)` | Unit | Verifier | Detects deleted entry gap at `seq=4` | `valid=false`, `brokenAtSeq=4`, `Sequence gap detected: expected seq 3, found 4` | **PASS** |
| G5-14 | `verifyAuditChain(reordered)` | Unit | Verifier | Detects swapped rows (with and without `seq` rewrite) | `valid=false` detected on both row swap and `seq` swap | **PASS** |
| G5-15 | `verifyAuditChain(brokenLink)` | Unit | Verifier | Detects corrupted `prev_hash` at `seq=5` | `valid=false`, `brokenAtSeq=5`, `Hash chain link mismatch at seq 5` | **PASS** |

---

## 11. Discovered Issues & Vulnerabilities (Before Fixes)

Four concrete issues were identified during live testing and static inspection, and all four were fixed and re-verified in the same turn:

1. **Document UUID Existence Oracle in `403` Error Payload (Low-Medium):** `authorizeDocumentRequest()` returned `reason: "Document is not shared with this user"` for existing unshared document IDs vs. `reason: "Access denied"` for nonexistent IDs. An authenticated caller could distinguish valid UUIDs from nonexistent ones.
2. **Missing Explicit `405` Guard on `/api/documents/:id/audit` & Unmatched `/api/*` SPA Fallthrough (Medium):** `DELETE /api/documents/:id/audit` fell through as a `404` instead of explicit `405 Method Not Allowed`, and unmatched `GET /api/*` routes fell through to Vite's SPA middleware returning `200 text/html` instead of `404 application/json`.
3. **Express Fingerprint Header Exposure (Low):** `X-Powered-By: Express` was emitted on all API responses.
4. **Incomplete Unit Regression Coverage for Audit Chain Reordering & Link Breakage (Low):** `server/security/authz.test.ts` verified tampered payloads and missing entries, but did not explicitly assert reordered rows (with or without swapped `seq`) or broken `prev_hash` links.

---

## 12. Files Changed to Fix Issues

1. `server/app.ts`
   - Added `app.disable('x-powered-by')` to suppress the Express fingerprint header.
   - Updated `authorizeDocumentRequest()` to return a uniform `{"error":"Access denied"}` whenever `decision.effectiveRole === 'none'` (retaining full diagnostic `decision.reason` inside server-side `audit_logs` and still providing explicit reason when an authorized `view`-only user attempts `download`).
   - Added `PUT`, `PATCH`, and `DELETE` `405 Method Not Allowed` guards on `/api/documents/:id/audit`.
   - Added `app.all('/api/*', ...)` JSON `404` catch-all so unmatched API routes never fall through to SPA HTML.
2. `server/security/authz.test.ts`
   - Added explicit assertions in the G5 unit test verifying detection of reordered rows, sequence-swapped rows, and corrupted `prev_hash` links.
3. `server/integration.test.ts`
   - Added end-to-end assertions for `DELETE /api/documents/:id/audit` (`405`), nonexistent vs. unshared document UUID body uniformity (`403`), and unmatched `/api/*` JSON `404` responses.

---

## 13. Remaining Risks & Production Considerations

- **Full-Database Rewrite Against Local SHA-256 Chain:** SQLite triggers and SHA-256 hash chaining protect against application-level mutations and casual SQL edits, **not** against an adversary with root/filesystem write access to `trustvault.db` who can drop triggers and recompute the entire hash chain from genesis. Detecting full-database rewrites requires periodically anchoring the `HEAD` hash to an independently trusted external store (e.g., WORM object storage, external signed syslog, or transparency log).
- **First-Run Admin Bootstrap:** When `ADMIN_BOOTSTRAP_PASSCODE` is unset and zero admins exist, the first user to check the admin option during signup claims the workspace administrator role. Before public deployment, either claim the admin account immediately or set a strong `ADMIN_BOOTSTRAP_PASSCODE` in environment secrets.
- **In-Memory Auth Rate Limiting:** The sliding-window rate limiter on `/api/auth/login` and `/api/auth/signup` lives in process memory; multi-instance horizontal scaling would require a shared store (e.g., Redis) or edge rate limiting.
- **Durable Storage for SQLite & Vault Files:** In stateless container deployments (e.g., Cloud Run without a persistent volume), local disk files in `data/` reset across container restarts. Production deployments should mount persistent storage for `DATABASE_PATH` and `VAULT_STORAGE_DIR` (or migrate to managed PostgreSQL + private object storage).
- **Client-Side Screen Capture / Copy on View-Only Previews:** Server-side `view`-only enforcement prevents direct file download APIs, but cannot stop a human user from taking screenshots or copying visible text on their own device.
