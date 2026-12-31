import { motion, useInView, useScroll, useTransform } from "framer-motion";
import { useRef } from "react";
import { DynamicIcon } from "@/components/DynamicIcon";
import { homePageData } from "@/data/homeData";

export const Features = () => {
  const content = homePageData.features;
  const { title, subtitle, description, items } = content;

  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: "-100px" });

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"]
  });

  return (
    <section ref={ref} className="py-32 relative overflow-hidden">
      {/* Background Elements */}
      <div className="absolute top-1/2 left-0 w-96 h-96 bg-accent/10 rounded-full blur-[150px]" />
      <div className="absolute top-1/3 right-0 w-96 h-96 bg-accent-soft/8 rounded-full blur-[150px]" />

      <div className="container mx-auto px-4 relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 50 }}
          animate={isInView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.8 }}
          className="text-center mb-20"
        >
          <h2 className="text-5xl md:text-6xl font-display font-semibold mb-6">
            {title}
            <br />
            <span className="text-accent">{subtitle}</span>
          </h2>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
            {description}
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {items.map((feature, index) => {
            // Parallax effect: each card moves at a slightly different speed
            const translateY = useTransform(
              scrollYProgress,
              [0, 1],
              [0, (index + 1) * -40] // Different offsets for depth
            );

            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 50 }}
                animate={isInView ? { opacity: 1, y: 0 } : {}}
                style={{ y: translateY }}
                transition={{ delay: index * 0.1, duration: 0.6 }}
                whileHover={{ scale: 1.05, rotateY: 5, zIndex: 10 }}
                className="group relative"
              >
                <div className="glass-intense rounded-2xl p-8 h-full hover-lift relative overflow-hidden group-hover:border-accent/30 transition-colors">
                  {/* Icon */}
                  <div className="w-16 h-16 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center group-hover:bg-accent/20 transition-colors mb-6">
                    <DynamicIcon
                      name={feature.icon}
                      type={(feature as any).iconType}
                      className={(feature as any).iconColor ? "" : "text-accent"}
                      color={(feature as any).iconColor}
                      size={32}
                    />
                  </div>

                  {/* Content */}
                  <h3 className="text-2xl font-display font-semibold mb-3">{feature.title}</h3>
                  <p className="text-muted-foreground leading-relaxed">{feature.description}</p>

                  {/* Hover Arrow */}
                  <motion.div
                    initial={{ opacity: 0, x: -10 }}
                    whileHover={{ opacity: 1, x: 0 }}
                    className="absolute bottom-8 right-8 text-accent text-2xl"
                  >
                    →
                  </motion.div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section >
  );
};
