import crypto from 'node:crypto';
import path from 'node:path';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;

/**
 * Hashes a plaintext password using scrypt with a 16-byte cryptographic random salt.
 * Stored format: scrypt$<saltHex>$<derivedKeyHex>
 */
export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_COST, r: SCRYPT_BLOCK_SIZE, p: SCRYPT_PARALLELIZATION },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(`scrypt$${salt.toString('hex')}$${derivedKey.toString('hex')}`);
      },
    );
  });
}

/**
 * Verifies a plaintext password against a stored scrypt hash using constant-time comparison.
 */
export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') {
      resolve(false);
      return;
    }
    const saltHex = parts[1];
    const expectedHex = parts[2];
    if (!saltHex || !expectedHex) {
      resolve(false);
      return;
    }

    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(expectedHex, 'hex');

    crypto.scrypt(
      password,
      salt,
      expected.length,
      { N: SCRYPT_COST, r: SCRYPT_BLOCK_SIZE, p: SCRYPT_PARALLELIZATION },
      (err, derivedKey) => {
        if (err || derivedKey.length !== expected.length) {
          resolve(false);
          return;
        }
        resolve(crypto.timingSafeEqual(derivedKey, expected));
      },
    );
  });
}

/**
 * Generates a 256-bit opaque session or share token (base64url encoded).
 */
export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Generates a share token composed of an independent random non-secret lookup ID
 * and a 256-bit secret segment (`<tokenId>.<secret>`).
 * The lookup ID carries no document or user metadata and is never used for authorization.
 */
export function generateShareToken(): { rawToken: string; tokenId: string } {
  const tokenId = crypto.randomBytes(12).toString('base64url');
  const secret = crypto.randomBytes(32).toString('base64url');
  return {
    rawToken: `${tokenId}.${secret}`,
    tokenId,
  };
}

/**
 * Extracts the non-secret token lookup ID from a formatted share token (`<tokenId>.<secret>`).
 * Returns null if the token does not match the expected structure.
 */
export function extractShareTokenId(rawToken: string): string | null {
  const parts = rawToken.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [tokenId, secret] = parts;
  if (!/^[A-Za-z0-9_-]{12,32}$/.test(tokenId)) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(secret)) {
    return null;
  }
  return tokenId;
}

/**
 * Computes a SHA-256 hex digest for storing session/share tokens without persisting raw secrets.
 */
export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Computes a one-way, domain-separated audit fingerprint for a revoked share token.
 * Derived from the share ID and former token hash so it cannot be inverted back into
 * the usable share_token_hash and is never accepted by authorization queries.
 */
export function computeRevokedTokenAuditFingerprint(shareId: string, tokenHash: string): string {
  return sha256Hex(`trustvault:revoked-share-audit:v1:${shareId}:${tokenHash}`);
}

/**
 * Constant-time string comparison for passcodes/secrets.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Still run timingSafeEqual on equal-length dummy buffers to avoid length timing leaks
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Sanitizes an untrusted original filename for safe Content-Disposition headers and display.
 * Strips directory segments, null bytes, control chars, quotes, and header injection characters.
 */
export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'document');
  const cleaned = base
    .replace(/[\x00-\x1f\x7f"\\;]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'document';
  }
  return cleaned.slice(0, 180);
}

/**
 * Resolves a storage key strictly inside the configured vault base directory.
 * Blocks path traversal, null bytes, and directory escapes using a trailing path.sep boundary check.
 */
export function resolveSafeVaultPath(baseDir: string, storageKey: string): string {
  if (!storageKey || storageKey.includes('\0') || storageKey.includes('/') || storageKey.includes('\\')) {
    throw new Error('Invalid storage key');
  }
  // Storage keys must strictly match UUID/alphanumeric vault identifiers
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(storageKey)) {
    throw new Error('Storage key format rejected');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, storageKey);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal attempt blocked');
  }
  return resolvedTarget;
}
