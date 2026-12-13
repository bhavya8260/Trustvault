import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldCheck, ShieldAlert, Search, X } from 'lucide-react';
import { ApiError, fetchAuditTrail, formatTimestamp, verifyAuditChainApi } from '../lib/api';
import type { AuditEntry, ChainVerification } from '../types';
import { UiverseButton } from './UiverseButton';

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
          <h1 className="text-2xl font-semibold tracking-tight text-[#f6f1ea]">Audit Trail</h1>
          <p className="text-sm text-[#c7d3d8] mt-1">
            {scope === 'workspace'
              ? 'Workspace-wide append-only security ledger across all users and documents.'
              : 'Append-only security ledger covering all documents you own and your account activity.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <UiverseButton
            size="sm"
            onClick={() => {
              loadAudit();
              runVerification();
            }}
            disabled={loading || verifying}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </UiverseButton>
          <UiverseButton size="sm" variant="primary" onClick={runVerification} disabled={verifying}>
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            {verifying ? 'Verifying Chain…' : 'Verify Hash Chain'}
          </UiverseButton>
        </div>
      </div>

      {/* Cryptographic Chain Integrity Summary */}
      {verification && (
        <div
          className={`border rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            verification.valid
              ? 'bg-[#0b1922] border-[#9cd9dc]/30'
              : 'bg-red-950/70 border-red-700/60'
          }`}
          data-testid="audit-chain-status"
        >
          <div className="flex items-start sm:items-center gap-3">
            {verification.valid ? (
              <ShieldCheck className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-red-300 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            )}
            <div className="text-sm">
              <span className={verification.valid ? 'font-semibold text-emerald-300' : 'font-semibold text-red-200'}>
                {verification.valid ? 'Hash Chain Verified' : 'Integrity Mismatch Detected'}
              </span>
              <span className="text-[#c7d3d8] ml-2">
                {verification.valid ? (
                  <>
                    <span className="font-mono tabular-nums text-[#f4efe8]">{verification.totalEntries}</span> append-only entries ·
                    Zero sequence gaps · Triggers forbid edits and deletions
                  </>
                ) : (
                  verification.reason
                )}
              </span>
            </div>
          </div>
          <div className="text-xs font-mono text-[#9cd9dc] truncate max-w-xs sm:text-right">
            HEAD: {verification.headHash.slice(0, 16)}…
          </div>
        </div>
      )}

      {/* Active Document Filter notice */}
      {documentFilterId && (
        <div className="bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3 text-sm">
          <div className="text-[#c7d3d8] truncate">
            Filtered to document:{' '}
            <span className="font-semibold text-[#f4efe8]">{documentFilterTitle || documentFilterId}</span>
          </div>
          <button
            type="button"
            onClick={onClearDocumentFilter}
            className="text-xs font-medium text-[#9cd9dc] hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Show all entries
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 bg-[#071218] border border-[#9cd9dc]/20 rounded-md overflow-x-auto max-w-full"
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
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === key
                  ? 'bg-[#0f2933] text-[#9cd9dc] border border-[#9cd9dc]/35'
                  : 'text-[#b7c5ca] hover:text-[#f4efe8] border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#9bb0b6] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <label htmlFor="audit-search-input" className="sr-only">
            Search audit trail
          </label>
          <input
            id="audit-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search actor, document, hash…"
            className="w-full h-9 pl-9 pr-3 text-sm bg-[#050f15] border border-[#9cd9dc]/30 rounded-md text-[#f4efe8] placeholder:text-[#7f949b] focus:outline-none focus:ring-2 focus:ring-[#9cd9dc]"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="border border-red-700/60 bg-red-950/70 rounded-lg px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Audit Ledger Table */}
      <div className="bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#d8dcd5]/20 bg-[#071218] text-xs font-semibold text-[#9cd9dc] font-mono uppercase tracking-wider">
              <th className="py-3 px-3 whitespace-nowrap">Seq</th>
              <th className="py-3 px-3 whitespace-nowrap">Timestamp (UTC)</th>
              <th className="py-3 px-3 whitespace-nowrap">Actor</th>
              <th className="py-3 px-3 whitespace-nowrap">Event &amp; Details</th>
              <th className="py-3 px-3 whitespace-nowrap">Document</th>
              <th className="py-3 px-3 whitespace-nowrap">Outcome</th>
              <th className="py-3 px-3 whitespace-nowrap text-right">Entry Hash</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#d8dcd5]/15 text-sm">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 px-4 text-center text-[#9bb0b6]">
                  Loading append-only audit trail…
                </td>
              </tr>
            ) : filteredEntries.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 px-4 text-center text-[#9bb0b6]">
                  No audit events match the current filter.
                </td>
              </tr>
            ) : (
              filteredEntries.map((entry) => {
                const detailLine = summarizeDetails(entry);
                return (
                  <tr key={entry.id} className="hover:bg-[#0f222d] transition-colors">
                    <td className="py-2.5 px-3 font-mono text-xs text-[#9bb0b6] tabular-nums whitespace-nowrap">
                      #{entry.seq}
                    </td>
                    <td
                      className="py-2.5 px-3 font-mono text-xs text-[#c7d3d8] tabular-nums whitespace-nowrap"
                      title={formatTimestamp(entry.created_at)}
                    >
                      {formatTimestamp(entry.created_at).replace(' UTC', '')}
                    </td>
                    <td className="py-2.5 px-3 text-[#f4efe8] whitespace-nowrap max-w-[180px] truncate">
                      {entry.actor_email}
                    </td>
                    <td className="py-2.5 px-3 max-w-[260px]">
                      <div className="font-medium text-[#f4efe8] leading-snug">
                        {ACTION_LABELS[entry.action] || entry.action}
                      </div>
                      {detailLine !== '—' && (
                        <div className="text-xs text-[#9bb0b6] truncate mt-0.5">{detailLine}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[#d2dde1] max-w-[190px] truncate">
                      {entry.document_title || (entry.document_id ? entry.document_id.slice(0, 12) : '—')}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          entry.outcome === 'DENY' ? 'text-red-300' : 'text-emerald-300'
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
                        className="font-mono text-xs text-[#9cd9dc] hover:text-white hover:underline underline-offset-2 cursor-pointer"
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
        <div className="bg-[#0a171e] border border-[#9cd9dc]/30 rounded-lg p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-[#f6f1ea]">
              Audit Entry #{inspectedEntry.seq} Cryptographic Proof
            </h2>
            <button
              type="button"
              onClick={() => setInspectedEntry(null)}
              aria-label="Close cryptographic proof panel"
              className="text-xs font-medium text-[#9cd9dc] hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono text-[#c7d3d8]">
            <div>
              <span className="text-[#9bb0b6] block font-sans mb-0.5">Entry Hash (SHA-256)</span>
              <span className="break-all text-[#9cd9dc]">{inspectedEntry.entry_hash}</span>
            </div>
            <div>
              <span className="text-[#9bb0b6] block font-sans mb-0.5">Previous Hash Link</span>
              <span className="break-all text-[#f4efe8]">{inspectedEntry.prev_hash}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
