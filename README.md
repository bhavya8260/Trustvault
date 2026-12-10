# TrustVault

**TrustVault** is a secure document-sharing system where unauthorized users cannot reach private documents, permission levels are enforced strictly on the server, access revocation takes effect immediately across every path, and every security-relevant event is recorded in a tamper-evident, append-only audit trail.

## Core Security Guarantees (G1–G5)

- **G1 — No unauthorized access, ever**: Every document endpoint verifies a server-side session in SQLite and runs `evaluateDocumentAccess()` (`server/security/authz.ts`). Uploaded files are stored outside static web routes under random UUID storage keys with strict path confinement (`resolveSafeVaultPath()`).
- **G2 — Immediate revocation**: Revoking a share atomically marks `revoked_at`, clears `share_token_hash`, and records a `REVOKE` audit entry. Direct links, API document IDs, and previously issued share tokens return `403 Forbidden` on the very next request, with `Cache-Control: no-store` on all document responses.
- **G3 — Server-enforced permission levels**: `view` recipients can open `/api/documents/:id/view` (with XSS-safe MIME mapping and sandbox CSP) while `/api/documents/:id/download` and token download links return `403 Forbidden` on the server.
- **G4 — Owner-only controls**: Sharing, changing permission levels, revoking access, deleting documents, and viewing document audit logs are restricted on the server to the document owner (or workspace administrator).
- **G5 — Tamper-evident append-only audit trail**: Every `SIGNUP`, `LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `UPLOAD`, `SHARE`, `REVOKE`, `VIEW`, `DOWNLOAD`, `DELETE`, and `ACCESS_DENIED` event writes one contiguous, SHA-256 hash-chained entry to `audit_logs`. SQLite `BEFORE UPDATE` / `BEFORE DELETE` triggers and HTTP `405` handlers forbid edits or deletion. `GET /api/audit/verify` cryptographically validates the entire chain from genesis to head.

## Architecture

- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (`src/`)
- **Backend**: Express + TypeScript (`server.ts`, `server/app.ts`)
- **Database**: File-backed SQLite (`better-sqlite3`, WAL mode, foreign keys) with versioned migrations (`server/db/migrations.ts`)
- **Security Core**:
  - `server/security/crypto.ts` — `scrypt` password hashing, timing-safe comparison, opaque SHA-256 session/share tokens, filename sanitization, path confinement
  - `server/security/authz.ts` — Pure server-side authorization policy engine
  - `server/security/auditHash.ts` — SHA-256 hash-chain builder and full-chain verifier
  - `server/db/auditStore.ts` — Atomic `IMMEDIATE`-transaction append-only audit writer

## Local Setup & Scripts

1. Copy `.env.example` to `.env` and adjust values if desired.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server (Express API + Vite frontend on port `3000`):
   ```bash
   npm run dev
   ```
4. Run automated security unit + HTTP integration test suites:
   ```bash
   npm test
   ```
5. Build for production and start:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

## Documentation Deliverables

- `THREATS.md` — Threat model mapping every attack vector to code controls and automated tests
- `PROMPTS.md` — Dated log of design iterations, flaws caught, and fixes applied
