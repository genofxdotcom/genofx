import { motion } from "framer-motion";
import { PageLayout, PageHero } from "@/components/PageLayout";
import { MarkdownContent } from "@/components/MarkdownContent";
import { SEOHead } from "@/components/SEOHead";
import { useStaticPage } from "@/hooks/useStaticPage";
import { generateLegalPageSchema } from "@/utils/seoHelpers";

const fallback = {
  hero: { title: "Privacy Policy", subtitle: "Your Privacy Matters", description: "How we collect, use, and protect your data." },
  content: `# Privacy Policy

**Last updated: December 3, 2026**

GenofX ("we", "us", "our") operates genofx.com, dash.genofx.com, apps.genofx.com, and related services (the "Service"). This policy explains how we collect, use, and protect your personal information.

## 1. Information We Collect

### Account Information
- Email address (required for signup)
- Username and display name
- Password (hashed, never stored in plain text)
- Payment information (processed by Polar.sh — we never see your card number)

### Usage Data
- Compute usage (function invocations, job steps)
- Storage usage (file sizes, not file contents)
- Pages visited within the dashboard

### Technical Data
- IP address, browser type, device type
- GenofX page analytics, run on Cloudflare Workers (aggregated)

## 2. How We Use Your Information

- **Provide the Service**: Run cloud apps and store files
- **Billing**: Calculate usage, process payments via Polar.sh, enforce plan limits
- **Security**: Detect abuse, prevent fraud, block unauthorized access
- **Improvement**: Understand usage patterns to improve features (aggregated, anonymized)
- **Communication**: Send account emails (verification, password resets, workspace invitations, service alerts)

We do NOT sell your personal data to third parties. Ever.

## 3. Data Storage

- **Files, site content and databases**: Cloudflare R2 (object storage) and Cloudflare Durable Objects (SQLite databases), encrypted at rest, isolated per user
- **Account and platform data**: AWS RDS PostgreSQL in ap-south-1 (Mumbai), encrypted at rest, TLS in transit
- **Code execution (Functions and Workers)**: AWS Lambda (us-east-1, N. Virginia), ephemeral and stateless
- **Hosted apps**: AWS EC2 instances in ap-south-1, with their own isolated containers
- **Builds**: AWS Fargate Spot, ephemeral, destroyed after each build
- **Regions**: Cloudflare services run on its global network; AWS services are as listed above

## 4. Third-Party Services

| Service | Purpose | Data Shared |
|---|---|---|
| Polar.sh | Payment processing | Email, plan selection, payment details (handled by Polar) |
| AWS (SES) | Account emails (verification, password reset, invitations) | Recipient address and the account email content |
| Cloudflare | Storage (R2), databases (Durable Objects), Workers, DNS, GenofX page analytics | Files, database contents, IP address, request data |
| AWS (EC2, Lambda, Fargate, RDS) | Hosted apps, functions, builds, platform database | Your code, usage data, account data |
| GitHub / GitLab | Git builds and repository access | Repository access tokens you connect; code is read only for builds you start |

## 5. Your Rights

- **Access**: Request a copy of your data via support@genofx.com
- **Deletion**: Delete your account from Settings > Account > Delete. Data removed within 30 days.
- **Portability**: Download your files anytime via the File Manager
- **Opt-out**: Unsubscribe from marketing emails anytime

## 6. Data Retention

- Account data: Retained while account is active + 30 days after deletion
- Usage logs: 90 days
- Payment records: 7 years (legal requirement)

## 7. Security

- All data encrypted in transit (TLS 1.2+) and at rest (AES-256)
- Passwords hashed with scrypt, using a per-user salt
- Per-user storage isolation (no cross-access possible)
- Regular security reviews

## 8. Children

GenofX is not intended for users under 18. We do not knowingly collect data from anyone under 18.

## 9. Changes

We may update this policy. Material changes will be communicated via email to registered users. Continued use after changes constitutes acceptance.

## 10. Contact

- **Privacy inquiries**: privacy@genofx.com
- **General support**: support@genofx.com
- **Data deletion requests**: support@genofx.com with subject "Data Deletion Request"
`
};

export default function Privacy() {
  const { hero, content, seo: pageSeo } = useStaticPage("privacy", fallback);

  const seoMetadata = {
    title: pageSeo?.title || "Privacy Policy - GenofX",
    description: pageSeo?.description || "GenofX Privacy Policy. Learn how we collect, use, and protect your personal data.",
    keywords: pageSeo?.keywords || ["privacy", "privacy policy", "data protection", "gdpr", "ccpa"],
    canonical: "https://genofx.com/privacy",
    ogTitle: pageSeo?.title || "Privacy Policy - GenofX",
    ogDescription: pageSeo?.description || "GenofX Privacy Policy",
    ogType: "website",
    ogUrl: "https://genofx.com/privacy",
    robots: pageSeo?.noindex ? "noindex, nofollow" : "index, follow"
  };

  const schema = generateLegalPageSchema({
    title: seoMetadata.title,
    description: seoMetadata.description,
    url: "https://genofx.com/privacy",
    datePublished: "2026-04-13",
    dateModified: "2026-04-13"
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
