import { motion } from "framer-motion";
import { PageLayout, PageHero } from "@/components/PageLayout";
import { MarkdownContent } from "@/components/MarkdownContent";
import { SEOHead } from "@/components/SEOHead";
import { useStaticPage } from "@/hooks/useStaticPage";
import { generateLegalPageSchema } from "@/utils/seoHelpers";

const fallback = {
  hero: { title: "Terms of Service", subtitle: "Rules & Guidelines", description: "Please read our terms carefully." },
  content: `# Terms of Service

**Last updated: December 3, 2026**

These Terms of Service ("Terms") govern your use of GenofX ("Service") operated by GenofX ("we", "us").

## 1. Acceptance

By creating an account or using the Service, you agree to these Terms. If you disagree, do not use the Service.

## 2. Accounts

- You must be at least 18 years old
- One account per person (multiple accounts may be terminated)
- You are responsible for your account security
- Provide accurate information during registration
- Notify us immediately of unauthorized access

## 3. Service Description

GenofX provides:
- **Hosting**: Run your own Docker images and Git repositories as always-on apps on our AWS EC2 infrastructure
- **Functions**: Serverless code endpoints on AWS Lambda, with bindings, scheduled (cron) and queue triggers
- **Workers**: Cloudflare-style Workers with bindings, queues, cron triggers, versions and rollback
- **Pages**: Static and framework sites served from genofx.page, with previews and rollback
- **Builds**: Compilation from Git repositories on AWS Fargate Spot, or in your own GitHub Actions / GitLab CI
- **Database**: Real SQLite databases (Cloudflare Durable Objects)
- **File Storage**: Object storage on Cloudflare R2

## 4. Plans & Billing

GenofX is credit-only — there are no subscriptions or recurring charges. You load
credits ($1 = 100 credits), they never expire, and every service bills per use from
that balance.

### Free tier
- Shared compute allowance (e.g. 100K requests/month)
- Storage allowance
- Starter sites and functions
- No credit card required

### Paid usage (credits)
- Hosting, functions, pages, database and storage all draw from one
  credit balance
- You only pay for what you use; see the Pricing page for current meter rates
- Load more credits anytime; unused credits do not expire

Payments are processed by Polar.sh as one-time credit top-ups. There are no
subscriptions or automatic recurring charges.

## 5. Acceptable Use

You may NOT:
- Use the Service for illegal activities
- Mine cryptocurrency on free-tier compute
- Attempt to bypass plan limits, ad displays, or security measures
- Share account credentials
- Upload content that violates intellectual property rights
- Use the Service to attack other systems (DDoS, port scanning, etc.)
- Create multiple free accounts to circumvent limits

Violation may result in immediate account termination without refund.

## 6. Content & Data

- You retain ownership of your files and data
- We do not access your file contents except for automated security scanning
- You grant us license to store and transmit your data as needed to provide the Service

## 7. Uptime & Liability

- We target 99.9% uptime but do not guarantee it
- The Service is provided "as is" without warranty
- We are not liable for data loss, downtime, or indirect damages
- Maximum liability is limited to fees paid in the last 3 months

## 8. Termination

- You may cancel your account anytime from Settings
- We may terminate accounts that violate these Terms
- On termination: data retained for 30 days, then permanently deleted
- Any remaining credit balance stays yours. Credits never expire and are never forfeited, including on termination.

## 9. Changes

We may modify these Terms with 14 days notice via email. Continued use after changes constitutes acceptance.

## 10. Governing Law

These Terms are governed by the laws of [GOVERNING LAW — TO BE CONFIRMED BEFORE LAUNCH]. Disputes shall be resolved in the courts of [VENUE — TO BE CONFIRMED].

## 11. Contact

- **Operator**: [LEGAL NAME AND ADDRESS — TO BE CONFIRMED BEFORE LAUNCH]
- **Legal**: legal@genofx.com
- **Support**: support@genofx.com
`
};

export default function Terms() {
  const { hero, content, seo: pageSeo } = useStaticPage("terms", fallback);

  const seoMetadata = {
    title: pageSeo?.title || "Terms of Service - GenofX",
    description: pageSeo?.description || "GenofX Terms of Service. Legal agreement governing use of our platform.",
    keywords: pageSeo?.keywords || ["terms", "terms of service", "legal", "agreement", "conditions"],
    canonical: "https://genofx.com/terms",
    ogTitle: pageSeo?.title || "Terms of Service - GenofX",
    ogDescription: pageSeo?.description || "GenofX Terms of Service",
    ogType: "website",
    ogUrl: "https://genofx.com/terms",
    robots: pageSeo?.noindex ? "noindex, nofollow" : "index, follow"
  };

  const schema = generateLegalPageSchema({
    title: seoMetadata.title,
    description: seoMetadata.description,
    url: "https://genofx.com/terms",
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
