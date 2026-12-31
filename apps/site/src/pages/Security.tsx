import { motion } from "framer-motion";
import { PageLayout, PageHero } from "@/components/PageLayout";
import { MarkdownContent } from "@/components/MarkdownContent";
import { SEOHead } from "@/components/SEOHead";
import { useStaticPage } from "@/hooks/useStaticPage";
import { generateLegalPageSchema } from "@/utils/seoHelpers";

const fallback = {
  hero: { title: "Security", subtitle: "How we protect you", description: "How GenofX protects every app, function, site, job, database and secret you run on our infrastructure." },
  content: `# Security at GenofX

**Last updated: November 29, 2026**

Security isn't a feature you turn on — it's how GenofX is built. This covers **everything you
run on our infrastructure**: hosted apps, serverless functions, static sites, scheduled jobs,
databases, file storage, and your secrets. Every workload is protected the same
way, by default.

## Every workload is isolated and protected

- **Hosted apps** run as isolated workloads on dedicated nodes, reachable only over HTTPS at their own \`*.genofx.app\` URL. One app cannot reach into another.
- **Serverless functions** execute in sandboxed, stateless runtimes with least-privilege bindings — they get only the database, storage, email and env access you grant, nothing more.
- **Static sites & pages** are served read-only from object storage; there is no server to exploit.
- **Scheduled jobs** run in the same isolated runtime with scoped permissions.
- **Databases & files** are namespaced per account — your collections and buckets are never visible to another tenant.

## Encryption everywhere

- **In transit:** every connection to GenofX — dashboard, API, your deployed apps, functions and sites — is HTTPS/TLS. We send HSTS (\`Strict-Transport-Security\`) so browsers refuse to talk to us over plain HTTP.
- **At rest:** your secrets and environment variables are encrypted with **AES-256-GCM** before they ever touch our database. Files, site content and build artifacts live in encrypted object storage.

## Secrets are write-once, show-once

This is where most platforms get burned. On GenofX:

- A secret's plaintext is encrypted immediately and **never returned** by any API or shown again in the dashboard — you only ever see a masked form (e.g. \`••••1234\`).
- The one and only place a secret is decrypted is at deploy time, when it is injected as an environment variable into **your** workload. It is never readable from the control plane.
- There is no "plain" vs "sensitive" toggle to get wrong — **all** secrets are treated as sensitive, always.

## Tenant isolation

- Every API request is authenticated (JWT) and **scoped to your account**. Ownership is enforced on every resource — apps, functions, pages, databases, files, jobs — so one user can never read or touch another's.
- Workloads are isolated from each other and from our control plane; a bug in one deployed app cannot reach another customer's resources.

## Abuse & resource protection

- **Rate limiting** on the whole API, with a stricter limit on authentication to stop brute-force and credential-stuffing.
- Per-plan quotas and hard stops prevent runaway usage and free-tier resource exhaustion (no surprise bills).
- Passwords are hashed (scrypt) with per-user salts; optional two-factor authentication with attempt limits.

## Access & least privilege

- Programmatic access (API + the GenofX MCP) uses scoped tokens that expose your product resources but **never** billing or account controls.
- Admin/console access is gated behind Cloudflare Access with per-role, per-collection scope.
- Internal infrastructure follows least-privilege: every component — and every deployed workload — holds only the permissions it needs.

## Security program & compliance posture

We're an early-stage company, so instead of paying for certificates we can't yet back, we run a **real security program** mapped to free, verifiable frameworks:

- **NIST Cybersecurity Framework 2.0** — our controls are mapped to Govern / Identify / Protect / Detect / Respond / Recover, and reviewed continuously.
- **GDPR-ready** — per-account data deletion, data-processing agreement templates, and EU data-residency options on request.
- **CIS-style hardening** on every node — key-only SSH (no passwords, no root login), firewall-first networking, and minimal installed packages.
- **SOC 2 Type II & ISO 27001 are on the roadmap** — control-mapping is already structured for it; certification lands as we grow into enterprise customers.

What that means concretely today:

- Every build and deploy is **recorded with full logs and duration** — nothing runs on your account without a trace.
- Platform secrets live in **Cloudflare Secrets Store**; node access keys are rotated per-node and never stored in code.
- Your databases run in **per-tenant containers** — separate instances, separate credentials, no shared database processes.
- We run **continuous security reviews**: every new service ships only after a pass for auth, tenant isolation, secret handling, and billing integrity.

## Your responsibilities

Security is shared. Please:

- Keep your account credentials and API/MCP tokens private — treat tokens like passwords.
- Never commit secrets into code; use the Secrets manager so they're encrypted and injected safely.
- Enable two-factor authentication.
- Report anything suspicious to **security@genofx.com**.

## Reporting a vulnerability

Found a security issue? Email **security@genofx.com** with details and reproduction steps. We
investigate every report, act quickly on genuine issues, and will keep you updated. Please give
us a reasonable window to fix before any public disclosure.
`
};

export default function Security() {
  const { hero, content, seo: pageSeo } = useStaticPage("security", fallback);

  const seoMetadata = {
    title: pageSeo?.title || "Security - GenofX",
    description: pageSeo?.description || "How GenofX protects your account, code, data and secrets: AES-256 encryption, write-once secrets, tenant isolation, rate limiting, and least-privilege access.",
    keywords: pageSeo?.keywords || ["security", "encryption", "secrets", "data protection", "isolation", "GenofX security"],
    canonical: "https://genofx.com/security",
    ogTitle: pageSeo?.title || "Security - GenofX",
    ogDescription: pageSeo?.description || "Encryption everywhere, write-once secrets, tenant isolation, and least-privilege access.",
    ogType: "website",
    ogUrl: "https://genofx.com/security",
    robots: pageSeo?.noindex ? "noindex, nofollow" : "index, follow"
  };

  const schema = generateLegalPageSchema({
    title: seoMetadata.title,
    description: seoMetadata.description,
    url: "https://genofx.com/security",
    datePublished: "2026-10-19",
    dateModified: "2026-11-29"
  });

  return (
    <PageLayout solidBg>
      <SEOHead metadata={seoMetadata} structuredData={schema} />
      <PageHero {...hero} />

      <section className="pb-20">
        <div className="container mx-auto px-4 max-w-3xl">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <MarkdownContent content={content || ""} />
          </motion.div>
        </div>
      </section>
    </PageLayout>
  );
}
