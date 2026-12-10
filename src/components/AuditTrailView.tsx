import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck, ShieldAlert, Search, X } from 'lucide-react';
import { ApiError, fetchAuditTrail, formatTimestamp, verifyAuditChainApi } from '../lib/api';
import type { AuditEntry, ChainVerification } from '../types';

interface AuditTrailViewProps {
  documentFilterId: string | null;
  documentFilterTitle: string | null;
  onClearDocumentFilter: () => void;
  refreshSignal: number;
}

type CategoryFilter = 'all' | 'files' | 'sharing' | 'access' | 'denied';

const ACTION_LABELS: Record<string, string> = {
  SIGNUP: 'Account Created',
  LOGIN: 'Sign In',
  LOGIN_FAILED: 'Failed Sign In',
  LOGOUT: 'Sign Out',
  UPLOAD: 'Document Upload',
  SHARE: 'Access Granted',
  REVOKE: 'Access Revoked',
  VIEW: 'Document Viewed',
  DOWNLOAD: 'Document Downloaded',
  DELETE: 'Document Deleted',
  ACCESS_DENIED: 'Access Refused',
};

function summarizeDetails(entry: AuditEntry): string {
  const parts: string[] = [];
  if (entry.target_user_email) {
    parts.push(`Target: ${entry.target_user_email}`);
  }
  if (entry.permission_level) {
    parts.push(`Level: ${entry.permission_level}`);
  }
  try {
    const parsed = JSON.parse(entry.details_json) as Record<string, unknown>;
    if (typeof parsed.reason === 'string' && parsed.reason) {
      parts.push(parsed.reason);
    } else if (parsed.updatedExisting === true && typeof parsed.previousPermission === 'string') {
      parts.push(`Updated from ${parsed.previousPermission}`);
    } else if (typeof parsed.via === 'string' && parsed.via === 'share_token') {
      parts.push('Via share token');
    }
  } catch {
    // ignore malformed details
  }
  return parts.join(' · ') || '—';
}

