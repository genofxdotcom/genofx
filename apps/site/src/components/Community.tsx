import { motion } from "framer-motion";
import { DynamicIcon } from "@/components/DynamicIcon";
import { homePageData } from "@/data/homeData";
import { Link } from "react-router-dom";
export const Community = () => {
  const content = homePageData.community;
  const resources = content.resources || [];
  const primary = resources[0];
  const secondary = resources.slice(1, 3);
  return <section className="py-32 relative overflow-hidden">
    {/* Purple background glow */}
    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-accent/10 rounded-full blur-[150px]" />
    <div className="container mx-auto px-4 relative z-10">
      <motion.div initial={{
        opacity: 0,
        y: 30
      }} whileInView={{
        opacity: 1,
        y: 0
      }} viewport={{
        once: true
      }} className="text-center mb-20">
        <h2 className="text-5xl md:text-6xl font-display font-semibold mb-6">
          {content.title} <span className="text-foreground">{content.subtitle}</span>
        </h2>
        <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
          {content.description}
        </p>
      </motion.div>

      {primary && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <motion.div
            initial={{ opacity: 0, y: 40 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            whileHover={{ y: -8 }}
            className="lg:col-span-2 group glass-intense rounded-3xl p-10 hover-lift relative overflow-hidden"
          >
            <Link to={primary.link} className="block h-full">
              <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500"
                style={{ background: "radial-gradient(circle at 80% 20%, rgba(110,26,244,0.16) 0%, transparent 55%)" }}
              />
              <div className="relative">
                <div className="w-20 h-20 rounded-2xl bg-foreground/10 border border-border flex items-center justify-center mb-8">
                  <DynamicIcon name={primary.icon} customIcon={(primary as any).customIcon} className="text-foreground" size={38} />
                </div>
                <h3 className="text-3xl md:text-4xl font-display font-semibold mb-4 group-hover:text-accent transition-colors">
                  {primary.title}
                </h3>
                <p className="text-lg text-muted-foreground leading-relaxed max-w-2xl">
                  {primary.description}
                </p>
                <div className="mt-8 inline-flex items-center gap-2 text-sm font-medium text-foreground/90 group-hover:text-accent transition-colors">
                  Explore now <span className="text-lg">→</span>
                </div>
              </div>
            </Link>
          </motion.div>

          <div className="space-y-6">
            {secondary.map((resource, index) => (
              <motion.div
                key={resource.title}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: index * 0.08 }}
                whileHover={{ y: -6 }}
                className="group glass-intense rounded-2xl p-6 hover-lift relative overflow-hidden"
              >
                <Link to={resource.link} className="block">
                  <div className="w-14 h-14 rounded-xl bg-foreground/10 border border-border flex items-center justify-center mb-4">
                    <DynamicIcon name={resource.icon} customIcon={(resource as any).customIcon} className="text-foreground" size={26} />
                  </div>
                  <h3 className="text-xl font-display font-semibold mb-2 group-hover:text-accent transition-colors">
                    {resource.title}
                  </h3>
                  <p className="text-sm text-muted-foreground leading-relaxed line-clamp-3">
                    {resource.description}
                  </p>
                </Link>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* Live Activity Feed */}

    </div>
  </section>;
};