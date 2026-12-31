import { useState } from "react";
import { PITCH, SITE_TITLE } from "@/lib/pitch";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight02Icon as ChevronRight, Bug01Icon as Bug, Calendar01Icon as Calendar, PackageIcon as Package, PlusSignIcon as Plus, Rocket01Icon as Rocket } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";
import { PageLayout } from "@/components/PageLayout";
import { NoiseBanner } from "@/components/NoiseBanner";
import { SEO } from "@/components/SEO";
import { MarkdownWithTOC } from "@/components/MarkdownWithTOC";
import { SearchInput } from "@/components/SearchInput";
import { Skeleton } from "@/components/ui/skeleton";
import { getChangelogEntries, type ChangelogEntry, getPageSEO } from "@/lib/cms";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";

const getTypeIcon = (type: string) => {
  switch (type) {
    case "major": return <HugeiconsIcon icon={Rocket} className="w-5 h-5 text-accent"  />;
    case "minor": return <HugeiconsIcon icon={Plus} className="w-5 h-5 text-accent"  />;
    case "patch": return <HugeiconsIcon icon={Bug} className="w-5 h-5 text-accent"  />;
    default: return <HugeiconsIcon icon={Package} className="w-5 h-5 text-accent"  />;
  }
};

const ChangelogSkeleton = () => (
  <div className="container mx-auto px-4 py-20">
    <div className="max-w-3xl mx-auto space-y-12">
      <div className="text-center space-y-4">
        <Skeleton className="h-12 w-48 mx-auto" />
        <Skeleton className="h-6 w-64 mx-auto" />
      </div>
      <Skeleton className="h-12 w-full rounded-xl" />
      {[1, 2, 3].map(i => (
        <div key={i} className="flex gap-8">
          <div className="hidden md:flex flex-col items-center gap-2">
            <Skeleton className="w-10 h-10 rounded-full" />
            <Skeleton className="w-1 h-32" />
          </div>
          <div className="flex-1 space-y-4">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

const ChangelogSections = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const { data: seo } = useQuery({ queryKey: ["seo", "changelog"], queryFn: () => getPageSEO("changelog") });
  const { data: releases = [], isLoading: isLoadingChangelog } = useQuery({ 
    queryKey: ["changelog"], 
    queryFn: getChangelogEntries 
  });

  const filteredReleases = releases.filter(r => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return r.title.toLowerCase().includes(q) || r.content.toLowerCase().includes(q) || r.version.toLowerCase().includes(q);
  });

  if (isLoadingChangelog) {
    return (
      <PageLayout solidBg>
        <ChangelogSkeleton />
      </PageLayout>
    );
  }

  return (
    <PageLayout solidBg>
      <SEO 
        title={seo?.title || "Changelog"} 
        description={seo?.description || PITCH} 
      />
      
      <NoiseBanner color="#166534" title="Changelog" pattern={5} subtitle="Stay up to date with the latest improvements and new features" />

      <div className="pt-12 pb-8">
        <div className="container mx-auto px-4">
          <div className="max-w-md mx-auto">
            <SearchInput 
              value={searchQuery} 
              onChange={setSearchQuery} 
              placeholder="Search releases..." 
            />
          </div>
        </div>
      </div>

      <section className="pb-32">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            <div className="relative space-y-16">
              {/* Vertical line */}
              <div className="absolute left-[20px] md:left-[50%] top-0 bottom-0 w-px bg-border md:-translate-x-[0.5px]" />

              {filteredReleases.map((release, index) => (
                <motion.div
                  key={release.id}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: index * 0.1 }}
                  className={cn(
                    "relative flex flex-col md:flex-row gap-8 items-start",
                    index % 2 === 0 ? "md:flex-row-reverse" : ""
                  )}
                >
                  {/* Timeline Point */}
                  <div className="absolute left-[20px] md:left-[50%] top-2 w-10 h-10 -translate-x-1/2 rounded-full glass border border-accent/20 flex items-center justify-center z-10 bg-background">
                    {getTypeIcon(release.type)}
                  </div>

                  {/* Content Card */}
                  <div className={cn(
                    "flex-1 w-full pl-12 md:pl-0",
                    index % 2 === 0 ? "md:text-right" : "md:text-left"
                  )}>
                    <div className={cn(
                      "flex flex-col gap-1 mb-4",
                      index % 2 === 0 ? "md:items-end" : "md:items-start"
                    )}>
                      <span className="text-accent font-mono text-sm font-semibold bg-accent/10 px-3 py-1 rounded-full">
                        v{release.version}
                      </span>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground mt-2">
                        <HugeiconsIcon icon={Calendar} className="w-4 h-4"  />
                        {release.date}
                      </div>
                    </div>

                    <div className="glass-intense rounded-3xl p-8 border border-white/5 shadow-2xl hover:border-accent/20 transition-all group">
                      <h2 className="text-2xl font-semibold mb-4 group-hover:text-accent transition-colors">
                        {release.title}
                      </h2>
                      <div className={cn(
                        "prose prose-invert max-w-none text-muted-foreground",
                        index % 2 === 0 ? "text-right" : "text-left"
                      )}>
                        <MarkdownWithTOC content={release.content} />
                      </div>
                    </div>
                  </div>

                  {/* Spacer for MD screens to center things */}
                  <div className="hidden md:block flex-1" />
                </motion.div>
              ))}
            </div>

            {filteredReleases.length === 0 && (
              <div className="text-center py-20">
                <p className="text-muted-foreground">No releases found matching your search.</p>
              </div>
            )}
          </div>
        </div>
      </section>
    </PageLayout>
  );
};

export default function Changelog() { return <ChangelogSections />; }
