import { motion } from "framer-motion";
import { HugeiconsIcon } from '@hugeicons/react';
import { Rocket01Icon as Rocket } from '@hugeicons/core-free-icons';
import { Button } from "@/components/ui/button";
import { homePageData } from "@/data/homeData";

export const FinalCTA = () => {
  const content = homePageData.finalCTA;
  const siteData = homePageData;

  return (
    <section className="py-32 relative overflow-hidden" style={{
      background: `
        radial-gradient(ellipse 45% 50% at 20% 30%, #2a1248 0%, transparent 65%),
        radial-gradient(ellipse 50% 40% at 70% 75%, #6e1af4 0%, transparent 55%),
        radial-gradient(ellipse 55% 35% at 80% 20%, #3b1177 0%, transparent 60%),
        radial-gradient(ellipse 40% 55% at 40% 85%, #1a0833 0%, transparent 65%),
        radial-gradient(ellipse 35% 45% at 60% 40%, #4a1590 0%, transparent 60%),
        #0a0a0f
      `
    }}>
      {/* SVG noise — dark grain (not white) */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none" xmlns="http://www.w3.org/2000/svg" style={{ opacity: 0.6 }}>
        <filter id="cta-noise" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="4" seed="23" stitchTiles="stitch" result="noise" />
          <feColorMatrix type="saturate" values="0" in="noise" result="grainBW" />
          <feComponentTransfer in="grainBW" result="darkGrain">
            <feFuncR type="table" tableValues="0.4 0" />
            <feFuncG type="table" tableValues="0.4 0" />
            <feFuncB type="table" tableValues="0.4 0" />
          </feComponentTransfer>
          <feBlend in="SourceGraphic" in2="darkGrain" mode="multiply" />
        </filter>
        <rect width="100%" height="100%" filter="url(#cta-noise)" fill="transparent" />
      </svg>

      <div className="container mx-auto px-4 relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 50 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8 }}
          className="max-w-4xl mx-auto text-center"
        >
          {/* Badge */}
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}

            className="inline-flex items-center gap-2 px-6 py-3 rounded-full glass-intense mb-8 border-accent/30"
          >
            <HugeiconsIcon icon={Rocket} className="w-5 h-5 text-accent"  />
            <span className="font-semibold">{content.title}</span>
          </motion.div>

          {/* Headline */}
          <motion.h2
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}

            className="text-6xl md:text-7xl lg:text-8xl font-display font-semibold mb-8 leading-tight"
          >
            {siteData.hero.headline}
            <br />
            <span className="text-accent">{siteData.hero.subheadline?.[1] || ""}</span>
            <br />
            {siteData.hero.subheadline?.[0] || ""}
          </motion.h2>

          {/* Subheadline */}
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}

            className="text-xl md:text-2xl text-muted-foreground mb-12 max-w-3xl mx-auto leading-relaxed"
          >
            {content.description}
          </motion.p>

          {/* CTA Buttons */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}

            className="flex flex-wrap justify-center gap-6"
          >
            <motion.div>
              <Button
                size="lg"
                variant="default"
                className="bg-white hover:bg-white/90 text-black text-xl px-12 py-8 rounded-full font-semibold"
                asChild
              >
                <a href="https://dash.genofx.com/auth/signup">Get Started Free</a>
              </Button>
            </motion.div>
          </motion.div>

          {/* Trust Indicators */}
          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}

            className="mt-16 flex flex-wrap justify-center gap-8 text-sm text-muted-foreground"
          >
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-foreground rounded-full" />
              <span>No credit card required</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-foreground rounded-full" />
              <span>Free forever plan</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-foreground rounded-full" />
              <span>Cancel anytime</span>
            </div>
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
};
