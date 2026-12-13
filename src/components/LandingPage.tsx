import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  FileCheck2,
  KeyRound,
  Lock,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  UserCheck,
} from 'lucide-react';

interface LandingPageProps {
  onNavigateAuth: (mode: 'login' | 'signup') => void;
}

const GUARANTEES = [
  {
    code: 'G1',
    icon: Lock,
    title: 'Zero unauthorized reachability',
    description:
      'Every document route checks a live server-side session and ownership or active share record before reading bytes. Files are stored under random UUID keys outside static web routes.',
  },
  {
    code: 'G2',
    icon: KeyRound,
    title: 'Instant revocation across every path',
    description:
      'Revoking a share atomically invalidates direct document links, API IDs, and share tokens on the very next request, backed by strict Cache-Control: no-store headers.',
  },
  {
    code: 'G3',
    icon: Eye,
    title: 'Server-enforced view vs. download',
    description:
      'View-only recipients inspect documents through XSS-safe MIME mapping and sandboxed CSP headers while download endpoints return 403 Forbidden on the server.',
  },
  {
    code: 'G4',
    icon: UserCheck,
    title: 'Owner-only sharing & controls',
    description:
      'Only the document owner can upload, grant or downgrade permissions, revoke shares, delete files, or inspect document-level access logs.',
  },
  {
    code: 'G5',
    icon: FileCheck2,
    title: 'Tamper-evident append-only audit trail',
    description:
      'Every login, upload, share, view, download, denial, and revocation writes a SHA-256 hash-chained record guarded by SQLite BEFORE UPDATE and BEFORE DELETE triggers.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    icon: UploadCloud,
    title: 'Upload & isolate privately',
    description:
      'Register or sign in to your private vault. Uploaded files are checksummed with SHA-256 and saved outside public directories—invisible to everyone else by default.',
  },
  {
    step: '02',
    icon: ShieldCheck,
    title: 'Share with explicit scope',
    description:
      'Grant another registered user either view-only or download access. TrustVault issues an opaque server-hashed share token and logs the grant immediately.',
  },
  {
    step: '03',
    icon: ScrollText,
    title: 'Verify & revoke anytime',
    description:
      'Inspect every allowed and denied access event in real time, verify the cryptographic hash chain from genesis to head, and revoke any recipient in one click.',
  },
];

const ARCHITECTURE_SPECS = [
  { label: 'Password hashing', value: 'scrypt (per-user salt + timing-safe verify)' },
  { label: 'Session & token storage', value: 'SHA-256 hashed opaque tokens + HttpOnly cookies' },
  { label: 'Audit immutability', value: 'SQLite BEFORE UPDATE / DELETE ABORT triggers' },
  { label: 'Preview containment', value: "Content-Security-Policy: default-src 'none'; sandbox" },
];

const PIPELINE_CHECKS = [
  { step: '01', label: 'Session token lookup', detail: 'SHA-256 cookie / Bearer verified in SQLite' },
  { step: '02', label: 'Authorization engine', detail: 'Owner or active non-revoked share evaluated' },
  { step: '03', label: 'Permission enforcement', detail: 'view-only blocks /download with 403 Forbidden' },
  { step: '04', label: 'Hash-chained audit log', detail: 'Appended atomically with prev_hash link' },
];

