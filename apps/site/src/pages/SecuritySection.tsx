/**
 * SecuritySection — the trust section of the landing page.
 * Static by design: no hover or motion on the controls, so the page reads as a statement, not a demo.
 * Every claim here matches what the platform does today. Compliance is stated honestly: certifications are
 * not held yet and are shown as roadmap.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import {
  LockPasswordIcon as LockPassword,
  ShieldKeyIcon as ShieldKey,
  ServerStack01Icon as ServerStack,
  Key01Icon as Key,
  FileSecurityIcon as FileSecurity,
  ShieldEnergyIcon as ShieldEnergy,
  SecurityCheckIcon as SecurityCheck,
  ShieldUserIcon as ShieldUser,
  LinkSquare01Icon as ExternalLink,
} from '@hugeicons/core-free-icons';

const CONTROLS = [
  { icon: LockPassword, title: 'Encrypted credentials', body: 'Connector credentials are encrypted with AES-256-GCM and decrypted only when they are used.' },
  { icon: ShieldKey, title: 'HTTPS everywhere', body: 'Every app, function and API endpoint is served over TLS.' },
  { icon: ServerStack, title: 'Isolated workloads', body: 'Hosted apps run in their own containers. Each function runs in its own Lambda.' },
  { icon: Key, title: 'Secrets per resource', body: 'Choose exactly which apps and functions receive each secret.' },
  { icon: FileSecurity, title: 'Audit trail', body: 'Every build and deploy keeps its full log, with the commit it came from.' },
  { icon: ShieldEnergy, title: 'Rate limits', body: 'Per-user and per-IP limits on the API protect against abuse and runaway loops.' },
  { icon: SecurityCheck, title: 'Self-refreshing access', body: 'GitHub and GitLab tokens refresh automatically, so deploys keep working without manual re-linking.' },
  { icon: ShieldUser, title: 'Admin by role', body: 'Administrative actions require a verified admin role. Nothing is open by default.' },
];

const COMPLIANCE = [
  { tag: 'GDPR', status: 'In place', body: 'Our privacy policy covers access, export and deletion requests. Processing is limited to what the service needs.' },
  { tag: 'SOC 2 Type II', status: 'Roadmap', body: 'Controls are being documented. We will not claim the report until an auditor issues it.' },
  { tag: 'ISO 27001', status: 'Roadmap', body: 'Planned after the first enterprise customers. No certification is held today.' },
];

export function SecuritySection() {
  return (
    <section className="relative overflow-hidden bg-[hsl(0_0%_15%)] px-6 py-24 text-white">
      {/* static brand rule: purple and cosmic red, no animation */}
      <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#6E1AF4] to-transparent" />
      <div aria-hidden className="absolute inset-x-0 top-0 h-px translate-y-px bg-gradient-to-r from-transparent via-[#FF2D55]/70 to-transparent" />

      <div className="mx-auto max-w-6xl">
        <div className="grid gap-10 md:grid-cols-[1.1fr_1fr] md:items-end">
          <div>
            <p className="inline-flex items-center gap-2 rounded-md bg-[#6E1AF4] px-3 py-1 text-sm font-semibold text-white">
              <HugeiconsIcon icon={LockPassword} className="h-4 w-4" /> Security
            </p>
            <h2 className="mt-6 text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
              Your code and data stay yours.
            </h2>
          </div>
          <p className="text-lg leading-relaxed text-white/75">
            Every workload runs isolated. Every secret is stored encrypted. Every build and deploy keeps a log you can read.
            Below is exactly what is in place today, and what is still on the roadmap.
          </p>
        </div>

        <div className="mt-14 grid gap-px overflow-hidden rounded-2xl bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {CONTROLS.map((c) => (
            <div key={c.title} className="flex flex-col gap-5 bg-[hsl(0_0%_18%)] p-7">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#6E1AF4]/20 text-[#B99BFF] ring-1 ring-[#6E1AF4]/50">
                <HugeiconsIcon icon={c.icon} className="h-6 w-6" />
              </span>
              <div className="grid gap-2">
                <h3 className="text-xl font-semibold">{c.title}</h3>
                <p className="text-base leading-relaxed text-white/70">{c.body}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-14">
          <h3 className="text-2xl font-semibold">Compliance</h3>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {COMPLIANCE.map((c) => (
              <div key={c.tag} className="rounded-2xl bg-white/[0.04] p-6 ring-1 ring-white/10">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-lg font-semibold">{c.tag}</span>
                  <span className={`rounded-md px-2.5 py-1 text-sm font-medium ${c.status === 'In place' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-[#FF2D55]/15 text-[#FF8FA5]'}`}>{c.status}</span>
                </div>
                <p className="mt-3 text-base leading-relaxed text-white/70">{c.body}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12">
          <a href="/security" className="inline-flex items-center gap-2 text-lg font-semibold text-white underline decoration-[#FF2D55] decoration-2 underline-offset-8">
            Read the full security overview <HugeiconsIcon icon={ExternalLink} className="h-4 w-4" />
          </a>
        </div>
      </div>
    </section>
  );
}
