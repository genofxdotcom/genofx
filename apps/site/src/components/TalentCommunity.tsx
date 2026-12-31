import { motion } from "framer-motion";
import { HugeiconsIcon } from '@hugeicons/react';
import { Briefcase01Icon as Briefcase, Calendar01Icon as Calendar, Share01Icon as Share2, Target01Icon as Target, UserMultipleIcon as Users } from '@hugeicons/core-free-icons';
import { Button } from "@/components/ui/button";
import { homePageData } from "@/data/homeData";

const featureIcons = [Users, Briefcase, Share2, Target, Calendar];

export const TalentCommunity = () => {
  const content = homePageData.talentCommunity;

  return (
    <section className="py-32 relative overflow-hidden">
      {/* Purple background glow */}
      <div className="absolute inset-0 bg-accent/5" />
      <div className="absolute top-1/2 left-0 w-96 h-96 bg-accent/15 rounded-full blur-[150px] -translate-y-1/2" />
      <div className="absolute bottom-0 right-1/4 w-64 h-64 bg-accent-soft/15 rounded-full blur-[120px]" />

      <div className="container mx-auto px-4 relative z-10">
        <div className="grid lg:grid-cols-2 gap-16 items-center">
          {/* Visual - Talent Grid */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="relative order-2 lg:order-1"
          >
            <div className="absolute inset-0 bg-accent/20 blur-[80px] rounded-full" />
            <div className="relative grid grid-cols-3 gap-4">
              {[...Array(6)].map((_, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.1 }}
                  whileHover={{ scale: 1.05, y: -5 }}
                  className="glass-intense rounded-2xl p-4 border border-accent/20 hover:border-accent/40 transition-all cursor-pointer"
                >
                  <div className="w-12 h-12 rounded-full bg-accent/20 mb-3 flex items-center justify-center">
                    <HugeiconsIcon icon={Users} className="w-6 h-6 text-accent"  />
                  </div>
                  <div className="h-2 w-3/4 rounded bg-accent/20 mb-2" />
                  <div className="h-2 w-1/2 rounded bg-accent/10" />
                </motion.div>
              ))}
            </div>
          </motion.div>

          {/* Content */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            className="order-1 lg:order-2"
          >
            <span className="inline-block px-4 py-2 rounded-full bg-accent/10 text-accent text-sm font-medium mb-6">
              👥 Community
            </span>
            <h2 className="text-5xl md:text-6xl font-display font-semibold mb-6">
              {content.title}
            </h2>
            <p className="text-2xl text-muted-foreground mb-4">
              {content.subtitle}
            </p>
            <p className="text-lg text-muted-foreground mb-8 leading-relaxed">
              {content.description}
            </p>

            {/* Features List */}
            <ul className="space-y-4 mb-8">
              {content.features.map((feature, index) => {
                const Icon = featureIcons[index % featureIcons.length];
                return (
                  <motion.li
                    key={feature}
                    initial={{ opacity: 0, x: -20 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: index * 0.1 }}
                    className="flex items-center gap-3"
                  >
                    <div className="w-8 h-8 rounded-lg bg-accent/10 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-accent" />
                    </div>
                    <span className="text-foreground">{feature}</span>
                  </motion.li>
                );
              })}
            </ul>

            <Button
              size="lg"
              className="bg-white hover:bg-white/90 text-black font-semibold shadow-lg shadow-accent/25"
              asChild
            >
              <a href={content.cta.href}>
                {content.cta.label}
              </a>
            </Button>
          </motion.div>
        </div>
      </div>
    </section>
  );
};
