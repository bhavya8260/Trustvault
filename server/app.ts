import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import multer from 'multer';
import path from 'node:path';
import { appendAuditLog, verifyDatabaseAuditChain } from './db/auditStore.ts';
import {
  evaluateDocumentAccess,
  normalizePermission,
  type AuthActor,
  type DocumentAction,
  type DocumentRecord,
  type ShareRecord,
  type UserRole,
} from './security/authz.ts';
import {
  computeRevokedTokenAuditFingerprint,
  extractShareTokenId,
  generateOpaqueToken,
  generateShareToken,
  hashPassword,
  resolveSafeVaultPath,
  sanitizeFilename,
  sha256Hex,
  timingSafeStringEqual,
  verifyPassword,
} from './security/crypto.ts';

const SESSION_COOKIE_NAME = 'tv_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const SAFE_INLINE_BINARY_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const TEXT_PREVIEW_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/xml',
  'text/xml',
  'text/html',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'text/css',
]);

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.json',
  '.log',
  '.yml',
  '.yaml',
  '.xml',
  '.html',
  '.htm',
  '.svg',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.css',
  '.sql',
  '.env',
]);

export const DEFAULT_CORS_ORIGINS = [
  'https://trustvault-pi-cyan.vercel.app',
  'https://trustvault-nbx0.onrender.com',
];

export function normalizeOrigin(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => normalizeOrigin(entry))
    .filter((entry): entry is string => entry !== null);
}

export interface AppConfig {
  db: Database.Database;
  storageDir: string;
  maxUploadBytes?: number;
  adminBootstrapPasscode?: string;
  disableRateLimit?: boolean;
  corsOrigins?: string[];
}

