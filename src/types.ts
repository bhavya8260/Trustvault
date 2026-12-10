export type UserRole = 'user' | 'admin';
export type SharePermission = 'view' | 'download';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthStatus {
  hasAdmin: boolean;
  adminClaimAvailable: boolean;
  requiresPasscode: boolean;
}

export interface OwnedDocument {
  id: string;
  owner_id: string;
  title: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_checksum: string;
  created_at: string;
  active_share_count: number;
}

export interface SharedDocument {
  id: string;
  owner_id: string;
  title: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256_checksum: string;
  created_at: string;
  owner_name: string;
  owner_email: string;
  share_id: string;
  permission: SharePermission;
  granted_at: string;
}

export interface DocumentDetailResponse {
  document: {
    id: string;
    owner_id: string;
    owner_name: string;
    owner_email: string;
    title: string;
    original_filename: string;
    mime_type: string;
    size_bytes: number;
    sha256_checksum: string;
    created_at: string;
    preview_kind: 'pdf' | 'image' | 'text' | 'binary';
  };
  permission: 'owner' | 'admin' | 'download' | 'view';
  canDownload: boolean;
  canManage: boolean;
}

export interface ShareItem {
  id: string;
  document_id: string;
  recipient_user_id: string;
  recipient_name: string;
  recipient_email: string;
  permission: SharePermission;
  granted_at: string;
  revoked_at: string | null;
}

export type AuditAction =
  | 'SIGNUP'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'UPLOAD'
  | 'SHARE'
  | 'REVOKE'
  | 'VIEW'
  | 'DOWNLOAD'
  | 'DELETE'
  | 'ACCESS_DENIED';

export interface AuditEntry {
  seq: number;
  id: string;
  actor_id: string | null;
  actor_email: string;
  action: AuditAction;
  document_id: string | null;
  document_title: string | null;
  target_user_id: string | null;
  target_user_email: string | null;
  permission_level: string | null;
  outcome: 'ALLOW' | 'DENY';
  ip_address: string | null;
  details_json: string;
  created_at: string;
  prev_hash: string;
  entry_hash: string;
}

export interface ChainVerification {
  valid: boolean;
  totalEntries: number;
  headHash: string;
  brokenAtSeq: number | null;
  reason: string | null;
}

export type WorkspaceTab = 'owned' | 'shared' | 'audit' | 'guarantees';
