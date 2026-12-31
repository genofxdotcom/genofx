import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import genofxLogo from "@/assets/genofx-logo.png";
import { DynamicIcon } from "@/components/DynamicIcon";
import { footerData } from "@/data/footerData";
import { useSiteContent } from "@/hooks/useSiteContent";


// X (Twitter) icon component - for when icon is "Twitter" or "X"
const XIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className || "w-5 h-5"}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const footerLinks = {
  Product: [
    { label: "How it works", href: "/how-it-works" },
    { label: "Showcase", href: "/cosmos" },
    { label: "Pricing", href: "/pricing" },
  ],
  Resources: [
    { label: "Documentation", href: "https://docs.genofx.com" },
    { label: "Blog", href: "https://blog.genofx.com" },
    { label: "Changelog", href: "https://genofx.com/changelog" },
    { label: "Community", href: "https://community.genofx.com" },
  ],
  Company: [
    { label: "About", href: "/about" },
    { label: "Contact", href: "mailto:hello@genofx.com" },
    { label: "Privacy", href: "https://genofx.com/privacy" },
    { label: "Terms", href: "https://genofx.com/terms" },
    { label: "Refunds", href: "https://genofx.com/refund-policy" },
    { label: "Cookies", href: "https://genofx.com/cookies" },
    { label: "Security", href: "https://genofx.com/security" },
  ],
};

const SocialIcon = ({ icon, customIcon }: { icon: string; customIcon?: string }) => {
  if (icon === "Twitter" || icon === "X") {
    return <XIcon className="w-5 h-5" />;
  }

  // Map common platform names to Lucide icon names (PascalCase)
  const iconMap: Record<string, string> = {
    "LinkedIn": "Linkedin",
    "GitHub": "Github",
    "YouTube": "Youtube",
    "Facebook": "Facebook",
    "Instagram": "Instagram",
    "Discord": "Discord" // Discord is not in Lucide? Check fallback.
    // Actually Discord IS in Lucide, but let's be safe.
  };

  const validIconName = iconMap[icon] || icon;
  return <DynamicIcon name={validIconName} customIcon={customIcon} size={20} />;
};

export const Footer = () => {
  const { data: siteContent } = useSiteContent();
  // Use CMS-driven socialLinks if available, otherwise fall back to static footerData
  const socialLinks = (siteContent as any)?.socialLinks?.length
    ? (siteContent as any).socialLinks
    : (footerData.socialLinks || []);

  return (
    <footer className="relative overflow-hidden section-divider pt-20 pb-0">
      {/* SVG Filter Definition */}
      <svg width="0" height="0" style={{ position: 'absolute' }}>
        <defs>
          <filter id="logoOutline">
            <feColorMatrix type="saturate" values="1.1" />
            <feGaussianBlur in="SourceGraphic" stdDeviation="0.5" />
            <feFlood floodColor="currentColor" floodOpacity="0.3" result="coloredBg" />
            <feComposite in="coloredBg" in2="SourceGraphic" operator="in" result="outlineOnly" />
            <feGaussianBlur in="outlineOnly" stdDeviation="1.5" result="blurred" />
            <feComposite in="blurred" in2="SourceGraphic" operator="out" result="outline" />
            <feComposite in="SourceGraphic" in2="outline" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" />
          </filter>
        </defs>
      </svg>
      <div className="container mx-auto px-4">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-8 mb-16">
          {/* Logo & Description */}
          <div className="col-span-2">
            <Link to="/">
              <motion.img
                whileHover={{ scale: 1.05 }}
                src={genofxLogo}
                alt="GenofX"
                className="h-8 mb-4 px-1"
                style={{ filter: 'drop-shadow(0 0 2px rgba(0, 0, 0, 0.5)) drop-shadow(1px 1px 2px rgba(0, 0, 0, 0.3))' }}
              />
            </Link>
            <p className="text-muted-foreground mb-6 max-w-xs">
              {footerData.description}
            </p>
            <div className="flex gap-4">
              {Array.from(
                socialLinks
                  .filter((s: any) => s.href && s.href.trim() !== '' && s.href !== '#') // Strict filter: no empty, no hash
                  .reduce((map: Map<string, any>, s: any) => {
                    let key = s.platform.toLowerCase();
                    if (key === 'twitter') key = 'x'; // Normalize Twitter to X

                    // Always overwrite with latest valid entry
                    map.set(key, s);
                    return map;
                  }, new Map())
                  .values()
              ).map((social: any) => (
                <motion.a
                  key={social.platform}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  whileHover={{ scale: 1.2, y: -2 }}
                  className="w-10 h-10 rounded-full glass flex items-center justify-center hover:text-accent hover:border-accent/40 transition-colors border border-transparent"
                  aria-label={social.platform}
                >
                  <SocialIcon icon={social.platform} customIcon={social.customIcon} />
                </motion.a>
              ))}
            </div>
          </div>

          {/* Link Columns */}
          {Object.entries(footerLinks).map(([category, links]) => (
            <div key={category}>
              <h3 className="font-display font-semibold mb-4 text-accent">{category}</h3>
              <ul className="space-y-3">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link
                      to={link.href}
                      className="text-muted-foreground hover:text-cosmic transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom Bar */}
        <div className="flex flex-col md:flex-row justify-between items-center gap-4 pt-8 border-t border-accent/10">
          <p className="text-sm text-muted-foreground">
            © {new Date().getFullYear()} GenofX. All rights reserved.
          </p>
          <div className="flex gap-6 text-sm text-muted-foreground">
            {[
              { label: "Privacy", href: "/privacy" },
              { label: "Terms", href: "/terms" },
              { label: "Refunds", href: "/refund-policy" },
              { label: "Cookies", href: "/cookies" },
              { label: "Security", href: "/security" },
            ].map((item) => (
              <Link key={item.label} to={item.href} className="hover:text-cosmic transition-colors">
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Giant wordmark — spans the full footer width at every breakpoint. The SVG viewBox is
          sized to the text and textLength pins the glyphs to that width, so it scales perfectly
          on mobile with no media queries. Fades into the page and picks up a cosmic-red glow. */}
      <div aria-hidden="true" className="pointer-events-none select-none relative mt-6 sm:mt-10 bg-black">
        {/* Solid black band. The black-hole image shows through the letters only (clipPath = the wordmark text). */}
        <svg viewBox="0 0 1000 232" className="block w-full h-auto" preserveAspectRatio="xMidYMax meet">
          <defs>
            <clipPath id="gx-wordmark-clip">
              <text x="6" y="205" textLength="988" lengthAdjust="spacingAndGlyphs"
                    fontSize="215" fontWeight="800" style={{ fontFamily: 'inherit' }}>GenofX</text>
            </clipPath>
            {/* paper grain: fractal noise, reduced to soft grey on black */}
            <filter id="gx-paper-grain" x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="7" stitchTiles="stitch" />
              <feColorMatrix type="saturate" values="0" />
              <feComponentTransfer>
                <feFuncR type="linear" slope="0.22" intercept="0.16" />
                <feFuncG type="linear" slope="0.22" intercept="0.16" />
                <feFuncB type="linear" slope="0.22" intercept="0.17" />
              </feComponentTransfer>
            </filter>
          </defs>
          <g clipPath="url(#gx-wordmark-clip)">
            <rect x="0" y="0" width="1000" height="232" fill="#0b0b0c" />
            <rect x="0" y="0" width="1000" height="232" filter="url(#gx-paper-grain)" />
          </g>
        </svg>
      </div>
    </footer>
  );
};

