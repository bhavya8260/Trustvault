export type UserRole = 'user' | 'admin';
export type SharePermission = 'view' | 'download';
export type DocumentAction = 'metadata' | 'view' | 'download' | 'share' | 'revoke' | 'delete' | 'audit';

export interface AuthActor {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface DocumentRecord {
  id: string;
  owner_id: string;
  title: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  storage_key: string;
  sha256_checksum: string;
  created_at: string;
}

export interface ShareRecord {
  id: string;
  document_id: string;
  recipient_user_id: string;
  permission: SharePermission;
  granted_by: string;
  granted_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  share_token_hash: string | null;
}

export interface AccessDecision {
  allowed: boolean;
  effectiveRole: 'owner' | 'admin' | 'download' | 'view' | 'none';
  reason: string;
}

/**
 * Validates and normalizes a requested share permission level.
 */
export function normalizePermission(input: unknown): SharePermission | null {
  if (input === 'view' || input === 'download') {
    return input;
  }
  return null;
}

/**
 * Pure server-side authorization evaluator enforcing:
 * - G1: No unauthorized access, ever (default deny).
 * - G2: Revoked shares (revoked_at !== null) immediately evaluate to denied.
 * - G3: Permission levels strictly enforced (view cannot download; recipients cannot share/revoke/delete).
 * - G4: Owners (or admins) only for share, revoke, delete, and audit access.
 */
export function evaluateDocumentAccess(params: {
  actor: AuthActor | null;
  document: Pick<DocumentRecord, 'id' | 'owner_id'> | null;
  share: Pick<ShareRecord, 'document_id' | 'recipient_user_id' | 'permission' | 'revoked_at'> | null;
  action: DocumentAction;
}): AccessDecision {
  const { actor, document, share, action } = params;

  // Fail closed when unauthenticated or document missing
  if (!actor || !actor.id) {
    return { allowed: false, effectiveRole: 'none', reason: 'Authentication required' };
  }
  if (!document) {
    return { allowed: false, effectiveRole: 'none', reason: 'Access denied' };
  }

  const isOwner = document.owner_id === actor.id;
  const isAdmin = actor.role === 'admin';

  // Owner has full control over their own document
  if (isOwner) {
    return { allowed: true, effectiveRole: 'owner', reason: 'Document owner' };
  }

  // Admin can manage/revoke/delete/audit any document for governance (G4 / G5)
  // Note: For reading file content, admins still only hold governance rights (audit/revoke/delete/metadata)
  // unless explicitly shared, OR can manage & inspect audit logs.
  if (isAdmin) {
    if (action === 'audit' || action === 'revoke' || action === 'delete' || action === 'share' || action === 'metadata') {
      return { allowed: true, effectiveRole: 'admin', reason: 'Workspace administrator' };
    }
    // Even an admin cannot view/download a private document's contents unless explicitly shared (strict confidentiality!)
    if (!share || share.revoked_at !== null || share.document_id !== document.id || share.recipient_user_id !== actor.id) {
      return {
        allowed: false,
        effectiveRole: 'none',
        reason: 'Confidential document content requires owner or explicit active share',
      };
    }
  }

  // G4: Management & audit operations are strictly owner (or admin) only
  if (action === 'share' || action === 'revoke' || action === 'delete' || action === 'audit') {
    return {
      allowed: false,
      effectiveRole: 'none',
      reason: 'Only the document owner or an administrator can perform this action',
    };
  }

  // G1 & G2: Must have an active, non-revoked share matching BOTH this exact document and this exact actor
  if (!share) {
    return { allowed: false, effectiveRole: 'none', reason: 'Document is not shared with this user' };
  }
  if (share.document_id !== document.id || share.recipient_user_id !== actor.id) {
    return { allowed: false, effectiveRole: 'none', reason: 'Share record does not match actor or document' };
  }
  if (share.revoked_at !== null) {
    return { allowed: false, effectiveRole: 'none', reason: 'Access has been revoked' };
  }

  // G3: Enforce exact permission level
  if (action === 'download') {
    if (share.permission === 'download') {
      return { allowed: true, effectiveRole: 'download', reason: 'Active download permission' };
    }
    return {
      allowed: false,
      effectiveRole: 'view',
      reason: 'Download denied: user only holds view permission',
    };
  }

  if (action === 'view' || action === 'metadata') {
    if (share.permission === 'view' || share.permission === 'download') {
      return { allowed: true, effectiveRole: share.permission, reason: `Active ${share.permission} permission` };
    }
  }

  return { allowed: false, effectiveRole: 'none', reason: 'Access denied' };
}
