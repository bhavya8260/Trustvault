import React, { useEffect, useState } from 'react';
import { Copy, Check, X, UserPlus } from 'lucide-react';
import {
  ApiError,
  fetchDocumentShares,
  formatTimestamp,
  grantDocumentShare,
  resolveAbsoluteApiUrl,
  revokeDocumentShare,
  updateDocumentShare,
} from '../lib/api';
import type { OwnedDocument, ShareItem, SharePermission } from '../types';
import { UiverseButton } from './UiverseButton';

interface ShareModalProps {
  document: OwnedDocument | null;
  onClose: () => void;
  onSharesChanged: () => void;
}

export function ShareModal({ document: doc, onClose, onSharesChanged }: ShareModalProps) {
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [permission, setPermission] = useState<SharePermission>('view');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [latestTokenLink, setLatestTokenLink] = useState<{
    email: string;
    directUrl: string;
    tokenViewUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!doc) {
      setShares([]);
      setRecipientEmail('');
      setPermission('view');
      setError(null);
      setLatestTokenLink(null);
      return;
    }

    setLoading(true);
    setError(null);
    fetchDocumentShares(doc.id)
      .then((res) => setShares(res.shares))
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Unable to load sharing permissions.');
      })
      .finally(() => setLoading(false));
  }, [doc]);

  useEffect(() => {
    if (!doc) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose]);

  if (!doc) return null;

  const activeShares = shares.filter((s) => s.revoked_at === null);
  const revokedShares = shares.filter((s) => s.revoked_at !== null);

  async function handleGrant(e: React.FormEvent) {
    e.preventDefault();
    if (!doc) return;
    const trimmed = recipientEmail.trim();
    if (!trimmed) {
      setError('Enter the email address of a registered TrustVault user.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await grantDocumentShare(doc.id, trimmed, permission);
      setRecipientEmail('');
      setLatestTokenLink({
        email: res.share.recipient_email,
        directUrl: `${window.location.origin}${res.directUrl}`,
        tokenViewUrl: resolveAbsoluteApiUrl(`/api/shares/token/${res.shareToken}/view`),
      });
      const updated = await fetchDocumentShares(doc.id);
      setShares(updated.shares);
      onSharesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to grant access.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePermissionChange(recipientUserId: string, nextPermission: SharePermission) {
    if (!doc) return;
    setError(null);
    setBusyUserId(recipientUserId);
    try {
      await updateDocumentShare(doc.id, recipientUserId, nextPermission);
      const updated = await fetchDocumentShares(doc.id);
      setShares(updated.shares);
      onSharesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update permission.');
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRevoke(recipientUserId: string) {
    if (!doc) return;
    setError(null);
    setBusyUserId(recipientUserId);
    try {
      await revokeDocumentShare(doc.id, recipientUserId);
      setLatestTokenLink(null);
      const updated = await fetchDocumentShares(doc.id);
      setShares(updated.shares);
      onSharesChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to revoke access.');
    } finally {
      setBusyUserId(null);
    }
  }

  function copyText(key: string, value: string) {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  }

  const directDocumentUrl = `${window.location.origin}/doc/${doc.id}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-2xl bg-[#0a171e] border border-[#9cd9dc]/30 rounded-lg shadow-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#d8dcd5]/20">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="text-base font-semibold text-[#f6f1ea] truncate">
              Access Control — {doc.title}
            </h2>
            <p className="text-xs text-[#9bb0b6] font-mono mt-0.5 truncate">
              ID: {doc.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close access control dialog"
            className="p-1.5 text-[#9bb0b6] hover:text-[#f4efe8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9cd9dc] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {error && (
            <div role="alert" className="border border-red-700/60 bg-red-950/70 rounded-md px-3.5 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          {/* Grant access form */}
          <form onSubmit={handleGrant} className="space-y-3">
            <h3 className="text-sm font-semibold text-[#f4efe8]">Grant colleague access</h3>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex-1">
                <label htmlFor="share-recipient-email" className="sr-only">
                  Recipient email address
                </label>
                <input
                  id="share-recipient-email"
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="colleague@company.com"
                  className="w-full h-10 px-3 text-sm bg-[#050f15] border border-[#9cd9dc]/30 rounded-md text-[#f4efe8] placeholder:text-[#7f949b] focus:outline-none focus:ring-2 focus:ring-[#9cd9dc]"
                />
              </div>
              <div>
                <label htmlFor="share-permission-level" className="sr-only">
                  Permission level
                </label>
                <select
                  id="share-permission-level"
                  value={permission}
                  onChange={(e) => setPermission(e.target.value as SharePermission)}
                  className="w-full sm:w-44 h-10 px-3 text-sm bg-[#050f15] border border-[#9cd9dc]/30 rounded-md text-[#f4efe8] focus:outline-none focus:ring-2 focus:ring-[#9cd9dc]"
                >
                  <option value="view">View only</option>
                  <option value="download">View &amp; Download</option>
                </select>
              </div>
              <UiverseButton type="submit" size="sm" variant="primary" disabled={submitting} className="shrink-0">
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {submitting ? 'Granting…' : 'Grant Access'}
              </UiverseButton>
            </div>
            <p className="text-xs text-[#9bb0b6]">
              View-only recipients can preview inline; direct download requests are blocked on the server with 403 Forbidden.
            </p>
          </form>

          {/* Direct link bar */}
          <div className="border-t border-[#d8dcd5]/20 pt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-medium text-[#d2dde1] block">Direct document URL</span>
                <span className="text-xs font-mono text-[#9bb0b6] truncate block">{directDocumentUrl}</span>
              </div>
              <UiverseButton size="sm" onClick={() => copyText('direct', directDocumentUrl)} className="shrink-0">
                {copiedKey === 'direct' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#9cd9dc]" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy link
                  </>
                )}
              </UiverseButton>
            </div>

            {latestTokenLink && (
              <div className="bg-[#071218] border border-[#9cd9dc]/25 rounded-md p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#f4efe8]">
                    Share token issued for {latestTokenLink.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('token', latestTokenLink.tokenViewUrl)}
                    className="text-xs font-medium text-[#9cd9dc] hover:text-white whitespace-nowrap cursor-pointer"
                  >
                    {copiedKey === 'token' ? 'Copied token URL' : 'Copy token URL'}
                  </button>
                </div>
                <p className="text-xs font-mono text-[#c7d3d8] whitespace-nowrap overflow-x-auto py-0.5">
                  {latestTokenLink.tokenViewUrl}
                </p>
                <p className="text-xs text-[#9bb0b6]">
                  Bound to {latestTokenLink.email}&apos;s authenticated session and invalidated immediately upon revocation.
                </p>
              </div>
            )}
          </div>

          {/* Active shares table */}
          <div className="border-t border-[#d8dcd5]/20 pt-4">
            <h3 className="text-sm font-semibold text-[#f4efe8] mb-3">
              Active access ({activeShares.length})
            </h3>

            {loading ? (
              <p className="text-sm text-[#9bb0b6] py-4">Loading permissions…</p>
            ) : activeShares.length === 0 ? (
              <p className="text-sm text-[#9bb0b6] py-3">
                Private — no colleagues currently have access to this document.
              </p>
            ) : (
              <div className="divide-y divide-[#d8dcd5]/15 border border-[#9cd9dc]/25 rounded-md overflow-hidden">
                {activeShares.map((share) => (
                  <div
                    key={share.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-[#0b1922]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#f4efe8] truncate">{share.recipient_name}</p>
                      <p className="text-xs text-[#9bb0b6] truncate">
                        {share.recipient_email} · Granted{' '}
                        <span className="font-mono tabular-nums">{formatTimestamp(share.granted_at)}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <label htmlFor={`perm-${share.id}`} className="sr-only">
                        Permission for {share.recipient_email}
                      </label>
                      <select
                        id={`perm-${share.id}`}
                        value={share.permission}
                        disabled={busyUserId === share.recipient_user_id}
                        onChange={(e) =>
                          handlePermissionChange(share.recipient_user_id, e.target.value as SharePermission)
                        }
                        className="h-8 px-2.5 text-xs bg-[#050f15] border border-[#9cd9dc]/30 rounded text-[#f4efe8] focus:outline-none focus:ring-2 focus:ring-[#9cd9dc]"
                      >
                        <option value="view">View only</option>
                        <option value="download">View &amp; Download</option>
                      </select>
                      <UiverseButton
                        size="sm"
                        variant="danger"
                        disabled={busyUserId === share.recipient_user_id}
                        onClick={() => handleRevoke(share.recipient_user_id)}
                        aria-label={`Revoke access for ${share.recipient_email}`}
                      >
                        Revoke
                      </UiverseButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Revocation history */}
          {revokedShares.length > 0 && (
            <div className="border-t border-[#d8dcd5]/20 pt-4">
              <h3 className="text-xs font-semibold text-[#b7c5ca] mb-2">
                Revoked history ({revokedShares.length})
              </h3>
              <div className="divide-y divide-[#d8dcd5]/10 border border-[#9cd9dc]/20 rounded-md bg-[#071218]">
                {revokedShares.map((share) => (
                  <div key={share.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-[#d2dde1]">{share.recipient_email}</span>
                      <span className="text-[#9bb0b6]"> · Previously {share.permission}</span>
                    </div>
                    <span className="font-mono tabular-nums text-red-300 whitespace-nowrap shrink-0">
                      Revoked {share.revoked_at ? formatTimestamp(share.revoked_at) : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
