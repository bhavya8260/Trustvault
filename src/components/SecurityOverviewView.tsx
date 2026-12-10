import React, { useEffect, useState } from 'react';
import { ShieldCheck, RefreshCw } from 'lucide-react';
import { verifyAuditChainApi } from '../lib/api';
import type { AuthUser, ChainVerification } from '../types';

interface SecurityOverviewViewProps {
  user: AuthUser;
  ownedCount: number;
  sharedCount: number;
}

const GUARANTEES = [
  {
    code: 'G1',
    title: 'No Unauthorized Access, Ever',
    mechanism:
      'Every document metadata, preview, and download endpoint authenticates the server-side session token in SQLite and runs evaluateDocumentAccess(). Files are stored outside static web routes under random UUID storage keys.',
  },
  {
    code: 'G2',
    title: 'Immediate Revocation Across Every Path',
    mechanism:
      'Revoking a share stamps revoked_at and clears share_token_hash in a single transaction. Direct document URLs, API IDs, and previously issued share tokens fail on the next request, with Cache-Control: no-store on every file response.',
  },
  {
    code: 'G3',
    title: 'Server-Enforced Permission Levels',
    mechanism:
      'View-only recipients may open /api/documents/:id/view (with sandboxed Content-Security-Policy and XSS-safe MIME mapping), while /api/documents/:id/download returns 403 Forbidden on the server and records ACCESS_DENIED.',
  },
  {
    code: 'G4',
    title: 'Owner-Only Governance',
    mechanism:
      'Sharing, changing permission levels, revoking access, deleting files, and viewing document audit trails verify document.owner_id === actor.id (or workspace admin role) on every API call.',
  },
  {
    code: 'G5',
    title: 'Complete & Tamper-Evident Audit Trail',
    mechanism:
      'SQLite BEFORE UPDATE and BEFORE DELETE triggers abort any mutation of audit_logs. Each row stores a SHA-256 digest linking its canonical payload to the previous row hash from genesis to head.',
  },
];

export function SecurityOverviewView({ user, ownedCount, sharedCount }: SecurityOverviewViewProps) {
  const [verification, setVerification] = useState<ChainVerification | null>(null);
  const [verifying, setVerifying] = useState(false);

  async function refreshVerification() {
    setVerifying(true);
    try {
      const res = await verifyAuditChainApi();
      setVerification(res);
    } catch {
      setVerification(null);
    } finally {
      setVerifying(false);
    }
  }

  useEffect(() => {
    refreshVerification();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Security Controls</h1>
          <p className="text-sm text-slate-600 mt-1">
            Live server-enforced guarantees protecting documents and audit records in this workspace.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshVerification}
          disabled={verifying}
          className="h-9 px-4 text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} aria-hidden="true" />
          Re-verify Ledger
        </button>
      </div>

      {/* Real Workspace Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Signed-in Principal</p>
          <p className="text-base font-semibold text-slate-900 mt-1 truncate">{user.email}</p>
          <p className="text-xs text-slate-600 mt-1">
            Role: {user.role === 'admin' ? 'Workspace Administrator' : 'Standard User'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Vault Scope</p>
          <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {ownedCount} <span className="text-sm font-sans font-normal text-slate-500">owned</span> · {sharedCount}{' '}
            <span className="text-sm font-sans font-normal text-slate-500">shared</span>
          </p>
          <p className="text-xs text-slate-600 mt-1">Isolated per authenticated session</p>
        </div>

        <div className="bg-white border border-slate-200 p-5">
          <p className="text-xs font-medium text-slate-500">Audit Chain Status</p>
          <p className="text-base font-semibold mt-1 flex items-center gap-1.5 text-emerald-800">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            {verification
              ? verification.valid
                ? `Verified (${verification.totalEntries} entries)`
                : `Tampering at #${verification.brokenAtSeq}`
              : 'Checking…'}
          </p>
          <p className="text-xs font-mono text-slate-500 mt-1 truncate">
            {verification ? `HEAD ${verification.headHash.slice(0, 20)}…` : 'SHA-256 linked'}
          </p>
        </div>
      </div>

      {/* Guarantee Architecture Matrix */}
      <div className="bg-white border border-slate-200 divide-y divide-slate-200">
        {GUARANTEES.map((item) => (
          <div key={item.code} className="p-5 flex flex-col sm:flex-row sm:items-start gap-4">
            <span className="font-mono text-xs font-semibold text-blue-700 w-10 shrink-0 pt-0.5">
              {item.code}
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900">{item.title}</h2>
              <p className="text-sm text-slate-600 mt-1 leading-relaxed">{item.mechanism}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