export function AuditTrailView({
  documentFilterId,
  documentFilterTitle,
  onClearDocumentFilter,
  refreshSignal,
}: AuditTrailViewProps) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [scope, setScope] = useState<'owner' | 'workspace'>('owner');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [verification, setVerification] = useState<ChainVerification | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [inspectedEntry, setInspectedEntry] = useState<AuditEntry | null>(null);

  async function loadAudit() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAuditTrail({
        documentId: documentFilterId ?? undefined,
        limit: 300,
      });
      setEntries(res.entries);
      setScope(res.scope);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load audit trail.');
    } finally {
      setLoading(false);
    }
  }

  async function runVerification() {
    setVerifying(true);
    try {
      const result = await verifyAuditChainApi();
      setVerification(result);
    } catch {
      setVerification(null);
    } finally {
      setVerifying(false);
    }
  }

  useEffect(() => {
    loadAudit();
    runVerification();
  }, [documentFilterId, refreshSignal]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (category === 'files' && entry.action !== 'UPLOAD' && entry.action !== 'DELETE') return false;
      if (category === 'sharing' && entry.action !== 'SHARE' && entry.action !== 'REVOKE') return false;
      if (category === 'access' && entry.action !== 'VIEW' && entry.action !== 'DOWNLOAD') return false;
      if (category === 'denied' && entry.outcome !== 'DENY') return false;

      if (!q) return true;
      const haystack = [
        entry.actor_email,
        entry.action,
        ACTION_LABELS[entry.action] || '',
        entry.document_title || '',
        entry.document_id || '',
        entry.target_user_email || '',
        entry.entry_hash,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [entries, category, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header & Verification Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Audit Trail</h1>
          <p className="text-sm text-slate-600 mt-1">
            {scope === 'workspace'
              ? 'Workspace-wide append-only security ledger across all users and documents.'
              : 'Append-only security ledger covering all documents you own and your account activity.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              loadAudit();
              runVerification();
            }}
            disabled={loading || verifying}
            className="h-9 px-3.5 text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            onClick={runVerification}
            disabled={verifying}
            className="h-9 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            {verifying ? 'Verifying Chain…' : 'Verify Hash Chain'}
          </button>
        </div>
      </div>

      {/* Cryptographic Chain Integrity Summary */}
      {verification && (
        <div
          className={`border px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            verification.valid
              ? 'bg-white border-slate-200'
              : 'bg-red-50 border-red-300'
          }`}
          data-testid="audit-chain-status"
        >
          <div className="flex items-start sm:items-center gap-3">
            {verification.valid ? (
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            )}
            <div className="text-sm">
              <span className={verification.valid ? 'font-semibold text-emerald-800' : 'font-semibold text-red-800'}>
                {verification.valid ? 'Hash Chain Verified' : 'Integrity Mismatch Detected'}
              </span>
              <span className="text-slate-600 ml-2">
                {verification.valid ? (
                  <>
                    <span className="font-mono tabular-nums">{verification.totalEntries}</span> append-only entries ·
                    Zero sequence gaps · Triggers forbid edits and deletions
                  </>
                ) : (
                  verification.reason
                )}
              </span>
            </div>
          </div>
          <div className="text-xs font-mono text-slate-500 truncate max-w-xs sm:text-right">
            HEAD: {verification.headHash.slice(0, 16)}…
          </div>
        </div>
      )}

      {/* Active Document Filter notice */}
      {documentFilterId && (
        <div className="bg-white border border-slate-200 px-4 py-2.5 flex items-center justify-between gap-3 text-sm">
          <div className="text-slate-700 truncate">
            Filtered to document:{' '}
            <span className="font-semibold text-slate-900">{documentFilterTitle || documentFilterId}</span>
          </div>
          <button
            type="button"
            onClick={onClearDocumentFilter}
            className="text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Show all entries
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-md overflow-x-auto max-w-full"
          role="group"
          aria-label="Filter audit events by category"
        >
          {(
            [
              ['all', 'All Events'],
              ['files', 'Uploads & Deletes'],
              ['sharing', 'Shares & Revocations'],
              ['access', 'Views & Downloads'],
              ['denied', 'Denied'],
            ] as Array<[CategoryFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategory(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                category === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="audit-search-input" className="sr-only">
            Search audit trail
          </label>
          <input
            id="audit-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search actor, document, hash…"
            className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Audit Ledger Table */}
      <div className="bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-3 whitespace-nowrap">Seq</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Timestamp (UTC)</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Actor</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Event &amp; Details</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Document</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Outcome</th>
              <th className="py-2.5 px-3 whitespace-nowrap text-right">Entry Hash</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                  Loading append-only audit trail…
                </td>
              </tr>
            ) : filteredEntries.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                  No audit events match the current filter.
                </td>
              </tr>
            ) : (
              filteredEntries.map((entry) => {
                const detailLine = summarizeDetails(entry);
                return (
                  <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      #{entry.seq}
                    </td>
                    <td
                      className="py-2.5 px-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap"
                      title={formatTimestamp(entry.created_at)}
                    >
                      {formatTimestamp(entry.created_at).replace(' UTC', '')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-900 whitespace-nowrap max-w-[180px] truncate">
                      {entry.actor_email}
                    </td>
                    <td className="py-2.5 px-3 max-w-[260px]">
                      <div className="font-medium text-slate-900 leading-snug">
                        {ACTION_LABELS[entry.action] || entry.action}
                      </div>
                      {detailLine !== '—' && (
                        <div className="text-xs text-slate-500 truncate mt-0.5">{detailLine}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-[190px] truncate">
                      {entry.document_title || (entry.document_id ? entry.document_id.slice(0, 12) : '—')}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          entry.outcome === 'DENY' ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {entry.outcome === 'DENY' ? 'Denied' : 'Allowed'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setInspectedEntry(inspectedEntry?.id === entry.id ? null : entry)}
                        aria-label={`Inspect hash for audit sequence ${entry.seq}`}
                        className="font-mono text-xs text-blue-700 hover:underline underline-offset-2"
                      >
                        {entry.entry_hash.slice(0, 10)}…
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Hash chain entry inspector */}
      {inspectedEntry && (
        <div className="bg-white border border-slate-200 p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Audit Entry #{inspectedEntry.seq} Cryptographic Proof
            </h2>
            <button
              type="button"
              onClick={() => setInspectedEntry(null)}
              aria-label="Close cryptographic proof panel"
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono text-slate-700">
            <div>
              <span className="text-slate-500 block font-sans mb-0.5">Entry Hash (SHA-256)</span>
              <span className="break-all text-slate-900">{inspectedEntry.entry_hash}</span>
            </div>
            <div>
              <span className="text-slate-500 block font-sans mb-0.5">Previous Hash Link</span>
              <span className="break-all text-slate-900">{inspectedEntry.prev_hash}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
