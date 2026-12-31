import { motion } from "framer-motion";
import { PageLayout, PageHero } from "@/components/PageLayout";
import { DynamicIcon } from "@/components/DynamicIcon";
import ReactMarkdown from "react-markdown";
import { SEO } from "@/components/SEO";
import { aboutPageData } from "@/data/aboutData";
import { TweetCard, FOUNDER_TWEET } from "@/components/TweetCard";

export default function About() {
  const data = aboutPageData;
  const hero = aboutPageData.hero;
  const seo = aboutPageData.seo;

  return (
    <PageLayout>
      <SEO
        title={seo.title}
        description={seo.description}
      />
      <PageHero {...hero} />

      {/* Mission */}
      <section className="pb-20">
        <div className="container mx-auto px-4 max-w-3xl text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="glass rounded-2xl p-8 md:p-12"
          >
            <h2 className="text-2xl font-semibold mb-4">{data.mission.title}</h2>
            <p className="text-muted-foreground text-lg leading-relaxed">
              {data.mission.content}
            </p>
          </motion.div>
        </div>
      </section>

      {/* Values */}
      <section className="py-20 border-t border-border">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl font-semibold text-center mb-12">Our Values</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-5xl mx-auto">
            {data.values.map((value: any, index: number) => (
              <motion.div
                key={value.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                className="glass rounded-xl p-6 text-center"
              >
                <div className="w-12 h-12 rounded-full bg-card flex items-center justify-center mx-auto mb-4">
                  <DynamicIcon
                    name={value.icon}
                    customIcon={value.customIcon || undefined}
                    size={24}
                  />
                </div>
                <h3 className="font-semibold mb-2">{value.title}</h3>
                <p className="text-sm text-muted-foreground">{value.description}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-24 border-t border-border">
        <div className="container mx-auto px-4">
          <div className="flex flex-col items-center gap-6 max-w-lg mx-auto text-center">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
            >
              <h2 className="text-3xl font-display font-semibold mb-2">From the founder</h2>
              <p className="text-muted-foreground mb-8">The reason GenofX exists.</p>
              <TweetCard tweet={FOUNDER_TWEET} className="mx-auto w-full max-w-sm" hideEngagement />
            </motion.div>
          </div>
        </div>
      </section>

      {(() => {
        const showIn = String((data as any).logs?.showIn || "dev");
        const envOk = showIn === "all" || (showIn === "dev" && import.meta.env.DEV) || (showIn === "prod" && import.meta.env.PROD);
        const enabled = (data as any).logs?.enabled !== false;
        const items = Array.isArray((data as any).logs?.items) ? (data as any).logs.items : [];
        const limit = Math.max(0, Number((data as any).logs?.limit ?? 5));
        return enabled && envOk && items.length > 0 ? (
          <section className="py-20 border-t border-border">
            <div className="container mx-auto px-4 max-w-4xl">
              <h2 className="text-3xl font-semibold mb-6">{(data as any).logs?.title || "Logs"}</h2>
              <div className="space-y-3">
                {items.slice(0, limit).map((line: string, i: number) => (
                  <div key={i} className="glass rounded-lg p-4">
                    <code className="block text-xs md:text-sm font-mono text-muted-foreground break-words whitespace-pre-wrap">{line}</code>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null;
      })()}
    </PageLayout>
  );
}

