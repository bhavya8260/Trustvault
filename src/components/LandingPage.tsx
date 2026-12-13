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
import { SectionVantaRiftGameplay } from '../shaders/aura-weekly-november-2026/SectionVantaRiftGameplay';
import '../shaders/threeui.css';
import { UiverseButton } from './UiverseButton';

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
    <div className="min-h-screen bg-[#050c11] text-[#e8dfd4] flex flex-col">
      {/* Top navigation */}
      <header className="sticky top-0 z-30 bg-[#050c11]/95 backdrop-blur border-b border-[#d8dcd5]/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-[#f4efe8] whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-6 h-6 text-[#9cd9dc] shrink-0" aria-hidden="true" />
            <span
              className="font-semibold text-xl tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              TrustVault
            </span>
          </a>

          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#c4d1d4]"
            aria-label="Landing navigation"
          >
            <a href="#guarantees" className="hover:text-[#9cd9dc] transition-colors">
              Security Guarantees
            </a>
            <a href="#interactive-showcase" className="hover:text-[#9cd9dc] transition-colors">
              Interactive Scene
            </a>
            <a href="#workflow" className="hover:text-[#9cd9dc] transition-colors">
              How It Works
            </a>
            <a href="#architecture" className="hover:text-[#9cd9dc] transition-colors">
              Architecture
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <UiverseButton size="sm" onDark onClick={() => onNavigateAuth('login')}>
              Sign in
            </UiverseButton>
            <UiverseButton size="sm" variant="primary" onDark onClick={() => onNavigateAuth('signup')}>
              Sign up
            </UiverseButton>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero */}
        <section className="relative bg-gradient-to-b from-[#050c11] via-[#07131b] to-[#050c11] border-b border-[#d8dcd5]/20 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[780px] h-[360px] rounded-full bg-[#9cd9dc]/10 blur-3xl"
          />
          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0a1a22] border border-[#9cd9dc]/35 text-[#9cd9dc] text-xs font-mono uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5 text-[#9cd9dc] shrink-0" aria-hidden="true" />
                <span>Server-Enforced Confidentiality · Guarantees G1–G5</span>
              </div>

              <h1 className="mt-5 text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight text-[#f6f1ea] leading-[1.12] [text-wrap:balance]">
                Share confidential documents{' '}
                <span className="italic font-serif font-normal text-[#9cd9dc]">
                  without giving up control.
                </span>
              </h1>

              <p className="mt-5 text-base sm:text-lg text-[#cbd5db] leading-relaxed max-w-2xl">
                TrustVault keeps every uploaded file private until explicitly shared. Permissions are verified on every request, revocations take effect immediately across every link, and every security event is recorded in a hash-chained append-only ledger.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <UiverseButton variant="primary" onDark onClick={() => onNavigateAuth('signup')}>
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    stroke="currentColor"
                    strokeWidth="2"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                  </svg>
                  <span>Create free account</span>
                </UiverseButton>
                <UiverseButton onDark onClick={() => onNavigateAuth('login')}>
                  <span>Sign in to vault</span>
                </UiverseButton>
              </div>

              <ul className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-8 border-t border-[#d8dcd5]/20 text-sm text-[#dbe4e8]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#9cd9dc] shrink-0" aria-hidden="true" />
                  <span>Private by default</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#9cd9dc] shrink-0" aria-hidden="true" />
                  <span>Instant link revocation</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#9cd9dc] shrink-0" aria-hidden="true" />
                  <span>Verified audit chain</span>
                </li>
              </ul>
            </div>

            {/* Server Request Enforcement Overview Card */}
            <div className="lg:col-span-5">
              <div className="rounded-lg border border-[#9cd9dc]/30 bg-[#0a171e] p-6 sm:p-7 shadow-2xl">
                <div className="flex items-center justify-between border-b border-[#d8dcd5]/20 pb-4">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#9cd9dc]" aria-hidden="true" />
                    <span className="text-sm font-semibold text-[#f4efe8]">Request Enforcement Pipeline</span>
                  </div>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#0f2933] text-[#9cd9dc] border border-[#9cd9dc]/40">
                    FAIL-CLOSED
                  </span>
                </div>

                <div className="mt-5 space-y-4">
                  {PIPELINE_CHECKS.map((item) => (
                    <div key={item.step} className="flex items-start gap-3">
                      <span className="font-mono text-xs font-semibold text-[#9cd9dc] bg-[#0f2933] border border-[#9cd9dc]/30 px-2 py-1 rounded shrink-0">
                        {item.step}
                      </span>
                      <div>
                        <p className="text-sm font-medium text-[#f4efe8]">{item.label}</p>
                        <p className="text-xs text-[#b7c5ca] mt-0.5">{item.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-6 pt-4 border-t border-[#d8dcd5]/20 flex items-center justify-between text-xs text-[#c3d0d4]">
                  <span>Ready to protect your documents?</span>
                  <button
                    type="button"
                    onClick={() => onNavigateAuth('signup')}
                    className="inline-flex items-center gap-1 font-medium text-[#9cd9dc] hover:text-white transition-colors cursor-pointer"
                  >
                    <span>Get started</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ThreeUI SectionVantaRiftGameplay Interactive Showcase */}
        <section id="interactive-showcase" className="py-12 sm:py-16 bg-[#050c11] border-b border-[#d8dcd5]/20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-mono uppercase tracking-widest text-[#9cd9dc]">
                  Vanta Rift · Interactive System Tabs
                </p>
                <h2 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-[#f6f1ea]">
                  Explore, command, and verify in real time
                </h2>
              </div>
              <p className="text-xs font-mono uppercase tracking-wider text-[#b7c5ca]">
                Keyboard navigable · ArrowLeft / ArrowRight / Home / End
              </p>
            </div>

            <div className="shader-frame w-full h-[860px] sm:h-[820px] lg:h-[740px] rounded-lg overflow-hidden border border-[#9cd9dc]/25 bg-[#050c11] shadow-2xl">
              <SectionVantaRiftGameplay />
            </div>
          </div>
        </section>

        {/* Core Security Guarantees */}
        <section id="guarantees" className="py-16 sm:py-20 bg-[#071118] border-b border-[#d8dcd5]/20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-wider text-[#9cd9dc] font-semibold">
                Security Guarantees
              </p>
              <h2 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-[#f6f1ea]">
                Enforced on the server, verified on every request
              </h2>
              <p className="mt-3 text-[#c7d3d8] leading-relaxed">
                Authorization and audit controls live in the backend policy engine—never hidden behind UI-only checks.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {GUARANTEES.map((item) => {
                const Icon = item.icon;
                return (
                  <article
                    key={item.code}
                    className="border border-[#9cd9dc]/25 rounded-lg p-6 bg-[#0b1922] hover:border-[#9cd9dc]/55 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-[#0f2933] border border-[#9cd9dc]/30 text-[#9cd9dc]">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-[#102631] text-[#9cd9dc] border border-[#9cd9dc]/25">
                        {item.code}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-[#f4efe8]">{item.title}</h3>
                    <p className="mt-2 text-sm text-[#c7d3d8] leading-relaxed">{item.description}</p>
                  </article>
                );
              })}

              <article className="border border-[#9cd9dc]/45 rounded-lg p-6 bg-[#0e222d] text-[#f4efe8] flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="inline-flex items-center justify-center w-9 h-9 rounded-md bg-[#08151d] border border-[#9cd9dc]/40 text-[#9cd9dc]">
                      <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-[#08151d] text-[#9cd9dc] border border-[#9cd9dc]/30">
                      FAIL-CLOSED
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-white">No existence oracles</h3>
                  <p className="mt-2 text-sm text-[#d2dde1] leading-relaxed">
                    Unshared and nonexistent document IDs return identical 403 responses so unauthorized callers cannot probe whether a file exists.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateAuth('signup')}
                  className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-[#9cd9dc] hover:text-white transition-colors cursor-pointer"
                >
                  <span>Open your private vault</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </article>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="workflow" className="py-16 sm:py-20 bg-[#050c11] border-b border-[#d8dcd5]/20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-mono uppercase tracking-wider text-[#9cd9dc] font-semibold">
                Workflow
              </p>
              <h2 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-[#f6f1ea]">
                From upload to verified audit proof in three steps
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-3 gap-6">
              {WORKFLOW_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="bg-[#0b1922] border border-[#9cd9dc]/25 rounded-lg p-6"
                  >
                    <div className="flex items-center justify-between mb-4">
                      <span className="font-mono text-xs font-semibold text-[#9cd9dc] bg-[#0f2933] border border-[#9cd9dc]/30 px-2.5 py-1 rounded">
                        STEP {item.step}
                      </span>
                      <Icon className="w-5 h-5 text-[#9cd9dc]/75" aria-hidden="true" />
                    </div>
                    <h3 className="text-base font-semibold text-[#f4efe8]">{item.title}</h3>
                    <p className="mt-2 text-sm text-[#c7d3d8] leading-relaxed">{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Architecture & Call to Action */}
        <section id="architecture" className="py-16 sm:py-20 bg-[#071118]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5">
                <p className="text-xs font-mono uppercase tracking-wider text-[#9cd9dc] font-semibold">
                  Architecture
                </p>
                <h2 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-[#f6f1ea]">
                  Built for provable access control
                </h2>
                <p className="mt-3 text-[#c7d3d8] leading-relaxed">
                  Every layer—from credential hashing and CSRF validation to SQLite write triggers and sandboxed previews—is engineered to fail closed and preserve evidence.
                </p>
                <div className="mt-6 flex flex-wrap gap-4">
                  <UiverseButton variant="primary" onDark onClick={() => onNavigateAuth('signup')}>
                    Sign up
                  </UiverseButton>
                  <UiverseButton onDark onClick={() => onNavigateAuth('login')}>
                    Sign in
                  </UiverseButton>
                </div>
              </div>

              <div className="lg:col-span-7 border border-[#9cd9dc]/25 rounded-lg divide-y divide-[#d8dcd5]/15 bg-[#0b1922]">
                {ARCHITECTURE_SPECS.map((spec) => (
                  <div
                    key={spec.label}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                  >
                    <span className="text-sm font-medium text-[#d2dde1]">{spec.label}</span>
                    <span className="font-mono text-xs sm:text-sm text-[#9cd9dc]">{spec.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#050c11] text-[#b7c5ca] border-t border-[#d8dcd5]/20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm">
          <div className="flex items-center gap-2 text-[#f4efe8]">
            <ShieldCheck className="w-4 h-4 text-[#9cd9dc] shrink-0" aria-hidden="true" />
            <span className="font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              TrustVault
            </span>
            <span className="text-[#9bb0b6]">· Server-enforced document vault</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onNavigateAuth('login')}
              className="text-[#d2dde1] hover:text-[#9cd9dc] transition-colors cursor-pointer"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onNavigateAuth('signup')}
              className="text-[#d2dde1] hover:text-[#9cd9dc] transition-colors cursor-pointer"
            >
              Sign up
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
