import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  FolderLock,
  Users,
  ScrollText,
  ShieldCheck,
  Upload,
  LogOut,
  Search,
  Eye,
  Download,
  Share2,
  Trash2,
  Menu,
  X,
} from 'lucide-react';
import {
  ApiError,
  deleteDocument,
  downloadDocumentFile,
  fetchCurrentUser,
  fetchDocuments,
  formatBytes,
  formatTimestamp,
  logout,
} from './lib/api';
import type { AuthUser, OwnedDocument, SharedDocument, WorkspaceTab } from './types';
import { LandingPage } from './components/LandingPage';
import { AuthScreen } from './components/AuthScreen';
import { UploadModal } from './components/UploadModal';
import { ShareModal } from './components/ShareModal';
import { DocumentViewerModal } from './components/DocumentViewerModal';
import { AuditTrailView } from './components/AuditTrailView';
import { SecurityOverviewView } from './components/SecurityOverviewView';
import { UiverseButton } from './components/UiverseButton';

type UnauthedRoute = 'landing' | 'login' | 'signup';

function extractDirectDocId(): string | null {
  const match = window.location.pathname.match(/^\/doc\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function resolveUnauthedRoute(): UnauthedRoute {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/login') return 'login';
  if (pathname === '/signup' || pathname === '/register') return 'signup';
  if (pathname.startsWith('/doc/')) return 'login';
  return 'landing';
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [unauthedRoute, setUnauthedRoute] = useState<UnauthedRoute>(() => resolveUnauthedRoute());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('owned');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [ownedDocs, setOwnedDocs] = useState<OwnedDocument[]>([]);
  const [sharedDocs, setSharedDocs] = useState<SharedDocument[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [sharingDoc, setSharingDoc] = useState<OwnedDocument | null>(null);
  const [viewingDocId, setViewingDocId] = useState<string | null>(() => extractDirectDocId());
  const [pendingDocId, setPendingDocId] = useState<string | null>(() => extractDirectDocId());
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<OwnedDocument | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const [auditDocFilter, setAuditDocFilter] = useState<{ id: string; title: string } | null>(null);
  const [auditRefreshSignal, setAuditRefreshSignal] = useState(0);

  const loadDocuments = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setDocsLoading(true);
    }
    setDocsError(null);
    try {
      const res = await fetchDocuments();
      setOwnedDocs(res.owned);
      setSharedDocs(res.sharedWithMe);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      } else {
        setDocsError(err instanceof ApiError ? err.message : 'Unable to load documents.');
      }
    } finally {
      if (!options?.silent) {
        setDocsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchCurrentUser()
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => {
        setAuthLoading(false);
      });
  }, []);

  useEffect(() => {
    function handlePopState() {
      setUnauthedRoute(resolveUnauthedRoute());
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (user) {
      loadDocuments();
      if (pendingDocId) {
        setViewingDocId(pendingDocId);
        setPendingDocId(null);
      }
    }
  }, [user, loadDocuments, pendingDocId]);

  const filteredOwned = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ownedDocs;
    return ownedDocs.filter(
      (doc) =>
        doc.title.toLowerCase().includes(q) ||
        doc.original_filename.toLowerCase().includes(q) ||
        doc.id.toLowerCase().includes(q),
    );
  }, [ownedDocs, searchQuery]);

  const filteredShared = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sharedDocs;
    return sharedDocs.filter(
      (doc) =>
        doc.title.toLowerCase().includes(q) ||
        doc.original_filename.toLowerCase().includes(q) ||
        doc.owner_email.toLowerCase().includes(q),
    );
  }, [sharedDocs, searchQuery]);

  function showNotice(kind: 'info' | 'error', text: string) {
    setActionBanner({ kind, text });
  }

  async function handleLogout() {
    await logout();
    setUser(null);
    setOwnedDocs([]);
    setSharedDocs([]);
    setViewingDocId(null);
    setSharingDoc(null);
    setConfirmDeleteDoc(null);
    setActionBanner(null);
    setUnauthedRoute('landing');
    if (window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  }

  function navigateUnauthed(next: UnauthedRoute) {
    setUnauthedRoute(next);
    const targetPath = next === 'landing' ? '/' : `/${next}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  async function handleDownload(docId: string, filename: string) {
    setActionBanner(null);
    try {
      await downloadDocumentFile(docId, filename);
      setAuditRefreshSignal((n) => n + 1);
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Download failed.');
      loadDocuments();
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDeleteDoc) return;
    setDeleting(true);
    try {
      await deleteDocument(confirmDeleteDoc.id);
      const deletedTitle = confirmDeleteDoc.title;
      setConfirmDeleteDoc(null);
      showNotice('info', `"${deletedTitle}" was permanently deleted. Its audit trail entries remain preserved.`);
      await loadDocuments();
      setAuditRefreshSignal((n) => n + 1);
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Unable to delete document.');
    } finally {
      setDeleting(false);
    }
  }

  function handleCloseViewer() {
    setViewingDocId(null);
    if (window.location.pathname.startsWith('/doc/')) {
      window.history.replaceState({}, '', '/');
    }
  }

  function openDocumentAudit(doc: OwnedDocument) {
    setAuditDocFilter({ id: doc.id, title: doc.title });
    setActiveTab('audit');
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#050c11] flex items-center justify-center text-sm text-[#9cd9dc] font-mono">
        Verifying session…
      </div>
    );
  }

  if (!user) {
    if (unauthedRoute === 'landing') {
      return <LandingPage onNavigateAuth={(mode) => navigateUnauthed(mode)} />;
    }

    return (
      <AuthScreen
        pendingDocId={pendingDocId}
        mode={unauthedRoute}
        onModeChange={(nextMode) => navigateUnauthed(nextMode)}
        onBackToHome={() => navigateUnauthed('landing')}
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser);
          setActiveTab('owned');
          const p = window.location.pathname.replace(/\/+$/, '');
          if (p === '/login' || p === '/signup' || p === '/register') {
            window.history.replaceState({}, '', '/');
          }
        }}
      />
    );
  }

  const breadcrumbLabel =
    activeTab === 'owned'
      ? 'My Documents'
      : activeTab === 'shared'
        ? 'Shared With Me'
        : activeTab === 'audit'
          ? 'Audit Trail'
          : 'Security Controls';

  const navItems: Array<{ id: WorkspaceTab; label: string; count?: number; icon: React.ReactNode }> = [
    {
      id: 'owned',
      label: 'My Documents',
      count: ownedDocs.length,
      icon: <FolderLock className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'shared',
      label: 'Shared With Me',
      count: sharedDocs.length,
      icon: <Users className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'audit',
      label: 'Audit Trail',
      icon: <ScrollText className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'guarantees',
      label: 'Security Controls',
      icon: <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0a171e] border-r border-[#d8dcd5]/20">
      <div className="h-16 px-6 flex items-center justify-between border-b border-[#d8dcd5]/20 shrink-0">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('owned');
            setMobileNavOpen(false);
          }}
          className="flex items-center gap-2.5 text-[#f4efe8] whitespace-nowrap shrink-0"
        >
          <ShieldCheck className="w-5 h-5 text-[#9cd9dc] shrink-0" aria-hidden="true" />
          <span className="font-semibold text-lg tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>
            TrustVault
          </span>
        </a>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="md:hidden p-2 text-[#b7c5ca] hover:text-[#f4efe8]"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1.5" aria-label="Workspace navigation">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                if (item.id !== 'audit') {
                  setAuditDocFilter(null);
                }
                setMobileNavOpen(false);
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-[#0f2933] text-[#9cd9dc] border border-[#9cd9dc]/35'
                  : 'text-[#c7d3d8] hover:bg-[#0e202a] hover:text-[#f4efe8] border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span className="font-mono text-xs tabular-nums text-[#9bb0b6]">{item.count}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#d8dcd5]/20 space-y-3 shrink-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#f4efe8] truncate">{user.name}</p>
          <p className="text-xs text-[#b7c5ca] truncate">{user.email}</p>
          <p className="text-xs font-mono text-[#9cd9dc] mt-0.5">
            {user.role === 'admin' ? 'Workspace Administrator' : 'Vault Member'}
          </p>
        </div>
        <UiverseButton size="sm" fullWidth onClick={handleLogout}>
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Sign out
        </UiverseButton>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#050c11] text-[#e8dfd4] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:block w-[256px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="w-[272px] max-w-[85vw] h-full">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Dismiss navigation drawer"
            onClick={() => setMobileNavOpen(false)}
            className="flex-1 bg-black/70"
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb Left — Primary Action Right */}
        <header className="h-16 bg-[#0a171e]/95 backdrop-blur border-b border-[#d8dcd5]/20 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-2 -ml-2 text-[#c7d3d8] hover:text-[#f4efe8]"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="text-sm text-[#9bb0b6] flex items-center gap-2 truncate">
              <span className="hidden sm:inline">Workspace</span>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[#f4efe8] truncate">{breadcrumbLabel}</span>
            </div>
          </div>

          <UiverseButton size="sm" variant="primary" onClick={() => setUploadOpen(true)} className="shrink-0">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Upload Document
          </UiverseButton>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-8 py-8 max-w-7xl w-full mx-auto">
          {actionBanner && (
            <div
              role="status"
              className={`mb-6 px-4 py-3 border rounded-lg text-sm flex items-center justify-between gap-4 ${
                actionBanner.kind === 'error'
                  ? 'border-red-700/60 bg-red-950/70 text-red-200'
                  : 'border-[#9cd9dc]/35 bg-[#0b1922] text-[#e8dfd4]'
              }`}
            >
              <span>{actionBanner.text}</span>
              <button
                type="button"
                onClick={() => setActionBanner(null)}
                aria-label="Dismiss notification"
                className="text-xs font-medium text-[#9cd9dc] hover:text-white underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* MY DOCUMENTS TAB */}
          {activeTab === 'owned' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-[#f6f1ea]">My Documents</h1>
                  <p className="text-sm text-[#c7d3d8] mt-1">
                    Files you own. New uploads are private by default until you share them.
                  </p>
                </div>

                <div className="relative w-full sm:w-72">
                  <Search
                    className="w-4 h-4 text-[#9bb0b6] absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <label htmlFor="owned-search-input" className="sr-only">
                    Filter my documents
                  </label>
                  <input
                    id="owned-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by title or filename…"
                    className="w-full h-9 pl-9 pr-3 text-sm bg-[#050f15] border border-[#9cd9dc]/30 rounded-md text-[#f4efe8] placeholder:text-[#7f949b] focus:outline-none focus:ring-2 focus:ring-[#9cd9dc]"
                  />
                </div>
              </div>

              {docsError && (
                <div role="alert" className="border border-red-700/60 bg-red-950/70 rounded-lg px-4 py-3 text-sm text-red-200">
                  {docsError}
                </div>
              )}

              {docsLoading ? (
                <div className="bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg divide-y divide-[#d8dcd5]/15">
                  {[1, 2, 3].map((row) => (
                    <div key={row} className="h-14 px-5 flex items-center justify-between animate-pulse">
                      <div className="h-4 w-48 bg-[#132936] rounded" />
                      <div className="h-4 w-32 bg-[#0f222d] rounded" />
                    </div>
                  ))}
                </div>
              ) : filteredOwned.length === 0 ? (
                <div className="bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg px-6 py-14 text-center">
                  <FileText className="w-8 h-8 text-[#9cd9dc] mx-auto mb-3" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-[#f4efe8]">
                    {ownedDocs.length === 0 ? 'Your vault is empty' : 'No matching documents'}
                  </h2>
                  <p className="text-sm text-[#c7d3d8] mt-1 max-w-md mx-auto">
                    {ownedDocs.length === 0
                      ? 'Upload a confidential document to store it privately on the server. Only you can access it until you grant permission.'
                      : 'Try clearing your search filter to see all documents you own.'}
                  </p>
                  {ownedDocs.length === 0 && (
                    <UiverseButton variant="primary" className="mt-5" onClick={() => setUploadOpen(true)}>
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      Upload First Document
                    </UiverseButton>
                  )}
                </div>
              ) : (
                <>
                  {/* Mobile & Tablet List */}
                  <div className="lg:hidden bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg divide-y divide-[#d8dcd5]/15">
                    {filteredOwned.map((doc) => (
                      <div key={doc.id} className="p-4 space-y-3">
                        <div className="min-w-0">
                          <p className="font-medium text-[#f4efe8] truncate">{doc.title}</p>
                          <p className="text-xs text-[#9bb0b6] truncate mt-0.5">
                            {doc.original_filename} ·{' '}
                            <span className="font-mono tabular-nums">{formatBytes(doc.size_bytes)}</span>
                          </p>
                          <p className="text-xs mt-1">
                            {doc.active_share_count === 0 ? (
                              <span className="text-[#9bb0b6]">Private (Owner only)</span>
                            ) : (
                              <span className="text-[#9cd9dc] font-medium">
                                Shared with {doc.active_share_count}{' '}
                                {doc.active_share_count === 1 ? 'colleague' : 'colleagues'}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <UiverseButton
                            size="sm"
                            onClick={() => setViewingDocId(doc.id)}
                            aria-label={`View "${doc.title}"`}
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            View
                          </UiverseButton>
                          <UiverseButton
                            size="sm"
                            onClick={() => handleDownload(doc.id, doc.original_filename)}
                            aria-label={`Download "${doc.title}"`}
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            Download
                          </UiverseButton>
                          <UiverseButton
                            size="sm"
                            variant="primary"
                            onClick={() => setSharingDoc(doc)}
                            aria-label={`Share "${doc.title}"`}
                          >
                            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Share
                          </UiverseButton>
                          <UiverseButton
                            size="sm"
                            onClick={() => openDocumentAudit(doc)}
                            aria-label={`Audit log for "${doc.title}"`}
                          >
                            Audit
                          </UiverseButton>
                          <UiverseButton
                            size="sm"
                            variant="danger"
                            onClick={() => setConfirmDeleteDoc(doc)}
                            aria-label={`Delete "${doc.title}"`}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </UiverseButton>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden lg:block bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#d8dcd5]/20 bg-[#071218] text-xs font-semibold text-[#9cd9dc] font-mono uppercase tracking-wider">
                          <th className="py-3 px-4 whitespace-nowrap">Document</th>
                          <th className="py-3 px-4 whitespace-nowrap">Access Scope</th>
                          <th className="py-3 px-4 whitespace-nowrap text-right">Size</th>
                          <th className="py-3 px-4 whitespace-nowrap">Uploaded</th>
                          <th className="py-3 px-4 whitespace-nowrap text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#d8dcd5]/15 text-sm">
                        {filteredOwned.map((doc) => (
                          <tr key={doc.id} className="hover:bg-[#0f222d] transition-colors">
                            <td className="py-3 px-4 max-w-xs">
                              <p className="font-medium text-[#f4efe8] truncate">{doc.title}</p>
                              <p className="text-xs text-[#9bb0b6] truncate mt-0.5">
                                {doc.original_filename} · <span className="font-mono">{doc.id.slice(0, 8)}</span>
                              </p>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap text-xs">
                              {doc.active_share_count === 0 ? (
                                <span className="text-[#9bb0b6]">Private (Owner only)</span>
                              ) : (
                                <span className="text-[#9cd9dc] font-medium">
                                  Shared with {doc.active_share_count}{' '}
                                  {doc.active_share_count === 1 ? 'colleague' : 'colleagues'}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-xs text-[#c7d3d8] tabular-nums whitespace-nowrap">
                              {formatBytes(doc.size_bytes)}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-[#c7d3d8] tabular-nums whitespace-nowrap">
                              {formatTimestamp(doc.created_at)}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <UiverseButton
                                  size="sm"
                                  onClick={() => setViewingDocId(doc.id)}
                                  aria-label={`View "${doc.title}"`}
                                >
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  View
                                </UiverseButton>
                                <UiverseButton
                                  size="sm"
                                  onClick={() => handleDownload(doc.id, doc.original_filename)}
                                  aria-label={`Download "${doc.title}"`}
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                  Download
                                </UiverseButton>
                                <UiverseButton
                                  size="sm"
                                  variant="primary"
                                  onClick={() => setSharingDoc(doc)}
                                  aria-label={`Share "${doc.title}"`}
                                >
                                  <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  Share
                                </UiverseButton>
                                <UiverseButton
                                  size="sm"
                                  onClick={() => openDocumentAudit(doc)}
                                  aria-label={`Audit log for "${doc.title}"`}
                                >
                                  Audit
                                </UiverseButton>
                                <UiverseButton
                                  size="sm"
                                  variant="danger"
                                  onClick={() => setConfirmDeleteDoc(doc)}
                                  aria-label={`Delete "${doc.title}"`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                </UiverseButton>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* SHARED WITH ME TAB */}
          {activeTab === 'shared' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-[#f6f1ea]">Shared With Me</h1>
                  <p className="text-sm text-[#c7d3d8] mt-1">
                    Documents colleagues have actively granted you access to. Revoked items are immediately inaccessible.
                  </p>
                </div>

                <div className="relative w-full sm:w-72">
                  <Search
                    className="w-4 h-4 text-[#9bb0b6] absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <label htmlFor="shared-search-input" className="sr-only">
                    Filter shared documents
                  </label>
                  <input
                    id="shared-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by title or owner…"
                    className="w-full h-9 pl-9 pr-3 text-sm bg-[#050f15] border border-[#9cd9dc]/30 rounded-md text-[#f4efe8] placeholder:text-[#7f949b] focus:outline-none focus:ring-2 focus:ring-[#9cd9dc]"
                  />
                </div>
              </div>

              {docsLoading ? (
                <div className="bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg p-8 text-sm text-[#9bb0b6] text-center">
                  Loading shared documents…
                </div>
              ) : filteredShared.length === 0 ? (
                <div className="bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg px-6 py-14 text-center">
                  <Users className="w-8 h-8 text-[#9cd9dc] mx-auto mb-3" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-[#f4efe8]">
                    {sharedDocs.length === 0 ? 'No documents shared with you' : 'No matching shared documents'}
                  </h2>
                  <p className="text-sm text-[#c7d3d8] mt-1 max-w-md mx-auto">
                    When another user shares a document with <span className="font-medium text-[#9cd9dc]">{user.email}</span>, it will appear here at the exact permission level they granted.
                  </p>
                </div>
              ) : (
                <>
                  {/* Mobile & Tablet Shared List */}
                  <div className="lg:hidden bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg divide-y divide-[#d8dcd5]/15">
                    {filteredShared.map((doc) => (
                      <div key={doc.share_id} className="p-4 space-y-3">
                        <div className="min-w-0">
                          <p className="font-medium text-[#f4efe8] truncate">{doc.title}</p>
                          <p className="text-xs text-[#9bb0b6] truncate mt-0.5">
                            Owner: {doc.owner_email} ·{' '}
                            <span className="font-mono tabular-nums">{formatBytes(doc.size_bytes)}</span>
                          </p>
                          <p className="text-xs font-semibold mt-1">
                            {doc.permission === 'download' ? (
                              <span className="text-emerald-300">View &amp; Download</span>
                            ) : (
                              <span className="text-amber-300">View only</span>
                            )}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <UiverseButton
                            size="sm"
                            onClick={() => setViewingDocId(doc.id)}
                            aria-label={`View "${doc.title}"`}
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            View
                          </UiverseButton>
                          {doc.permission === 'download' ? (
                            <UiverseButton
                              size="sm"
                              variant="primary"
                              onClick={() => handleDownload(doc.id, doc.original_filename)}
                              aria-label={`Download "${doc.title}"`}
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              Download
                            </UiverseButton>
                          ) : (
                            <span className="text-xs text-[#9bb0b6] px-1">Download restricted</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Shared Table */}
                  <div className="hidden lg:block bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#d8dcd5]/20 bg-[#071218] text-xs font-semibold text-[#9cd9dc] font-mono uppercase tracking-wider">
                          <th className="py-3 px-4 whitespace-nowrap">Document</th>
                          <th className="py-3 px-4 whitespace-nowrap">Owner</th>
                          <th className="py-3 px-4 whitespace-nowrap">Permission</th>
                          <th className="py-3 px-4 whitespace-nowrap text-right">Size</th>
                          <th className="py-3 px-4 whitespace-nowrap">Shared On</th>
                          <th className="py-3 px-4 whitespace-nowrap text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#d8dcd5]/15 text-sm">
                        {filteredShared.map((doc) => (
                          <tr key={doc.share_id} className="hover:bg-[#0f222d] transition-colors">
                            <td className="py-3 px-4 max-w-xs">
                              <p className="font-medium text-[#f4efe8] truncate">{doc.title}</p>
                              <p className="text-xs text-[#9bb0b6] truncate mt-0.5">{doc.original_filename}</p>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <p className="text-sm text-[#f4efe8]">{doc.owner_name}</p>
                              <p className="text-xs text-[#9bb0b6]">{doc.owner_email}</p>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                              {doc.permission === 'download' ? (
                                <span className="text-emerald-300">View &amp; Download</span>
                              ) : (
                                <span className="text-amber-300">View only</span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-xs text-[#c7d3d8] tabular-nums whitespace-nowrap">
                              {formatBytes(doc.size_bytes)}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-[#c7d3d8] tabular-nums whitespace-nowrap">
                              {formatTimestamp(doc.granted_at)}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <UiverseButton
                                  size="sm"
                                  onClick={() => setViewingDocId(doc.id)}
                                  aria-label={`View "${doc.title}"`}
                                >
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  View
                                </UiverseButton>
                                {doc.permission === 'download' ? (
                                  <UiverseButton
                                    size="sm"
                                    variant="primary"
                                    onClick={() => handleDownload(doc.id, doc.original_filename)}
                                    aria-label={`Download "${doc.title}"`}
                                  >
                                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                    Download
                                  </UiverseButton>
                                ) : (
                                  <span className="text-xs text-[#9bb0b6] px-2">Download restricted</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* AUDIT TRAIL TAB */}
          {activeTab === 'audit' && (
            <AuditTrailView
              documentFilterId={auditDocFilter?.id ?? null}
              documentFilterTitle={auditDocFilter?.title ?? null}
              onClearDocumentFilter={() => setAuditDocFilter(null)}
              refreshSignal={auditRefreshSignal}
            />
          )}

          {/* SECURITY CONTROLS TAB */}
          {activeTab === 'guarantees' && (
            <SecurityOverviewView
              user={user}
              ownedCount={ownedDocs.length}
              sharedCount={sharedDocs.length}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(doc) => {
          setOwnedDocs((prev) => [doc, ...prev]);
          setActiveTab('owned');
          showNotice('info', `"${doc.title}" uploaded privately and recorded in the audit trail.`);
          setAuditRefreshSignal((n) => n + 1);
        }}
      />

      <ShareModal
        document={sharingDoc}
        onClose={() => setSharingDoc(null)}
        onSharesChanged={() => {
          loadDocuments();
          setAuditRefreshSignal((n) => n + 1);
        }}
      />

      <DocumentViewerModal
        documentId={viewingDocId}
        onClose={handleCloseViewer}
        onAccessEvent={() => {
          setAuditRefreshSignal((n) => n + 1);
        }}
        onAccessDenied={() => {
          loadDocuments({ silent: true });
        }}
      />

      {/* Delete Confirmation Dialog */}
      {confirmDeleteDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
        >
          <div className="w-full max-w-md bg-[#0a171e] border border-[#9cd9dc]/30 rounded-lg shadow-2xl p-6 space-y-4">
            <h2 id="delete-confirm-title" className="text-base font-semibold text-[#f6f1ea]">
              Delete &ldquo;{confirmDeleteDoc.title}&rdquo;?
            </h2>
            <p className="text-sm text-[#c7d3d8] leading-relaxed">
              This permanently removes the file from vault storage and revokes all active shares. Historical audit log entries for this document remain intact in the append-only ledger.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <UiverseButton size="sm" disabled={deleting} onClick={() => setConfirmDeleteDoc(null)}>
                Cancel
              </UiverseButton>
              <UiverseButton
                size="sm"
                variant="danger"
                disabled={deleting}
                onClick={handleConfirmDelete}
              >
                {deleting ? 'Deleting…' : 'Delete Permanently'}
              </UiverseButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
