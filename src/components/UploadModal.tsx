import React, { useEffect, useRef, useState } from 'react';
import { Upload, X, FileText } from 'lucide-react';
import { ApiError, formatBytes, uploadDocument } from '../lib/api';
import type { OwnedDocument } from '../types';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (doc: OwnedDocument) => void;
}

export function UploadModal({ open, onClose, onUploaded }: UploadModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setTitle('');
      setError(null);
      setDragOver(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !uploading) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, uploading, onClose]);

  if (!open) return null;

  function handleSelectedFile(selected: File | null) {
    setError(null);
    if (!selected) return;
    setFile(selected);
    if (!title.trim()) {
      setTitle(selected.name);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Select a file to upload.');
      return;
    }

    setError(null);
    setUploading(true);
    try {
      const res = await uploadDocument(file, title);
      onUploaded(res.document);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Upload failed. Please try again.');
      }
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="upload-modal-title" className="text-base font-semibold text-slate-900">
            Upload Confidential Document
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            aria-label="Close upload dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div role="alert" className="border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="vault-file-input" className="block text-sm font-medium text-slate-700 mb-2">
              Document file
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                handleSelectedFile(dropped);
              }}
              className={`border border-dashed p-6 text-center transition-colors ${
                dragOver ? 'border-blue-600 bg-blue-50/40' : 'border-slate-300 bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                id="vault-file-input"
                type="file"
                onChange={(e) => handleSelectedFile(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              {file ? (
                <div className="flex items-center justify-between text-left bg-white border border-slate-200 px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-5 h-5 text-slate-500 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{file.name}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        {formatBytes(file.size)} · {file.type || 'application/octet-stream'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="ml-3 text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap shrink-0"
                  >
                    Change file
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <Upload className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
                  <div className="text-sm text-slate-700">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="font-medium text-blue-700 hover:text-blue-900 underline underline-offset-2"
                    >
                      Choose a file
                    </button>{' '}
                    or drag and drop here
                  </div>
                  <p className="text-xs text-slate-500">
                    PDF, text, CSV, JSON, images, or office files up to 25 MB
                  </p>
                </div>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="vault-doc-title" className="block text-sm font-medium text-slate-700 mb-1.5">
              Document title
            </label>
            <input
              id="vault-doc-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Q4 Board Financial Summary"
              maxLength={160}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Private by default. Only you can reach this document until you explicitly grant access to another registered user. The upload is recorded immediately in the audit trail.
          </p>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={uploading}
              className="h-9 px-4 text-sm font-medium text-slate-700 hover:text-slate-900 border border-slate-300 bg-white whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading || !file}
              className="h-9 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {uploading ? 'Uploading…' : 'Upload to Vault'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
