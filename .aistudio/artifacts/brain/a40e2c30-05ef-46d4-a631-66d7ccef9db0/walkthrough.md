# Security Summary

**Reviewed Files**: 14  
**Issues Resolved**: 3

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Document Existence Leak | `server/app.ts` | 375 | Denials on existing unshared document IDs returned a different reason string than nonexistent document IDs, allowing signed-in users to probe whether a UUID existed. | Low | Fixed | Returned a uniform `{"error":"Access denied"}` whenever a caller holds no access while keeping detailed reasons in the server-side audit trail. |
| Unmatched API & Document-Audit Routes | `server/app.ts` | 1338 | `PUT`/`PATCH`/`DELETE /api/documents/:id/audit` were not explicitly blocked with `405`, and unmatched `/api/*` paths fell through to the SPA HTML handler. | Medium | Fixed | Added `405 Method Not Allowed` guards on `/api/documents/:id/audit` and a JSON `404` catch-all for unmatched `/api/*` routes. |
| Server Fingerprint Header | `server/app.ts` | 192 | Express sent `X-Powered-By: Express` on every API response. | Low | Fixed | Disabled `x-powered-by` at Express initialization. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Password & Session Security | `server/security/crypto.ts`, `server/app.ts` | Passwords are hashed server-side with `scrypt` and per-user random salts; sessions use 256-bit opaque tokens stored only as SHA-256 hashes in SQLite with immediate server-side revocation on logout and CSRF checks on cookie mutations. |
| Server-Side Authorization (G1–G4) | `server/security/authz.ts`, `server/app.ts` | Every metadata, view, download, share, revoke, delete, and audit route queries SQLite live and enforces owner/permission rules with default-deny and `Cache-Control: no-store`. |
| File Storage & Preview Isolation | `server/security/crypto.ts`, `server/app.ts` | Files are stored outside static web directories under random UUID keys with strict directory boundary checks, sanitized `Content-Disposition` filenames, and `text/plain` + sandbox CSP rendering for active HTML/SVG uploads. |
| Append-Only Audit Ledger (G5) | `server/db/migrations.ts`, `server/db/auditStore.ts`, `server/security/auditHash.ts` | Database triggers block all `UPDATE` and `DELETE` queries on `audit_logs`, HTTP mutation routes return `405`, deleted documents preserve audit history, and SHA-256 hash chaining detects edits, gaps, reordering, and broken links. |
| Dependencies | `package.json`, `bun.lock` | `bun audit` checked 269 packages with 0 known vulnerabilities. |

---

## PoC Verification

### 1. Document UUID Existence Oracle on Unauthorized Lookups

#### Summary
| Field | Value |
|---|---|
| Issue Type | Information Disclosure (Uniform Error Handling) |
| Impact | Low |
| Affected File | `server/app.ts:375` |
| Test Scenario | Signed-in user `mallory.security@test.local` calls `GET /api/documents/<aliceDocId>` and `GET /api/documents/00000000-0000-0000-0000-000000000000` |

#### How It Was Fixed
When `evaluateDocumentAccess()` returns `effectiveRole: 'none'`, the HTTP response now emits a uniform `403` `{"error":"Access denied"}` without revealing whether the document ID exists, while still writing the full internal reason to `audit_logs`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests arrive at `GET /api/documents/:id` (`server/app.ts`) | Authenticated as Mallory |
| 2 | `authorizeDocumentRequest()` runs `evaluateDocumentAccess()` (`server/security/authz.ts`) | Both return `allowed: false, effectiveRole: 'none'` |
| 3 | Response builder at `server/app.ts:376` omits internal reason for `effectiveRole === 'none'` | **Handled Safely** — Both return identical `403 {"error":"Access denied"}` |

#### Conclusion
**Fix Verified** — Authenticated users cannot distinguish existing private document IDs from nonexistent ones via API error messages.

---

### 2. Unmatched `/api/*` Fallthrough and Document-Audit Mutation Guards

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Route Guard / API Fallthrough |
| Impact | Medium |
| Affected File | `server/app.ts:1338` |
| Test Scenario | `DELETE /api/documents/:id/audit` and `GET /api/unknown-route` sent against the live server |

#### How It Was Fixed
Registered `rejectAuditMutation` (`405 Method Not Allowed`) for `PUT`, `PATCH`, and `DELETE` on `/api/documents/:id/audit` and added an `app.all('/api/*', ...)` JSON `404` catch-all before Vite middleware.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `DELETE /api/documents/:id/audit` hits `server/app.ts:1340` | Matched by `rejectAuditMutation` |
| 2 | Returns `405` JSON explaining the audit trail is append-only | **Handled Safely** |
| 3 | `GET /api/unknown-route` hits `app.all('/api/*')` at `server/app.ts:1343` | **Handled Safely** — Returns `404 {"error":"API endpoint not found"}` instead of SPA HTML |

#### Conclusion
**Fix Verified** — All audit mutation paths explicitly return `405`, and no unmatched `/api/*` route falls through to the frontend HTML handler.
