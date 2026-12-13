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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h2 id="share-modal-title" className="text-base font-semibold text-slate-900 truncate">
              Access Control — {doc.title}
            </h2>
            <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">
              ID: {doc.id}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close access control dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {error && (
            <div role="alert" className="border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
              {error}
            </div>
          )}

          {/* Grant access form */}
          <form onSubmit={handleGrant} className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Grant colleague access</h3>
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
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                  className="w-full sm:w-44 h-10 px-3 text-sm bg-white border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="view">View only</option>
                  <option value="download">View &amp; Download</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                {submitting ? 'Granting…' : 'Grant Access'}
              </button>
            </div>
            <p className="text-xs text-slate-500">
              View-only recipients can preview inline; direct download requests are blocked on the server with 403 Forbidden.
            </p>
          </form>

          {/* Direct link bar */}
          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs font-medium text-slate-700 block">Direct document URL</span>
                <span className="text-xs font-mono text-slate-500 truncate block">{directDocumentUrl}</span>
              </div>
              <button
                type="button"
                onClick={() => copyText('direct', directDocumentUrl)}
                className="h-8 px-3 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {copiedKey === 'direct' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copy link
                  </>
                )}
              </button>
            </div>

            {latestTokenLink && (
              <div className="bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800">
                    Share token issued for {latestTokenLink.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText('token', latestTokenLink.tokenViewUrl)}
                    className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
                  >
                    {copiedKey === 'token' ? 'Copied token URL' : 'Copy token URL'}
                  </button>
                </div>
                <p className="text-xs font-mono text-slate-600 whitespace-nowrap overflow-x-auto py-0.5">
                  {latestTokenLink.tokenViewUrl}
                </p>
                <p className="text-xs text-slate-500">
                  Bound to {latestTokenLink.email}&apos;s authenticated session and invalidated immediately upon revocation.
                </p>
              </div>
            )}
          </div>

          {/* Active shares table */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Active access ({activeShares.length})
            </h3>

            {loading ? (
              <p className="text-sm text-slate-500 py-4">Loading permissions…</p>
            ) : activeShares.length === 0 ? (
              <p className="text-sm text-slate-500 py-3">
                Private — no colleagues currently have access to this document.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200">
                {activeShares.map((share) => (
                  <div
                    key={share.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{share.recipient_name}</p>
                      <p className="text-xs text-slate-500 truncate">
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
                        className="h-8 px-2.5 text-xs bg-white border border-slate-300 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="view">View only</option>
                        <option value="download">View &amp; Download</option>
                      </select>
                      <button
                        type="button"
                        disabled={busyUserId === share.recipient_user_id}
                        onClick={() => handleRevoke(share.recipient_user_id)}
                        aria-label={`Revoke access for ${share.recipient_email}`}
                        className="h-8 px-3 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        Revoke
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Revocation history */}
          {revokedShares.length > 0 && (
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-xs font-semibold text-slate-600 mb-2">
                Revoked history ({revokedShares.length})
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 bg-slate-50">
                {revokedShares.map((share) => (
                  <div key={share.id} className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-700">{share.recipient_email}</span>
                      <span className="text-slate-500"> · Previously {share.permission}</span>
                    </div>
                    <span className="font-mono tabular-nums text-red-700 whitespace-nowrap shrink-0">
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