interface AuthedRequest extends Request {
  user?: AuthActor;
  sessionId?: string;
  authViaCookie?: boolean;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim() === 'https';
  }
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000);
  if (isSecureRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`,
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`,
    );
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  if (isSecureRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`,
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    );
  }
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function resolveSafeInlineContentType(mimeType: string, filename: string): {
  contentType: string;
  previewKind: 'pdf' | 'image' | 'text' | 'binary';
} {
  const normalized = (mimeType || 'application/octet-stream').toLowerCase().split(';')[0].trim();
  const ext = path.extname(filename || '').toLowerCase();

  if (normalized === 'application/pdf' || ext === '.pdf') {
    return { contentType: 'application/pdf', previewKind: 'pdf' };
  }
  if (SAFE_INLINE_BINARY_MIMES.has(normalized)) {
    return { contentType: normalized, previewKind: 'image' };
  }
  // Never execute uploaded HTML, SVG, XML, or JavaScript inline — force text/plain!
  if (TEXT_PREVIEW_MIMES.has(normalized) || TEXT_EXTENSIONS.has(ext)) {
    return { contentType: 'text/plain; charset=utf-8', previewKind: 'text' };
  }
  return { contentType: 'application/octet-stream', previewKind: 'binary' };
}

export function createApiApp(config: AppConfig): express.Express {
  const { db, storageDir } = config;
  const maxUploadBytes = config.maxUploadBytes ?? 25 * 1024 * 1024;
  const resolvedStorageDir = path.resolve(storageDir);
  fs.mkdirSync(resolvedStorageDir, { recursive: true });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = new Set<string>(
    [...DEFAULT_CORS_ORIGINS, ...(config.corsOrigins ?? parseCorsOrigins(process.env.CORS_ORIGINS))]
      .map((origin) => normalizeOrigin(origin))
      .filter((origin): origin is string => origin !== null),
  );

  // Security headers on all API responses (without X-Frame-Options so preview iframe works cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

const VERCEL_PREVIEW_ORIGIN_RE = /^https:\/\/trustvault(?:-[a-z0-9-]+)?\.vercel\.app$/i;

function isTrustedOrigin(normalizedOrigin: string | null, allowedOrigins: Set<string>): boolean {
  if (!normalizedOrigin) return false;
  return allowedOrigins.has(normalizedOrigin) || VERCEL_PREVIEW_ORIGIN_RE.test(normalizedOrigin);
}

  // Strict allowlist CORS for split Vercel frontend <-> Render backend deployment
  app.use('/api', (req, res, next) => {
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const normalizedOrigin = rawOrigin ? normalizeOrigin(rawOrigin) : null;
    const isAllowedOrigin = isTrustedOrigin(normalizedOrigin, allowedOrigins);

    if (isAllowedOrigin && normalizedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Type');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method.toUpperCase() === 'OPTIONS') {
      if (rawOrigin && !isAllowedOrigin) {
        res.status(403).json({ error: 'CORS origin not allowed' });
        return;
      }
      res.status(204).end();
      return;
    }

    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Lightweight sliding-window auth rate limiter (prevents credential stuffing)
  const authAttempts = new Map<string, number[]>();
  function checkAuthRateLimit(req: Request, res: Response, next: NextFunction): void {
    if (config.disableRateLimit) {
      next();
      return;
    }
    const ip = getClientIp(req);
    const now = Date.now();
    const windowMs = 60_000;
    const recent = (authAttempts.get(ip) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= 40) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait a minute.' });
      return;
    }
    recent.push(now);
    authAttempts.set(ip, recent);
    next();
  }

  // Extract and validate server-side session on every request
  function attachSession(req: AuthedRequest, _res: Response, next: NextFunction): void {
    const authHeader = req.headers.authorization;
    let rawToken: string | null = null;
    let viaCookie = false;

    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        rawToken = cookies[SESSION_COOKIE_NAME];
        viaCookie = true;
      }
    }

    if (!rawToken) {
      next();
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const row = db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
                u.id, u.email, u.name, u.role
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .get(tokenHash) as
      | {
          session_id: string;
          expires_at: string;
          revoked_at: string | null;
          id: string;
          email: string;
          name: string;
          role: UserRole;
        }
      | undefined;

    if (!row || row.revoked_at !== null || new Date(row.expires_at).getTime() <= Date.now()) {
      next();
      return;
    }

    req.user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
    };
    req.sessionId = row.session_id;
    req.authViaCookie = viaCookie;
    next();
  }

  // CSRF check for cookie-authenticated state-changing endpoints
  function verifyCsrf(req: AuthedRequest, res: Response, next: NextFunction): void {
    const method = req.method.toUpperCase();
    if (!req.authViaCookie || method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }

    if (req.headers['x-requested-with'] === 'TrustVault') {
      next();
      return;
    }

    const origin = req.headers.origin;
    const normalizedOrigin = typeof origin === 'string' ? normalizeOrigin(origin) : null;
    if (isTrustedOrigin(normalizedOrigin, allowedOrigins)) {
      next();
      return;
    }

    const expectedHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    if (origin && expectedHost) {
      try {
        const originHost = new URL(origin).host;
        if (originHost === expectedHost) {
          next();
          return;
        }
      } catch {
        // invalid origin falls through to 403
      }
    }

    res.status(403).json({ error: 'Cross-site request blocked' });
  }

  function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    next();
  }

  app.use('/api', attachSession, verifyCsrf);

  // Configure multer for isolated disk writes with UUID keys (never user filenames on disk!)
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        cb(null, resolvedStorageDir);
      },
      filename: (_req, _file, cb) => {
        cb(null, crypto.randomUUID().replace(/-/g, ''));
      },
    }),
    limits: {
      fileSize: maxUploadBytes,
      files: 1,
    },
  });

  // Helper: fetch document & active share for an actor and enforce server-side access decision
  function authorizeDocumentRequest(
    req: AuthedRequest,
    res: Response,
    documentId: string,
    action: DocumentAction,
  ): { doc: DocumentRecord; share: ShareRecord | null; effectiveRole: string } | null {
    const actor = req.user!;
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId) as DocumentRecord | undefined;

    const share = doc
      ? ((db
          .prepare(
            `SELECT * FROM document_shares
             WHERE document_id = ? AND recipient_user_id = ? AND revoked_at IS NULL
             ORDER BY granted_at DESC LIMIT 1`,
          )
          .get(doc.id, actor.id) as ShareRecord | undefined) ?? null)
      : null;

    const decision = evaluateDocumentAccess({
      actor,
      document: doc ?? null,
      share,
      action,
    });

    if (!decision.allowed || !doc) {
      appendAuditLog(db, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'ACCESS_DENIED',
        documentId: doc ? doc.id : documentId,
        documentTitle: doc ? doc.title : null,
        permissionLevel: decision.effectiveRole !== 'none' ? decision.effectiveRole : null,
        outcome: 'DENY',
        ipAddress: getClientIp(req),
        details: { attemptedAction: action, reason: decision.reason },
      });
      // Avoid leaking document existence via differing error reasons when caller holds no access
      const clientPayload =
        decision.effectiveRole !== 'none'
          ? { error: 'Access denied', reason: decision.reason }
          : { error: 'Access denied' };
      res.status(403).json(clientPayload);
      return null;
    }

    return { doc, share, effectiveRole: decision.effectiveRole };
  }

  // Helper: archive a one-way, non-usable audit reference when a share token is revoked, rotated, or deleted
  function archiveRevokedTokenAuditRef(params: {
    shareId: string;
    tokenId: string | null | undefined;
    shareTokenHash: string | null | undefined;
    documentId: string;
    documentTitle: string;
    recipientUserId: string;
    revokedAt: string;
  }): void {
    if (!params.tokenId || !params.shareTokenHash) {
      return;
    }
    const auditFingerprint = computeRevokedTokenAuditFingerprint(params.shareId, params.shareTokenHash);
    db.prepare(
      `INSERT OR IGNORE INTO revoked_share_token_audit_refs (
        id, token_id, audit_fingerprint, share_id, document_id,
        document_title, recipient_user_id, revoked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      params.tokenId,
      auditFingerprint,
      params.shareId,
      params.documentId,
      params.documentTitle,
      params.recipientUserId,
      params.revokedAt,
    );
  }

  // ==================== HEALTH ====================
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ==================== AUTH ROUTES ====================
  app.get('/api/auth/status', (_req, res) => {
    const adminRow = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get() as {
      count: number;
    };
    const configuredPasscode = (config.adminBootstrapPasscode ?? process.env.ADMIN_BOOTSTRAP_PASSCODE ?? '').trim();
    const hasAdmin = adminRow.count > 0;
    res.json({
      hasAdmin,
      adminClaimAvailable: !hasAdmin || configuredPasscode.length > 0,
      requiresPasscode: configuredPasscode.length > 0,
    });
  });

  app.get('/api/auth/session', (req: AuthedRequest, res) => {
    res.json({ user: req.user ?? null });
  });

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    if (!req.user) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    res.json({ user: req.user });
  });

  app.post('/api/auth/signup', checkAuthRateLimit, async (req: AuthedRequest, res) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const claimAdmin = req.body?.claimAdmin === true;
      const adminPasscode = typeof req.body?.adminPasscode === 'string' ? req.body.adminPasscode : '';

      if (!rawName || rawName.length < 2 || rawName.length > 80) {
        res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
        return;
      }
      if (!isValidEmail(rawEmail)) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (password.length < 8 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const userId = crypto.randomUUID();
      const sessionId = crypto.randomUUID();
      const rawSessionToken = generateOpaqueToken();
      const tokenHash = sha256Hex(rawSessionToken);
      const nowIso = new Date().toISOString();
      const expiresIso = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      const configuredPasscode = (config.adminBootstrapPasscode ?? process.env.ADMIN_BOOTSTRAP_PASSCODE ?? '').trim();

      const result = db.transaction((): { error?: string; status?: number; user?: AuthActor } => {
        const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(rawEmail);
        if (existing) {
          return { error: 'An account with this email already exists.', status: 409 };
        }

        // Never trust a client-supplied role string; only grant admin via atomic bootstrap verification
        let assignedRole: UserRole = 'user';
        if (claimAdmin) {
          if (configuredPasscode.length > 0) {
            if (!timingSafeStringEqual(adminPasscode, configuredPasscode)) {
              return { error: 'Invalid admin bootstrap passcode.', status: 403 };
            }
            assignedRole = 'admin';
          } else {
            const adminCount = (
              db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get() as { count: number }
            ).count;
            if (adminCount > 0) {
              return {
                error: 'An administrator has already been initialized for this workspace.',
                status: 403,
              };
            }
            assignedRole = 'admin';
          }
        }

        db.prepare(
          'INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(userId, rawEmail, rawName, passwordHash, assignedRole, nowIso);

        db.prepare(
          'INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
        ).run(sessionId, userId, tokenHash, nowIso, expiresIso);

        appendAuditLog(db, {
          actorId: userId,
          actorEmail: rawEmail,
          action: 'SIGNUP',
          outcome: 'ALLOW',
          ipAddress: getClientIp(req),
          details: { role: assignedRole },
        });

        return {
          user: {
            id: userId,
            email: rawEmail,
            name: rawName,
            role: assignedRole,
          },
        };
      })();

      if (result.error || !result.user) {
        res.status(result.status ?? 400).json({ error: result.error });
        return;
      }

      setSessionCookie(req, res, rawSessionToken);
      res.status(201).json({ user: result.user, sessionToken: rawSessionToken });
    } catch (err) {
      console.error('Signup error:', err);
      res.status(500).json({ error: 'Unable to create account.' });
    }
  });

  app.post('/api/auth/login', checkAuthRateLimit, async (req: AuthedRequest, res) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!rawEmail || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(rawEmail) as UserRow | undefined;
      if (!userRow) {
        appendAuditLog(db, {
          actorId: null,
          actorEmail: rawEmail,
          action: 'LOGIN_FAILED',
          outcome: 'DENY',
          ipAddress: getClientIp(req),
          details: { reason: 'Unknown account' },
        });
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const passwordValid = await verifyPassword(password, userRow.password_hash);
      if (!passwordValid) {
        appendAuditLog(db, {
          actorId: userRow.id,
          actorEmail: userRow.email,
          action: 'LOGIN_FAILED',
          outcome: 'DENY',
          ipAddress: getClientIp(req),
          details: { reason: 'Invalid password' },
        });
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const sessionId = crypto.randomUUID();
      const rawSessionToken = generateOpaqueToken();
      const tokenHash = sha256Hex(rawSessionToken);
      const nowIso = new Date().toISOString();
      const expiresIso = new Date(Date.now() + SESSION_TTL_MS).toISOString();

      db.transaction(() => {
        db.prepare(
          'INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
        ).run(sessionId, userRow.id, tokenHash, nowIso, expiresIso);

        appendAuditLog(db, {
          actorId: userRow.id,
          actorEmail: userRow.email,
          action: 'LOGIN',
          outcome: 'ALLOW',
          ipAddress: getClientIp(req),
          details: { sessionId },
        });
      })();

      setSessionCookie(req, res, rawSessionToken);
      res.json({
        user: {
          id: userRow.id,
          email: userRow.email,
          name: userRow.name,
          role: userRow.role,
        },
        sessionToken: rawSessionToken,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    const nowIso = new Date().toISOString();
    db.transaction(() => {
      if (req.sessionId) {
        db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(nowIso, req.sessionId);
      }
      appendAuditLog(db, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'LOGOUT',
        outcome: 'ALLOW',
        ipAddress: getClientIp(req),
        details: { sessionId: req.sessionId ?? null },
      });
    })();
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ==================== DOCUMENTS ====================

  // List owned documents + documents actively shared with the signed-in user
  app.get('/api/documents', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.user!.id;

    const owned = db
      .prepare(
        `SELECT d.id, d.owner_id, d.title, d.original_filename, d.mime_type,
                d.size_bytes, d.sha256_checksum, d.created_at,
                (SELECT COUNT(*) FROM document_shares s WHERE s.document_id = d.id AND s.revoked_at IS NULL) AS active_share_count
         FROM documents d
         WHERE d.owner_id = ?
         ORDER BY d.created_at DESC`,
      )
      .all(userId);

    const sharedWithMe = db
      .prepare(
        `SELECT d.id, d.owner_id, d.title, d.original_filename, d.mime_type,
                d.size_bytes, d.sha256_checksum, d.created_at,
                u.name AS owner_name, u.email AS owner_email,
                s.id AS share_id, s.permission, s.granted_at
         FROM document_shares s
         JOIN documents d ON d.id = s.document_id
         JOIN users u ON u.id = d.owner_id
         WHERE s.recipient_user_id = ? AND s.revoked_at IS NULL
         ORDER BY s.granted_at DESC`,
      )
      .all(userId);

    res.json({ owned, sharedWithMe });
  });

  // Upload a new document (private by default — reachable only by owner until shared)
  app.post('/api/documents', requireAuth, (req: AuthedRequest, res) => {
    upload.single('file')(req, res, (uploadErr) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: `File exceeds maximum allowed size (${Math.round(maxUploadBytes / (1024 * 1024))} MB).`,
          });
          return;
        }
        res.status(400).json({ error: 'File upload failed.' });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a file to upload.' });
        return;
      }

      const safeFilename = sanitizeFilename(file.originalname);
      const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const title = (rawTitle || safeFilename).slice(0, 160);
      const storageKey = file.filename;

      try {
        const safePath = resolveSafeVaultPath(resolvedStorageDir, storageKey);
        const fileBuffer = fs.readFileSync(safePath);
        const sha256Checksum = crypto.createHash('sha256').update(fileBuffer).digest('hex');

        const docId = crypto.randomUUID();
        const nowIso = new Date().toISOString();
        const mimeType = file.mimetype || 'application/octet-stream';

        db.transaction(() => {
          db.prepare(
            `INSERT INTO documents (
              id, owner_id, title, original_filename, mime_type,
              size_bytes, storage_key, sha256_checksum, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            docId,
            req.user!.id,
            title,
            safeFilename,
            mimeType,
            file.size,
            storageKey,
            sha256Checksum,
            nowIso,
          );

          db.prepare(
            `INSERT INTO document_ownership_registry (document_id, owner_id, title, created_at)
             VALUES (?, ?, ?, ?)`,
          ).run(docId, req.user!.id, title, nowIso);

          appendAuditLog(db, {
            actorId: req.user!.id,
            actorEmail: req.user!.email,
            action: 'UPLOAD',
            documentId: docId,
            documentTitle: title,
            permissionLevel: 'owner',
            outcome: 'ALLOW',
            ipAddress: getClientIp(req),
            details: {
              filename: safeFilename,
              mimeType,
              sizeBytes: file.size,
              sha256Checksum,
            },
          });
        })();

        res.status(201).json({
          document: {
            id: docId,
            owner_id: req.user!.id,
            title,
            original_filename: safeFilename,
            mime_type: mimeType,
            size_bytes: file.size,
            sha256_checksum: sha256Checksum,
            created_at: nowIso,
            active_share_count: 0,
          },
        });
      } catch (err) {
        // Clean up orphan file if DB insert failed
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore cleanup failure
        }
        console.error('Upload processing error:', err);
        res.status(500).json({ error: 'Unable to store document.' });
      }
    });
  });

  // Get single document metadata (enforces G1, G2)
  app.get('/api/documents/:id', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'metadata');
    if (!auth) return;

    const owner = db
      .prepare('SELECT id, name, email FROM users WHERE id = ?')
      .get(auth.doc.owner_id) as { id: string; name: string; email: string } | undefined;

    const previewInfo = resolveSafeInlineContentType(auth.doc.mime_type, auth.doc.original_filename);

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json({
      document: {
        id: auth.doc.id,
        owner_id: auth.doc.owner_id,
        owner_name: owner?.name ?? 'Unknown',
        owner_email: owner?.email ?? 'unknown',
        title: auth.doc.title,
        original_filename: auth.doc.original_filename,
        mime_type: auth.doc.mime_type,
        size_bytes: auth.doc.size_bytes,
        sha256_checksum: auth.doc.sha256_checksum,
        created_at: auth.doc.created_at,
        preview_kind: previewInfo.previewKind,
      },
      permission: auth.effectiveRole,
      canDownload: auth.effectiveRole === 'owner' || auth.effectiveRole === 'download',
      canManage: auth.effectiveRole === 'owner' || auth.effectiveRole === 'admin',
    });
  });

  // View document content inline (enforces G1, G2, G3, G5 + anti-XSS sandboxing)
  app.get('/api/documents/:id/view', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'view');
    if (!auth) return;

    let filePath: string;
    try {
      filePath = resolveSafeVaultPath(resolvedStorageDir, auth.doc.storage_key);
    } catch {
      res.status(500).json({ error: 'Document storage path invalid.' });
      return;
    }

    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Document file missing from vault storage.' });
      return;
    }

    appendAuditLog(db, {
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'VIEW',
      documentId: auth.doc.id,
      documentTitle: auth.doc.title,
      permissionLevel: auth.effectiveRole,
      outcome: 'ALLOW',
      ipAddress: getClientIp(req),
      details: { via: 'document_id' },
    });

    const { contentType } = resolveSafeInlineContentType(auth.doc.mime_type, auth.doc.original_filename);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeFilename(auth.doc.original_filename)}"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");

    fs.createReadStream(filePath).pipe(res);
  });

  // Download document as attachment (strictly enforces G1, G2, G3 — view-only users get 403!)
  app.get('/api/documents/:id/download', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'download');
    if (!auth) return;

    let filePath: string;
    try {
      filePath = resolveSafeVaultPath(resolvedStorageDir, auth.doc.storage_key);
    } catch {
      res.status(500).json({ error: 'Document storage path invalid.' });
      return;
    }

    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Document file missing from vault storage.' });
      return;
    }

    appendAuditLog(db, {
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'DOWNLOAD',
      documentId: auth.doc.id,
      documentTitle: auth.doc.title,
      permissionLevel: auth.effectiveRole,
      outcome: 'ALLOW',
      ipAddress: getClientIp(req),
      details: { via: 'document_id' },
    });

    const safeName = sanitizeFilename(auth.doc.original_filename);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    fs.createReadStream(filePath).pipe(res);
  });

  // Delete a document (G4: strictly owner or admin; audit trail preserved per G5)
  app.delete('/api/documents/:id', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'delete');
    if (!auth) return;

    const nowIso = new Date().toISOString();
    let filePath: string | null = null;
    try {
      filePath = resolveSafeVaultPath(resolvedStorageDir, auth.doc.storage_key);
    } catch {
      filePath = null;
    }

    db.transaction(() => {
      const activeShares = db
        .prepare(
          `SELECT id, recipient_user_id, token_id, share_token_hash
           FROM document_shares
           WHERE document_id = ? AND revoked_at IS NULL AND token_id IS NOT NULL AND share_token_hash IS NOT NULL`,
        )
        .all(auth.doc.id) as Array<{
        id: string;
        recipient_user_id: string;
        token_id: string;
        share_token_hash: string;
      }>;

      for (const s of activeShares) {
        archiveRevokedTokenAuditRef({
          shareId: s.id,
          tokenId: s.token_id,
          shareTokenHash: s.share_token_hash,
          documentId: auth.doc.id,
          documentTitle: auth.doc.title,
          recipientUserId: s.recipient_user_id,
          revokedAt: nowIso,
        });
      }

      db.prepare('UPDATE document_ownership_registry SET deleted_at = ? WHERE document_id = ?').run(
        nowIso,
        auth.doc.id,
      );
      db.prepare('DELETE FROM documents WHERE id = ?').run(auth.doc.id);
      appendAuditLog(db, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'DELETE',
        documentId: auth.doc.id,
        documentTitle: auth.doc.title,
        permissionLevel: auth.effectiveRole,
        outcome: 'ALLOW',
        ipAddress: getClientIp(req),
        details: { originalFilename: auth.doc.original_filename },
      });
    })();

    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // File already unlinked or inaccessible; DB record is already deleted
      }
    }

    res.json({ ok: true, deletedId: auth.doc.id });
  });

  // ==================== SHARING & REVOCATION ====================

  // List shares for a document (G4: owner or admin only)
  app.get('/api/documents/:id/shares', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'share');
    if (!auth) return;

    const shares = db
      .prepare(
        `SELECT s.id, s.document_id, s.recipient_user_id, s.permission,
                s.granted_at, s.revoked_at,
                u.name AS recipient_name, u.email AS recipient_email
         FROM document_shares s
         JOIN users u ON u.id = s.recipient_user_id
         WHERE s.document_id = ?
         ORDER BY s.revoked_at IS NOT NULL ASC, s.granted_at DESC`,
      )
      .all(auth.doc.id);

    res.json({ shares });
  });

  // Grant or update access to a document (G4: owner or admin only)
  app.post('/api/documents/:id/shares', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'share');
    if (!auth) return;

    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const permission = normalizePermission(req.body?.permission);

    if (!isValidEmail(rawEmail)) {
      res.status(400).json({ error: 'Please enter a valid recipient email address.' });
      return;
    }
    if (!permission) {
      res.status(400).json({ error: 'Permission must be either "view" or "download".' });
      return;
    }

    const recipient = db
      .prepare('SELECT id, name, email FROM users WHERE email = ?')
      .get(rawEmail) as { id: string; name: string; email: string } | undefined;

    if (!recipient) {
      res.status(404).json({ error: 'No TrustVault user found with that email address.' });
      return;
    }
    if (recipient.id === auth.doc.owner_id) {
      res.status(400).json({ error: 'The document owner already has full access.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const { rawToken: rawShareToken, tokenId } = generateShareToken();
    const shareTokenHash = sha256Hex(rawShareToken);

    const shareResult = db.transaction(() => {
      const existingActive = db
        .prepare(
          `SELECT id, permission, token_id, share_token_hash FROM document_shares
           WHERE document_id = ? AND recipient_user_id = ? AND revoked_at IS NULL`,
        )
        .get(auth.doc.id, recipient.id) as
        | { id: string; permission: string; token_id: string | null; share_token_hash: string | null }
        | undefined;

      let shareId: string;
      let updatedExisting = false;

      if (existingActive) {
        shareId = existingActive.id;
        updatedExisting = true;
        archiveRevokedTokenAuditRef({
          shareId,
          tokenId: existingActive.token_id,
          shareTokenHash: existingActive.share_token_hash,
          documentId: auth.doc.id,
          documentTitle: auth.doc.title,
          recipientUserId: recipient.id,
          revokedAt: nowIso,
        });
        db.prepare(
          `UPDATE document_shares
           SET permission = ?, granted_by = ?, granted_at = ?, share_token_hash = ?, token_id = ?
           WHERE id = ?`,
        ).run(permission, req.user!.id, nowIso, shareTokenHash, tokenId, shareId);
      } else {
        shareId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO document_shares (
            id, document_id, recipient_user_id, permission,
            granted_by, granted_at, revoked_at, revoked_by, share_token_hash, token_id
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        ).run(shareId, auth.doc.id, recipient.id, permission, req.user!.id, nowIso, shareTokenHash, tokenId);
      }

      appendAuditLog(db, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'SHARE',
        documentId: auth.doc.id,
        documentTitle: auth.doc.title,
        targetUserId: recipient.id,
        targetUserEmail: recipient.email,
        permissionLevel: permission,
        outcome: 'ALLOW',
        ipAddress: getClientIp(req),
        details: {
          shareId,
          updatedExisting,
          previousPermission: existingActive?.permission ?? null,
        },
      });

      return {
        id: shareId,
        document_id: auth.doc.id,
        recipient_user_id: recipient.id,
        recipient_name: recipient.name,
        recipient_email: recipient.email,
        permission,
        granted_at: nowIso,
        revoked_at: null,
      };
    })();

    res.status(201).json({
      share: shareResult,
      shareToken: rawShareToken,
      directUrl: `/doc/${auth.doc.id}`,
    });
  });

  // Update an active share's permission level (G4: owner or admin only)
  app.patch('/api/documents/:id/shares/:recipientUserId', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'share');
    if (!auth) return;

    const permission = normalizePermission(req.body?.permission);
    if (!permission) {
      res.status(400).json({ error: 'Permission must be either "view" or "download".' });
      return;
    }

    const recipientUserId = String(req.params.recipientUserId);
    const activeShare = db
      .prepare(
        `SELECT s.id, s.permission, u.email AS recipient_email, u.name AS recipient_name
         FROM document_shares s
         JOIN users u ON u.id = s.recipient_user_id
         WHERE s.document_id = ? AND s.recipient_user_id = ? AND s.revoked_at IS NULL`,
      )
      .get(auth.doc.id, recipientUserId) as
      | { id: string; permission: string; recipient_email: string; recipient_name: string }
      | undefined;

    if (!activeShare) {
      res.status(404).json({ error: 'No active share found for this user.' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.transaction(() => {
      db.prepare('UPDATE document_shares SET permission = ?, granted_by = ?, granted_at = ? WHERE id = ?').run(
        permission,
        req.user!.id,
        nowIso,
        activeShare.id,
      );

      appendAuditLog(db, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'SHARE',
        documentId: auth.doc.id,
        documentTitle: auth.doc.title,
        targetUserId: recipientUserId,
        targetUserEmail: activeShare.recipient_email,
        permissionLevel: permission,
        outcome: 'ALLOW',
        ipAddress: getClientIp(req),
        details: {
          shareId: activeShare.id,
          updatedExisting: true,
          previousPermission: activeShare.permission,
        },
      });
    })();

    res.json({
      share: {
        id: activeShare.id,
        document_id: auth.doc.id,
        recipient_user_id: recipientUserId,
        recipient_name: activeShare.recipient_name,
        recipient_email: activeShare.recipient_email,
        permission,
        granted_at: nowIso,
        revoked_at: null,
      },
    });
  });

  // Immediately revoke a recipient's access (G2 + G4)
  app.delete('/api/documents/:id/shares/:recipientUserId', requireAuth, (req: AuthedRequest, res) => {
    const auth = authorizeDocumentRequest(req, res, String(req.params.id), 'revoke');
    if (!auth) return;

    const recipientUserId = String(req.params.recipientUserId);
    const activeShare = db
      .prepare(
        `SELECT s.id, s.permission, s.token_id, s.share_token_hash, u.email AS recipient_email
         FROM document_shares s
         JOIN users u ON u.id = s.recipient_user_id
         WHERE s.document_id = ? AND s.recipient_user_id = ? AND s.revoked_at IS NULL`,
      )
      .get(auth.doc.id, recipientUserId) as
      | {
          id: string;
          permission: string;
          token_id: string | null;
          share_token_hash: string | null;
          recipient_email: string;
        }
      | undefined;

    if (!activeShare) {
      res.status(404).json({ error: 'No active share found to revoke.' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.transaction(() => {
      // Preserve a non-usable audit reference before clearing the usable token hash
      archiveRevokedTokenAuditRef({
        shareId: activeShare.id,
        tokenId: activeShare.token_id,
        shareTokenHash: activeShare.share_token_hash,
        documentId: auth.doc.id,
        documentTitle: auth.doc.title,
        recipientUserId,
        revokedAt: nowIso,
      });

      // Immediately stamp revoked_at and clear share_token_hash/token_id so every access path fails instantaneously
      db.prepare(
        'UPDATE document_shares SET revoked_at = ?, revoked_by = ?, share_token_hash = NULL, token_id = NULL WHERE id = ?',
      ).run(nowIso, req.user!.id, activeShare.id);

      appendAuditLog(db, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'REVOKE',
        documentId: auth.doc.id,
        documentTitle: auth.doc.title,
        targetUserId: recipientUserId,
        targetUserEmail: activeShare.recipient_email,
        permissionLevel: activeShare.permission,
        outcome: 'ALLOW',
        ipAddress: getClientIp(req),
        details: { shareId: activeShare.id },
      });
    })();

    res.json({ ok: true, revokedAt: nowIso });
  });

  // Token-based share access endpoint (proves G2: share tokens ALSO stop working immediately on revoke!)
  app.get('/api/shares/token/:token/:mode', requireAuth, (req: AuthedRequest, res) => {
    const mode = req.params.mode;
    if (mode !== 'view' && mode !== 'download') {
      res.status(400).json({ error: 'Invalid access mode.' });
      return;
    }

    const rawToken = String(req.params.token || '');
    const tokenHash = sha256Hex(rawToken);
    // Authorization strictly considers only active, non-revoked shares with a matching usable token hash
    const share = db
      .prepare('SELECT * FROM document_shares WHERE share_token_hash = ? AND revoked_at IS NULL')
      .get(tokenHash) as ShareRecord | undefined;

    const doc = share
      ? (db.prepare('SELECT * FROM documents WHERE id = ?').get(share.document_id) as DocumentRecord | undefined)
      : undefined;

    const decision = evaluateDocumentAccess({
      actor: req.user!,
      document: doc ?? null,
      share: share ?? null,
      action: mode,
    });

    if (!decision.allowed || !doc || !share) {
      let auditDocId: string | null = doc?.id ?? null;
      let auditDocTitle: string | null = doc?.title ?? null;
      let auditReason = decision.reason;
      let revokedShareId: string | undefined;

      // Audit-only correlation after access has already been refused:
      // verify a one-way revoked-token fingerprint so revoked share-token attempts appear
      // in the owning document's audit trail without storing or restoring usable token hashes.
      if (!auditDocId) {
        const candidateTokenId = extractShareTokenId(rawToken);
        if (candidateTokenId) {
          const revokedRef = db
            .prepare(
              `SELECT audit_fingerprint, share_id, document_id, document_title
               FROM revoked_share_token_audit_refs
               WHERE token_id = ?`,
            )
            .get(candidateTokenId) as
            | {
                audit_fingerprint: string;
                share_id: string;
                document_id: string;
                document_title: string;
              }
            | undefined;

          if (revokedRef) {
            const candidateFingerprint = computeRevokedTokenAuditFingerprint(revokedRef.share_id, tokenHash);
            if (timingSafeStringEqual(candidateFingerprint, revokedRef.audit_fingerprint)) {
              auditDocId = revokedRef.document_id;
              auditDocTitle = revokedRef.document_title;
              auditReason = 'Revoked share token presented';
              revokedShareId = revokedRef.share_id;
            }
          }
        }
      }

      appendAuditLog(db, {
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'ACCESS_DENIED',
        documentId: auditDocId,
        documentTitle: auditDocTitle,
        permissionLevel: decision.effectiveRole !== 'none' ? decision.effectiveRole : null,
        outcome: 'DENY',
        ipAddress: getClientIp(req),
        details: {
          attemptedAction: mode,
          via: 'share_token',
          reason: auditReason,
          ...(revokedShareId ? { shareId: revokedShareId } : {}),
        },
      });
      // Avoid leaking token/revocation existence when caller holds no active access
      const clientPayload =
        decision.effectiveRole !== 'none'
          ? { error: 'Access denied', reason: decision.reason }
          : { error: 'Access denied' };
      res.status(403).json(clientPayload);
      return;
    }

    let filePath: string;
    try {
      filePath = resolveSafeVaultPath(resolvedStorageDir, doc.storage_key);
    } catch {
      res.status(500).json({ error: 'Document storage path invalid.' });
      return;
    }

    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Document file missing from vault storage.' });
      return;
    }

    appendAuditLog(db, {
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: mode === 'download' ? 'DOWNLOAD' : 'VIEW',
      documentId: doc.id,
      documentTitle: doc.title,
      permissionLevel: decision.effectiveRole,
      outcome: 'ALLOW',
      ipAddress: getClientIp(req),
      details: { via: 'share_token', shareId: share.id },
    });

    const safeName = sanitizeFilename(doc.original_filename);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (mode === 'download') {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    } else {
      const { contentType } = resolveSafeInlineContentType(doc.mime_type, doc.original_filename);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }

    fs.createReadStream(filePath).pipe(res);
  });

  // ==================== AUDIT TRAIL (G5) ====================

  // Verify full SHA-256 hash chain integrity
  app.get('/api/audit/verify', requireAuth, (_req: AuthedRequest, res) => {
    const verification = verifyDatabaseAuditChain(db);
    res.json(verification);
  });

  // Read audit log scoped to owner's documents (or all documents for admin)
  app.get('/api/audit', requireAuth, (req: AuthedRequest, res) => {
    const actor = req.user!;
    const actionFilter = typeof req.query.action === 'string' && req.query.action.trim() ? req.query.action.trim() : null;
    const outcomeFilter =
      req.query.outcome === 'ALLOW' || req.query.outcome === 'DENY' ? req.query.outcome : null;
    const documentIdFilter =
      typeof req.query.documentId === 'string' && req.query.documentId.trim() ? req.query.documentId.trim() : null;
    const rawLimit = Number.parseInt(String(req.query.limit ?? '200'), 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 500) : 200;

    // If non-admin requests a specific documentId, enforce G4 ownership check!
    if (documentIdFilter && actor.role !== 'admin') {
      const owned = db
        .prepare(
          'SELECT document_id FROM document_ownership_registry WHERE document_id = ? AND owner_id = ?',
        )
        .get(documentIdFilter, actor.id);
      if (!owned) {
        appendAuditLog(db, {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'ACCESS_DENIED',
          documentId: documentIdFilter,
          outcome: 'DENY',
          ipAddress: getClientIp(req),
          details: { attemptedAction: 'audit', reason: 'Non-owner attempted to read document audit trail' },
        });
        res.status(403).json({ error: 'Access denied' });
        return;
      }
    }

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (actor.role !== 'admin') {
      // Owners see audit logs for all documents they own (current or previously owned/deleted)
      // plus their own account auth events (SIGNUP, LOGIN, LOGIN_FAILED, LOGOUT)
      conditions.push(
        `(a.document_id IN (SELECT document_id FROM document_ownership_registry WHERE owner_id = ?) OR (a.document_id IS NULL AND a.actor_id = ?))`,
      );
      params.push(actor.id, actor.id);
    }

    if (actionFilter) {
      conditions.push('a.action = ?');
      params.push(actionFilter);
    }
    if (outcomeFilter) {
      conditions.push('a.outcome = ?');
      params.push(outcomeFilter);
    }
    if (documentIdFilter) {
      conditions.push('a.document_id = ?');
      params.push(documentIdFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const entries = db
      .prepare(`SELECT a.* FROM audit_logs a ${whereClause} ORDER BY a.seq DESC LIMIT ?`)
      .all(...params);

    res.json({ entries, scope: actor.role === 'admin' ? 'workspace' : 'owner' });
  });

  // Document-specific audit trail endpoint (enforces G4)
  app.get('/api/documents/:id/audit', requireAuth, (req: AuthedRequest, res) => {
    const actor = req.user!;
    const documentId = String(req.params.id);

    const reg = db
      .prepare('SELECT document_id, owner_id, title FROM document_ownership_registry WHERE document_id = ?')
      .get(documentId) as { document_id: string; owner_id: string; title: string } | undefined;

    const isAllowed = actor.role === 'admin' || (reg !== undefined && reg.owner_id === actor.id);
    if (!isAllowed) {
      appendAuditLog(db, {
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'ACCESS_DENIED',
        documentId,
        documentTitle: reg?.title ?? null,
        outcome: 'DENY',
        ipAddress: getClientIp(req),
        details: { attemptedAction: 'audit', reason: 'Only document owner or admin may read audit trail' },
      });
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    const entries = db
      .prepare('SELECT * FROM audit_logs WHERE document_id = ? ORDER BY seq DESC LIMIT 500')
      .all(documentId);

    res.json({ entries });
  });

  // Explicitly refuse any attempt to mutate or delete audit entries via HTTP (G5)
  const rejectAuditMutation = (_req: Request, res: Response) => {
    res.status(405).json({
      error: 'Audit trail is strictly append-only and cannot be edited or deleted.',
    });
  };
  app.put('/api/audit', rejectAuditMutation);
  app.patch('/api/audit', rejectAuditMutation);
  app.delete('/api/audit', rejectAuditMutation);
  app.put('/api/audit/:id', rejectAuditMutation);
  app.patch('/api/audit/:id', rejectAuditMutation);
  app.delete('/api/audit/:id', rejectAuditMutation);
  app.put('/api/documents/:id/audit', rejectAuditMutation);
  app.patch('/api/documents/:id/audit', rejectAuditMutation);
  app.delete('/api/documents/:id/audit', rejectAuditMutation);

  // Prevent unmatched /api/* requests from falling through to SPA HTML fallback
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return app;
}
