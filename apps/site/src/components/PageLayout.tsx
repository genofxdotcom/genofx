import { ReactNode } from "react";
import { motion } from "framer-motion";
import { Navbar } from "./Navbar";
import { Footer } from "./Footer";
import { Announcement } from "./Announcement";
import { BackToTop } from "./BackToTop";
import { useAnnouncement } from "@/contexts/AnnouncementContext";
import { useSiteContent } from "@/hooks/useSiteContent";
import { NewsletterForm } from "@/components/NewsletterForm";

interface PageLayoutProps {
  children: ReactNode;
  hideFooter?: boolean;
  /** Reading pages (docs, blog, legal, changelog) set this → opaque bg so the homepage threads don't bleed through text. */
  solidBg?: boolean;
}

export const PageLayout = ({ children, hideFooter = false, solidBg = false }: PageLayoutProps) => {
  const { isVisible } = useAnnouncement();
  const { data: content } = useSiteContent();
  const shouldShowAnnouncement = isVisible && content?.announcement?.enabled;
  const stickyOffset = shouldShowAnnouncement ? 148 : 96;

  return (
    <div className={`min-h-screen text-foreground relative z-10 ${solidBg ? 'bg-background' : 'bg-transparent'}`}>
      <Announcement />
      <div className={shouldShowAnnouncement ? "h-[52px]" : "h-0"} />
      <Navbar />
      <main className="pt-24" style={{ ['--sticky-offset' as any]: `${stickyOffset}px` }}>
        {children}
      </main>
      {!hideFooter && (
        <>
          <section id="newsletter-section" className="py-8 border-t border-b border-border/50 mb-8">
            <div className="container mx-auto px-4">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-8">
                <div>
                  <h3 className="text-xl font-display font-semibold mb-2">Subscribe to our newsletter</h3>
                  <p className="text-muted-foreground">Get product updates, news, and insights.</p>
                </div>
                <NewsletterForm />
              </div>
            </div>
          </section>
          <Footer />
        </>
      )}
      <BackToTop />
    </div>
  );
};

interface PageHeroProps {
  title: string;
  subtitle: string;
  description: string;
}

export const PageHero = ({ title, subtitle, description }: PageHeroProps) => {
  return (
    <section className="py-20 md:py-32">
      <div className="container mx-auto px-4 text-center">
        <motion.span
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-sm uppercase  text-muted-foreground mb-4 block"
        >
          {subtitle}
        </motion.span>
        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-4xl md:text-6xl font-semibold mb-6"
        >
          {title}
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto"
        >
          {description}
        </motion.p>
      </div>
    </section>
  );
};
