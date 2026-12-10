import React, { useEffect, useRef, useState } from 'react';
import { Download, ShieldAlert, X, Lock, FileText } from 'lucide-react';
import {
  ApiError,
  downloadDocumentFile,
  fetchDocumentDetail,
  fetchDocumentPreviewBlob,
  formatBytes,
  formatTimestamp,
} from '../lib/api';
import type { DocumentDetailResponse } from '../types';

interface DocumentViewerModalProps {
  documentId: string | null;
  onClose: () => void;
  onAccessEvent?: () => void;
  onAccessDenied?: () => void;
}

export function DocumentViewerModal({
  documentId,
  onClose,
  onAccessEvent,
  onAccessDenied,
}: DocumentViewerModalProps) {
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<DocumentDetailResponse | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [deniedError, setDeniedError] = useState<{ status: number; message: string; reason?: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const onAccessEventRef = useRef(onAccessEvent);
  const onAccessDeniedRef = useRef(onAccessDenied);
  onAccessEventRef.current = onAccessEvent;
  onAccessDeniedRef.current = onAccessDenied;

  useEffect(() => {
    if (!documentId) {
      setDetail(null);
      setTextContent(null);
      setDeniedError(null);
      setDownloadError(null);
      return;
    }

    let cancelled = false;
    let createdBlobUrl: string | null = null;

    setLoading(true);
    setDetail(null);
    setTextContent(null);
    setObjectUrl(null);
    setDeniedError(null);
    setDownloadError(null);

    async function load() {
      try {
        const meta = await fetchDocumentDetail(documentId!);
        if (cancelled) return;
        setDetail(meta);

        // Fetch inline content stream (records VIEW audit event on server)
        const { blob } = await fetchDocumentPreviewBlob(documentId!);
        if (cancelled) return;

        if (meta.document.preview_kind === 'text') {
          const text = await blob.text();
          if (!cancelled) {
            setTextContent(text);
          }
        } else if (meta.document.preview_kind === 'image' || meta.document.preview_kind === 'pdf') {
          createdBlobUrl = URL.createObjectURL(blob);
          setObjectUrl(createdBlobUrl);
        }

        onAccessEventRef.current?.();
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError) {
          setDeniedError({
            status: err.status,
            message: err.message,
            reason: err.reason,
          });
          if (err.status === 403) {
            onAccessDeniedRef.current?.();
          }
        } else {
          setDeniedError({
            status: 500,
            message: 'Unable to load document.',
          });
        }
        onAccessEventRef.current?.();
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      cancelled = true;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [documentId]);

  useEffect(() => {
    if (!documentId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [documentId, onClose]);

  if (!documentId) return null;

  async function handleDownload() {
    if (!detail) return;
    setDownloadError(null);
    setDownloading(true);
    try {
      await downloadDocumentFile(detail.document.id, detail.document.original_filename);
      onAccessEventRef.current?.();
    } catch (err) {
      setDownloadError(err instanceof ApiError ? err.message : 'Download failed.');
      onAccessEventRef.current?.();
      if (err instanceof ApiError && err.status === 403) {
        onAccessDeniedRef.current?.();
      }
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="viewer-modal-title"
    >
      <div className="w-full max-w-4xl h-[86vh] bg-white border border-slate-200 flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div className="min-w-0">
            <h2 id="viewer-modal-title" className="text-base font-semibold text-slate-900 truncate">
              {detail ? detail.document.title : deniedError ? 'Access Refused' : 'Loading Document…'}
            </h2>
            {detail && (
              <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="truncate max-w-xs">{detail.document.original_filename}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatBytes(detail.document.size_bytes)}</span>
                <span aria-hidden="true">·</span>
                <span>Owner: {detail.document.owner_email}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    detail.canDownload
                      ? 'text-emerald-700 font-medium'
                      : 'text-amber-700 font-medium'
                  }
                >
                  {detail.permission === 'owner'
                    ? 'Owner access'
                    : detail.canDownload
                      ? 'View & Download'
                      : 'View only (download blocked on server)'}
                </span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {detail && detail.canDownload && (
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="h-9 px-3.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                {downloading ? 'Downloading…' : 'Download'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document viewer"
              className="p-2 text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {downloadError && (
          <div role="alert" className="mx-6 mt-4 border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            {downloadError}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-auto bg-slate-50 p-6">
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-500">
              Verifying server authorization and loading document…
            </div>
          ) : deniedError ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
              <ShieldAlert className="w-10 h-10 text-red-700 mb-3" aria-hidden="true" />
              <h3 className="text-lg font-semibold text-slate-900">
                {deniedError.status} — {deniedError.message}
              </h3>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                {deniedError.reason ||
                  'You do not have active permission to access this document, or your access was revoked by the owner.'}
              </p>
              <p className="text-xs text-slate-500 mt-4 font-mono">
                Document ID: {documentId} · Logged to audit trail
              </p>
            </div>
          ) : detail ? (
            <>
              {detail.document.preview_kind === 'text' && textContent !== null && (
                <div className="bg-white border border-slate-200 p-6">
                  <pre className="text-sm font-mono text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                    {textContent}
                  </pre>
                </div>
              )}

              {detail.document.preview_kind === 'image' && objectUrl && (
                <div className="bg-white border border-slate-200 p-6 flex items-center justify-center">
                  <img
                    src={objectUrl}
                    alt={detail.document.title}
                    referrerPolicy="no-referrer"
                    className="max-w-full max-h-[64vh] object-contain"
                  />
                </div>
              )}

              {detail.document.preview_kind === 'pdf' && objectUrl && (
                <div className="bg-white border border-slate-200 h-full min-h-[480px]">
                  <iframe
                    src={objectUrl}
                    title={detail.document.title}
                    className="w-full h-full min-h-[480px]"
                  />
                </div>
              )}

              {detail.document.preview_kind === 'binary' && (
                <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto bg-white border border-slate-200 p-8">
                  <FileText className="w-10 h-10 text-slate-400 mb-3" aria-hidden="true" />
                  <h3 className="text-base font-semibold text-slate-900">{detail.document.original_filename}</h3>
                  <p className="text-sm text-slate-600 mt-1.5">
                    Binary file ({detail.document.mime_type}) cannot be rendered as inline text.
                  </p>
                  {detail.canDownload ? (
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="mt-5 h-9 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                      Download file
                    </button>
                  ) : (
                    <p className="mt-4 text-xs text-amber-800 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      Your current share is view-only; ask the owner for download permission.
                    </p>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Footer checksum strip */}
        {detail && (
          <div className="px-6 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-mono truncate">
              SHA-256: {detail.document.sha256_checksum}
            </span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              Uploaded {formatTimestamp(detail.document.created_at)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
