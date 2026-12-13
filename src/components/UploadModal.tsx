import React, { useEffect, useRef, useState } from 'react';
import { Upload, X, FileText } from 'lucide-react';
import { ApiError, formatBytes, materializeFileForUpload, uploadDocument } from '../lib/api';
import type { OwnedDocument } from '../types';
import { UiverseButton } from './UiverseButton';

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

  async function handleSelectedFile(selected: File | null) {
    setError(null);
    if (!selected) return;
    try {
      const stable = await materializeFileForUpload(selected);
      setFile(stable);
      if (!title.trim()) {
        setTitle(stable.name);
      }
    } catch (err) {
      setFile(null);
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to read the selected file on this device. Please choose the file again.',
      );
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
    >
      <div className="w-full max-w-lg bg-[#0a171e] border border-[#9cd9dc]/30 rounded-lg shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#d8dcd5]/20">
          <h2 id="upload-modal-title" className="text-base font-semibold text-[#f6f1ea]">
            Upload Confidential Document
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            aria-label="Close upload dialog"
            className="p-1.5 text-[#9bb0b6] hover:text-[#f4efe8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9cd9dc]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div role="alert" className="border border-red-700/60 bg-red-950/70 rounded-md px-3.5 py-2.5 text-sm text-red-200">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="vault-file-input" className="block text-sm font-medium text-[#d2dde1] mb-2">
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
                void handleSelectedFile(dropped);
              }}
              className={`border border-dashed rounded-md p-6 text-center transition-colors ${
                dragOver
                  ? 'border-[#9cd9dc] bg-[#0f2933]/60'
                  : 'border-[#9cd9dc]/35 bg-[#071218]'
              }`}
            >
              <input
                ref={fileInputRef}
                id="vault-file-input"
                type="file"
                onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  void handleSelectedFile(chosen);
                }}
                className="sr-only"
              />
              {file ? (
                <div className="flex items-center justify-between text-left bg-[#0b1922] border border-[#9cd9dc]/25 rounded-md px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="w-5 h-5 text-[#9cd9dc] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#f4efe8] truncate">{file.name}</p>
                      <p className="text-xs text-[#9bb0b6] font-mono tabular-nums mt-0.5">
                        {formatBytes(file.size)} · {file.type || 'application/octet-stream'}
                      </p>
                    </div>
                  </div>
                  <label
                    htmlFor="vault-file-input"
                    className="ml-3 text-xs font-medium text-[#9cd9dc] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Change file
                  </label>
                </div>
              ) : (
                <div className="space-y-2">
                  <Upload className="w-6 h-6 text-[#9cd9dc] mx-auto" aria-hidden="true" />
                  <div className="text-sm text-[#d2dde1]">
                    <label
                      htmlFor="vault-file-input"
                      className="font-medium text-[#9cd9dc] hover:text-white underline underline-offset-2 cursor-pointer"
                    >
                      Choose a file
                    </label>{' '}
                    or drag and drop here
                  </div>
                  <p className="text-xs text-[#9bb0b6]">
                    PDF, text, CSV, JSON, images, or office files up to 25 MB
                  </p>
                </div>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="vault-doc-title" className="block text-sm font-medium text-[#d2dde1] mb-1.5">
              Document title
            </label>
            <input
              id="vault-doc-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Q4 Board Financial Summary"
              maxLength={160}
              className="w-full h-10 px-3 text-sm bg-[#050f15] border border-[#9cd9dc]/30 rounded-md text-[#f4efe8] placeholder:text-[#7f949b] focus:outline-none focus:ring-2 focus:ring-[#9cd9dc]"
            />
          </div>

          <p className="text-xs text-[#9bb0b6] leading-relaxed">
            Private by default. Only you can reach this document until you explicitly grant access to another registered user. The upload is recorded immediately in the audit trail.
          </p>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#d8dcd5]/20">
            <UiverseButton size="sm" onClick={onClose} disabled={uploading}>
              Cancel
            </UiverseButton>
            <UiverseButton type="submit" size="sm" variant="primary" disabled={uploading || !file}>
              {uploading ? 'Uploading…' : 'Upload to Vault'}
            </UiverseButton>
          </div>
        </form>
      </div>
    </div>
  );
}
