import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck, KeyRound, FileCheck2 } from 'lucide-react';
import { ApiError, fetchAuthStatus, login, signup } from '../lib/api';
import type { AuthStatus, AuthUser } from '../types';

export interface AuthCardProps {
  onAuthenticated: (user: AuthUser) => void;
  pendingDocId: string | null;
  mode?: 'login' | 'signup';
  onModeChange?: (mode: 'login' | 'signup') => void;
  focusSignal?: number;
}

export function AuthCard({
  onAuthenticated,
  pendingDocId,
  mode: controlledMode,
  onModeChange,
  focusSignal = 0,
}: AuthCardProps) {
  const [internalMode, setInternalMode] = useState<'login' | 'signup'>('login');
  const mode = controlledMode ?? internalMode;
  const setMode = (next: 'login' | 'signup') => {
    if (onModeChange) {
      onModeChange(next);
    } else {
      setInternalMode(next);
    }
  };

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [claimAdmin, setClaimAdmin] = useState(false);
  const [adminPasscode, setAdminPasscode] = useState('');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetchAuthStatus()
      .then(setAuthStatus)
      .catch(() => {
        setAuthStatus(null);
      });
  }, []);

  useEffect(() => {
    if (focusSignal > 0) {
      if (mode === 'signup') {
        nameInputRef.current?.focus();
      } else {
        emailInputRef.current?.focus();
      }
    }
  }, [focusSignal, mode]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter your email address and password.');
      return;
    }
    if (mode === 'signup') {
      if (name.trim().length < 2) {
        setError('Please enter your full name (at least 2 characters).');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const res = await signup({
          name: name.trim(),
          email: trimmedEmail,
          password,
          claimAdmin: claimAdmin || undefined,
          adminPasscode: claimAdmin && authStatus?.requiresPasscode ? adminPasscode : undefined,
        });
        onAuthenticated(res.user);
      } else {
        const res = await login({ email: trimmedEmail, password });
        onAuthenticated(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the TrustVault server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="w-full max-w-md">
      {pendingDocId && (
        <div className="mb-5 border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 rounded-md">
          Sign in to verify your access to document{' '}
          <span className="font-mono text-xs text-amber-950">{pendingDocId.slice(0, 12)}…</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 shadow-sm rounded-lg p-7 sm:p-8">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-6">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              {mode === 'login' ? 'Sign in to your vault' : 'Create your account'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {mode === 'login'
                ? 'Authenticate with your server-verified credentials.'
                : 'Start with a private vault. Files remain hidden until shared.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md mb-6" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 py-2 px-3 text-sm font-medium rounded transition-colors whitespace-nowrap ${
              mode === 'login'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 py-2 px-3 text-sm font-medium rounded transition-colors whitespace-nowrap ${
              mode === 'signup'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 rounded-md"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                Full name
              </label>
              <input
                ref={nameInputRef}
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Priya Nair"
                className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 mb-1.5">
              Work email
            </label>
            <input
              ref={emailInputRef}
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 mb-1.5">
              Password
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'Minimum 8 characters' : 'Enter your password'}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          {mode === 'signup' && authStatus?.adminClaimAvailable && (
            <div className="pt-2 border-t border-slate-200">
              <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={claimAdmin}
                  onChange={(e) => setClaimAdmin(e.target.checked)}
                  className="mt-0.5 h-4 w-4 border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>
                  <span className="font-medium text-slate-900">
                    {authStatus.requiresPasscode
                      ? 'Register as workspace administrator'
                      : 'Initialize first-run workspace administrator'}
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5">
                    Grants workspace-wide audit log visibility. Locks automatically once claimed.
                  </span>
                </span>
              </label>

              {claimAdmin && authStatus.requiresPasscode && (
                <div className="mt-3">
                  <label
                    htmlFor="auth-admin-passcode"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Admin bootstrap passcode
                  </label>
                  <input
                    id="auth-admin-passcode"
                    type="password"
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    placeholder="Enter server-configured passcode"
                    className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-10 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 whitespace-nowrap cursor-pointer"
          >
            {submitting
              ? mode === 'login'
                ? 'Signing in…'
                : 'Creating account…'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
  pendingDocId: string | null;
  mode?: 'login' | 'signup';
  onModeChange?: (mode: 'login' | 'signup') => void;
  onBackToHome?: () => void;
}

export function AuthScreen({
  onAuthenticated,
  pendingDocId,
  mode = 'login',
  onModeChange,
  onBackToHome,
}: AuthScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Left architectural security manifesto column */}
      <aside className="lg:w-[46%] bg-slate-900 text-slate-100 px-8 py-12 lg:px-14 lg:py-16 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-white">
              <ShieldCheck className="w-6 h-6 text-blue-400 shrink-0" aria-hidden="true" />
              <span className="font-semibold text-xl tracking-tight" style={{ fontFamily: 'var(--font-display)' }}>
                TrustVault
              </span>
            </div>
            {onBackToHome && (
              <button
                type="button"
                onClick={onBackToHome}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back to home</span>
              </button>
            )}
          </div>

          <div className="mt-14 max-w-md">
            <h1 className="text-3xl lg:text-4xl font-semibold tracking-tight text-white leading-tight [text-wrap:balance]">
              Confidential documents, enforced on the server.
            </h1>
            <p className="mt-4 text-base text-slate-300 leading-relaxed">
              Every file stays private until explicitly shared. Permissions are checked on every server request, revocations take effect immediately, and every security event is written to a hash-chained append-only ledger.
            </p>
          </div>

          <div className="mt-12 space-y-6 border-t border-slate-800 pt-8 max-w-md">
            <div className="flex items-start gap-3.5">
              <Lock className="w-4 h-4 text-blue-400 mt-1 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-white">Zero unauthorized reachability</h2>
                <p className="text-sm text-slate-400 mt-0.5 leading-relaxed">
                  Files live outside public web routes and stream only after live server-side session and share verification.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <KeyRound className="w-4 h-4 text-blue-400 mt-1 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-white">Instant revocation across every link</h2>
                <p className="text-sm text-slate-400 mt-0.5 leading-relaxed">
                  Revoking access invalidates direct links, share tokens, and document IDs on the very next request with strict no-store headers.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <FileCheck2 className="w-4 h-4 text-blue-400 mt-1 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-white">Tamper-evident audit trail</h2>
                <p className="text-sm text-slate-400 mt-0.5 leading-relaxed">
                  Database triggers forbid edits or deletions while SHA-256 hash chaining detects any gap or alteration.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-12 text-xs text-slate-500">
          Server-side sessions · Scrypt password hashing · Append-only SQLite ledger
        </p>
      </aside>

      {/* Right authentication workspace */}
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-12 lg:px-16">
        {onBackToHome && (
          <div className="w-full max-w-md mb-4">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to TrustVault home</span>
            </button>
          </div>
        )}
        <AuthCard
          onAuthenticated={onAuthenticated}
          pendingDocId={pendingDocId}
          mode={mode}
          onModeChange={onModeChange}
          focusSignal={1}
        />
      </main>
    </div>
  );
}
