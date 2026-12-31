import { motion } from "framer-motion";
import { PageLayout, PageHero } from "@/components/PageLayout";
import { MarkdownContent } from "@/components/MarkdownContent";
import { SEOHead } from "@/components/SEOHead";
import { useStaticPage } from "@/hooks/useStaticPage";
import { generateLegalPageSchema } from "@/utils/seoHelpers";

const fallback = {
  hero: { title: "Refund Policy", subtitle: "Credits & Payments", description: "Our policy on credit purchases and refunds." },
  content: `# Refund Policy

**Last updated: December 3, 2026**

## No Refunds

All credit purchases on GenofX are **final and non-refundable**, with one exception described below.

Every GenofX service — Hosting, Functions, Pages, Database, and Storage — is fully available on the **free tier**. You can build and ship real projects and evaluate the entire platform before you ever load a credit. Because nothing is hidden behind payment, there is no "trial" to refund: you only buy credits once you already know the product works for you.

Credits never expire, there is no subscription to cancel, and there is no recurring charge to dispute. You buy credits once, use them at your pace, and top up when you choose.

## The one exception: payment errors

If you were charged incorrectly because of a **payment error on our side** — a duplicate charge, a wrong amount, or a billing bug — we will correct it (as account credits, or a reversal for a confirmed duplicate charge). This is the only case where a refund applies. It does not cover dissatisfaction, expected usage, or user mistakes.

## Why this works

- **Everything is in the free tier.** There is no feature you must pay to try, so there is no reason to buy before you are sure.
- **Credits never expire.** Your balance persists indefinitely — no deadline pressure, nothing to lose by waiting.
- **No lock-in.** There is nothing to cancel; credits simply sit in your account until you use them.

## Billing errors

If you believe you were charged incorrectly (duplicate payment, wrong amount, system error):

1. Email **billing@genofx.com** within 7 days of the charge.
2. Include your account email and the payment receipt.
3. We investigate and issue a correction within 2 business days.

Confirmed billing errors are corrected with account credits (or a reversal of a duplicate charge).

## Storage charges

Storage is metered monthly from your credit balance ($0.08/GB/month). If your balance reaches $0:
- Services pause — no data loss.
- You get a 30-day grace period to top up.
- We send you a warning at least 7 days before any cleanup of unused storage.
- Cleanup happens only after the 30-day grace period ends, and never without that warning.

## Chargebacks

Filing a chargeback or payment dispute instead of contacting us first will result in immediate account suspension. Reach out to us — if it was our mistake, we fix it.

## Contact

- **Billing issues**: billing@genofx.com
- **General support**: support@genofx.com
`
};

export default function RefundPolicy() {
  const { hero, content, seo: pageSeo } = useStaticPage("refund-policy", fallback);

  const seoMetadata = {
    title: pageSeo?.title || "Refund Policy - GenofX",
    description: pageSeo?.description || "GenofX Refund Policy. All credit purchases are final and non-refundable. Credits never expire.",
    keywords: pageSeo?.keywords || ["refund", "refund policy", "no refunds", "credits", "payments"],
    canonical: "https://genofx.com/refund-policy",
    ogTitle: pageSeo?.title || "Refund Policy - GenofX",
    ogDescription: pageSeo?.description || "All credit purchases are final and non-refundable.",
    ogType: "website",
    ogUrl: "https://genofx.com/refund-policy",
    robots: pageSeo?.noindex ? "noindex, nofollow" : "index, follow"
  };

  const schema = generateLegalPageSchema({
    title: seoMetadata.title,
    description: seoMetadata.description,
    url: "https://genofx.com/refund-policy",
    datePublished: "2026-04-13",
    dateModified: "2026-08-23"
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
