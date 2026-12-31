import { motion, useInView } from "framer-motion";
import { useRef } from "react";
import { DynamicIcon } from "@/components/DynamicIcon";
import { homePageData } from "@/data/homeData";

export const BuiltInTools = () => {
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: "-100px" });
  const content = homePageData.builtInTools;

  return (
    <section ref={ref} className="py-32 relative overflow-hidden">
      {/* Background with purple glow */}
      <div className="absolute top-0 right-0 w-96 h-96 bg-accent/20 rounded-full blur-[180px] opacity-70" />
      <div className="absolute bottom-0 left-0 w-64 h-64 bg-accent/15 rounded-full blur-[120px] opacity-70" />

      <div className="container mx-auto px-4 relative z-10">
        <motion.div
          className="text-center mb-20"
        >
          <h2 className="text-5xl md:text-6xl font-display font-semibold mb-6">
            {content.title}
            <br />
            <span className="text-accent">{content.subtitle}</span>
          </h2>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
            Everything you need, integrated from day one. No setup required.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto auto-rows-auto">
          {content.tools.map((tool, index) => {
            let bentoClass = "col-span-1";
            if (index === 0) bentoClass = "col-span-1 md:col-span-2 lg:col-span-2 md:row-span-2";
            else if (index === 2) bentoClass = "col-span-1 md:col-span-2 lg:col-span-2";

            return (
              <motion.div
                key={tool.title}
                animate={isInView ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
                transition={{ delay: index * 0.1, duration: 0.5 }}
                whileHover={{
                  scale: 1.02,
                  transition: { duration: 0.2 }
                }}
                className={`relative group ${bentoClass}`}
              >
                <div className="relative bg-white/5 backdrop-blur-2xl border border-white/10 rounded-[32px] p-8 h-full w-full overflow-hidden shadow-2xl hover:shadow-[#6e1af4]/20 transition-all duration-500 hover:border-white/20 hover:bg-white/10 flex flex-col">
                  {/* Hover glow from bottom */}
                  <div className="absolute bottom-0 left-0 right-0 h-1/3 bg-gradient-to-t from-[#6e1af4]/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none rounded-b-[32px]" />
                  <div className="relative mb-6 z-10 flex-shrink-0">
                    <div className="w-14 h-14 rounded-2xl bg-[#6e1af4]/10 border border-[#6e1af4]/20 flex items-center justify-center group-hover:scale-110 transition-transform duration-500">
                      <DynamicIcon
                        name={(tool as any).iconType === 'custom' ? undefined : tool.icon}
                        customIcon={(tool as any).iconType === 'custom' ? tool.icon : undefined}
                        className={""}
                        color={(tool as any).iconColor || "#6e1af4"}
                        size={28}
                      />
                    </div>
                  </div>

                  <div className="z-10 flex flex-col flex-grow justify-end">
                    <h3 className={`${index === 0 ? 'text-3xl lg:text-4xl' : 'text-xl lg:text-2xl'} font-display font-semibold mb-3 text-foreground`}>{tool.title}</h3>
                    <p className="text-muted-foreground leading-relaxed line-clamp-3">
                      {tool.description}
                    </p>
                  </div>
                  
                  {/* Subtle gradient glow in the corner of each bento card */}
                  <div className="absolute -bottom-10 -right-10 w-40 h-40 bg-[#6e1af4]/10 blur-[50px] rounded-full z-0 group-hover:bg-[#6e1af4]/20 transition-colors duration-500" />
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
