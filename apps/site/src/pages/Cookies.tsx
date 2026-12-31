import { motion } from "framer-motion";
import { PageLayout, PageHero } from "@/components/PageLayout";
import { MarkdownContent } from "@/components/MarkdownContent";
import { SEOHead } from "@/components/SEOHead";
import { useStaticPage } from "@/hooks/useStaticPage";
import { generateLegalPageSchema } from "@/utils/seoHelpers";

const fallback = {
  hero: { title: "Cookie Policy", subtitle: "Privacy & Cookies", description: "Our use of cookies and similar technologies." },
  content: `# Cookie Policy

**Last updated: October 11, 2026**

## What Are Cookies

Cookies are small text files stored on your device when you visit a website. They help the site remember your preferences and improve your experience.

## Cookies We Use

### Essential Cookies (Required)

| Cookie | Purpose | Duration |
|---|---|---|
| genofx:token | Authentication session | Until logout |
| genofx:user | Cached user profile | Until logout |
| genofx:user_tier | Plan status (free/enterprise) | Until logout |
| cf_clearance | Cloudflare security verification | 30 minutes |

These are necessary for the Service to function. They cannot be disabled.

### Functional Cookies

| Cookie | Purpose | Duration |
|---|---|---|
| theme | Dark/light mode preference | 1 year |
| sidebar:collapsed | Sidebar state | 1 year |
| profile:* | Cached display preferences | Until logout |

These remember your settings. Disabling them resets preferences on each visit.

### Analytics

We run **GenofX's own page analytics** on Cloudflare Workers. It does not set cookies. It collects:
- Page views (aggregated)
- Country-level geolocation
- Browser/device type
- Referrer

No personal data is collected. No cross-site tracking.

## Third-Party Cookies

| Service | Cookies Set | Purpose |
|---|---|---|
| Cloudflare | cf_clearance, __cf_bm | Security, bot detection |
| Polar.sh (checkout only) | Session cookies | Payment processing |

No other third-party cookies are set during normal use.

## Managing Cookies

You can delete cookies through your browser settings:
- Chrome: Settings > Privacy > Clear browsing data
- Firefox: Settings > Privacy > Cookies
- Safari: Preferences > Privacy > Manage Website Data

Note: Deleting essential cookies will log you out.

## Contact

Questions about cookies: privacy@genofx.com
`
};

export default function Cookies() {
  const { hero, content, seo: pageSeo } = useStaticPage("cookies", fallback);

  const seoMetadata = {
    title: pageSeo?.title || "Cookie Policy - GenofX",
    description: pageSeo?.description || "GenofX Cookie Policy. Learn about cookies we use and how to manage them.",
    keywords: pageSeo?.keywords || ["cookies", "cookie policy", "tracking", "privacy", "consent"],
    canonical: "https://genofx.com/cookies",
    ogTitle: pageSeo?.title || "Cookie Policy - GenofX",
    ogDescription: pageSeo?.description || "GenofX Cookie Policy",
    ogType: "website",
    ogUrl: "https://genofx.com/cookies",
    robots: pageSeo?.noindex ? "noindex, nofollow" : "index, follow"
  };

  const schema = generateLegalPageSchema({
    title: seoMetadata.title,
    description: seoMetadata.description,
    url: "https://genofx.com/cookies",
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