export function LandingPage({ onNavigateAuth }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top navigation */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-slate-900 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-6 h-6 text-blue-700 shrink-0" aria-hidden="true" />
            <span
              className="font-semibold text-xl tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              TrustVault
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600" aria-label="Landing navigation">
            <a href="#guarantees" className="hover:text-slate-900 transition-colors">
              Security Guarantees
            </a>
            <a href="#workflow" className="hover:text-slate-900 transition-colors">
              How It Works
            </a>
            <a href="#architecture" className="hover:text-slate-900 transition-colors">
              Architecture
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="h-9 px-3.5 text-sm font-medium text-slate-700 hover:text-slate-900 border border-slate-300 bg-white hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onNavigateAuth('signup')}
              className="h-9 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Sign up
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero */}
        <section className="bg-slate-900 text-slate-100 border-b border-slate-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-950/80 border border-blue-800/80 text-blue-300 text-xs font-medium">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                <span>Server-Enforced Confidentiality · Guarantees G1–G5</span>
              </div>

              <h1 className="mt-5 text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
                Share confidential documents without giving up control.
              </h1>

              <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
                TrustVault keeps every uploaded file private until explicitly shared. Permissions are verified on every request, revocations take effect immediately across every link, and every security event is recorded in a hash-chained append-only ledger.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigateAuth('signup')}
                  className="inline-flex items-center gap-2 h-11 px-5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors cursor-pointer"
                >
                  <span>Create free account</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateAuth('login')}
                  className="inline-flex items-center gap-2 h-11 px-5 text-sm font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer"
                >
                  <span>Sign in to vault</span>
                </button>
              </div>

              <ul className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-8 border-t border-slate-800 text-sm text-slate-300">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Private by default</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Instant link revocation</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Verified audit chain</span>
                </li>
              </ul>
            </div>

            {/* Server Request Enforcement Overview Card */}
            <div className="lg:col-span-5">
              <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-6 sm:p-7 shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-blue-400" aria-hidden="true" />
                    <span className="text-sm font-semibold text-white">Request Enforcement Pipeline</span>
                  </div>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800/80">
                    FAIL-CLOSED
                  </span>
                </div>

                <div className="mt-5 space-y-4">
                  {PIPELINE_CHECKS.map((item) => (
                    <div key={item.step} className="flex items-start gap-3">
                      <span className="font-mono text-xs font-semibold text-blue-400 bg-blue-950/70 border border-blue-900/80 px-2 py-1 rounded shrink-0">
                        {item.step}
                      </span>
                      <div>
                        <p className="text-sm font-medium text-slate-100">{item.label}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{item.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                  <span>Ready to protect your documents?</span>
                  <button
                    type="button"
                    onClick={() => onNavigateAuth('signup')}
                    className="inline-flex items-center gap-1 font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                  >
                    <span>Get started</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Security Guarantees */}
        <section id="guarantees" className="py-16 sm:py-20 bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold">
                Security Guarantees
              </p>
              <h2 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                Enforced on the server, verified on every request
              </h2>
              <p className="mt-3 text-slate-600 leading-relaxed">
                Authorization and audit controls live in the backend policy engine—never hidden behind UI-only checks.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {GUARANTEES.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.code}
                    className="border border-slate-200 rounded-lg p-6 bg-slate-50/60 hover:bg-white hover:border-slate-300 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-blue-50 border border-blue-100 text-blue-700">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-200/70 text-slate-700">
                        {item.code}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{item.description}</p>
                  </article>
                );
              })}

              <article className="border border-slate-900 rounded-lg p-6 bg-slate-900 text-slate-100 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-blue-950 border border-blue-800 text-blue-400">
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                      FAIL-CLOSED
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-white">No existence oracles</h3>
                  <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                    Unshared and nonexistent document IDs return identical 403 responses so unauthorized callers cannot probe whether a file exists.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateAuth('signup')}
                  className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                >
                  <span>Open your private vault</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </article>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="workflow" className="py-16 sm:py-20 bg-slate-50 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold">
                Workflow
              </p>
              <h2 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                From upload to verified audit proof in three steps
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
              {WORKFLOW_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.step} className="bg-white border border-slate-200 rounded-lg p-6">
                    <div className="flex items-center justify-between mb-4">
                      <span className="font-mono text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded">
                        STEP {item.step}
                      </span>
                      <Icon className="w-5 h-5 text-slate-400" aria-hidden="true" />
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Architecture & Call to Action */}
        <section id="architecture" className="py-16 sm:py-20 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5">
                <p className="text-xs font-mono uppercase tracking-wider text-blue-700 font-semibold">
                  Architecture
                </p>
                <h2 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                  Built for provable access control
                </h2>
                <p className="mt-3 text-slate-600 leading-relaxed">
                  Every layer—from credential hashing and CSRF validation to SQLite write triggers and sandboxed previews—is engineered to fail closed and preserve evidence.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigateAuth('signup')}
                    className="h-10 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer"
                  >
                    Sign up
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateAuth('login')}
                    className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
                  >
                    Sign in
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 border border-slate-200 rounded-lg divide-y divide-slate-200 bg-slate-50/70">
                {ARCHITECTURE_SPECS.map((spec) => (
                  <div
                    key={spec.label}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                  >
                    <span className="text-sm font-medium text-slate-700">{spec.label}</span>
                    <span className="font-mono text-xs sm:text-sm text-slate-900">{spec.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-slate-900 text-slate-400 border-t border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm">
          <div className="flex items-center gap-2 text-slate-200">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              TrustVault
            </span>
            <span className="text-slate-500">· Server-enforced document vault</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onNavigateAuth('signup')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Sign up
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
