import { useState, useEffect, useRef, useMemo } from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft, ArrowRight02Icon as ChevronRight, Cancel01Icon as X, Clock01Icon as Clock, Home01Icon as Home, Menu01Icon as Menu, Search01Icon as Search } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";
import { useParams, Link } from "react-router-dom";
import { PageLayout } from "@/components/PageLayout";
import { NoiseBanner } from "@/components/NoiseBanner";
import { SEO } from "@/components/SEO";
import { MarkdownWithTOC } from "@/components/MarkdownWithTOC";
import { DocsSidebar } from "@/components/docs/DocsSidebar";
import { RelatedArticles } from "@/components/docs/RelatedArticles";
import { Button } from "@/components/ui/button";
import { DynamicIcon } from "@/components/DynamicIcon";
import { KoboyoIcon } from "@/components/KoboyoIcon";
import { type DocCategory, type DocArticle, getPageSEO } from "@/lib/cms";
import { getStaticDocCategories, getStaticDocArticles, getStaticDocArticleBySlug } from "@/lib/staticDocsLoader";
import { useHeadings } from "@/hooks/useHeadings";
import { useQuery } from "@tanstack/react-query";
import { cn } from "@/lib/utils";

import { Skeleton } from "@/components/ui/skeleton";

const DocsListSkeleton = () => (
  <div className="flex min-h-[calc(100vh-4rem)]">
    <div className="hidden lg:block w-64 border-r border-border p-6 space-y-4">
      {[1, 2, 3, 4, 5, 6].map(i => (
        <Skeleton key={i} className="h-6 w-full" />
      ))}
    </div>
    <main className="flex-1 p-8 lg:p-12 max-w-3xl mx-auto w-full">
      <Skeleton className="h-4 w-32 mb-8" />
      <Skeleton className="h-12 w-3/4 mb-6" />
      <Skeleton className="h-6 w-full mb-12" />
      <div className="grid sm:grid-cols-2 gap-4 mb-12">
        {[1, 2, 3, 4].map(i => (
          <Skeleton key={i} className="h-32 w-full rounded-xl" />
        ))}
      </div>
    </main>
  </div>
);

const DocsList = () => {
  const { data: articlesSource = [], isLoading: isLoadingDocs } = useQuery({ 
    queryKey: ["docs-list"], 
    queryFn: getStaticDocArticles 
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  
  const { data: seo } = useQuery({ queryKey: ["seo", "docs"], queryFn: () => getPageSEO("docs") });

  // Full-text search across title, excerpt, and content
  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
    const words = q.split(/\s+/);

    return articlesSource
      .map(article => {
        const titleLower = article.title.toLowerCase();
        const excerptLower = (article.excerpt || "").toLowerCase();
        const contentLower = (article.content || "").toLowerCase();

        // Score: title match = 10, excerpt match = 5, content match = 1
        let score = 0;
        let snippet = "";

        for (const word of words) {
          if (titleLower.includes(word)) score += 10;
          if (excerptLower.includes(word)) score += 5;
          if (contentLower.includes(word)) score += 1;
        }

        // Extract a snippet around the first content match
        if (score > 0 && contentLower.includes(words[0])) {
          const idx = contentLower.indexOf(words[0]);
          const start = Math.max(0, idx - 60);
          const end = Math.min(contentLower.length, idx + 120);
          snippet = (start > 0 ? "..." : "") + 
            (article.content || "").slice(start, end).replace(/[#*`\r\n]/g, " ").trim() + 
            (end < contentLower.length ? "..." : "");
        }

        return { article, score, snippet };
      })
      .filter(r => r.score > 0)
      .sort((a, b) => b.score - a.score);
  }, [searchQuery, articlesSource]);

  // Keyboard shortcut: Ctrl+K or / to focus search
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key === "k") || (e.key === "/" && document.activeElement?.tagName !== "INPUT")) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === "Escape") {
        setSearchQuery("");
        searchInputRef.current?.blur();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  if (isLoadingDocs) {
    return (
      <PageLayout solidBg hideFooter>
        <DocsListSkeleton />
      </PageLayout>
    );
  }

  return (
    <PageLayout solidBg hideFooter>
      <SEO 
        title={seo?.title || "Documentation"} 
        description={seo?.description || "Everything you need to know to get the most out of GenofX."} 
        keywords={seo?.keywords} 
        canonical={seo?.canonical} 
        ogImage={seo?.ogImage} 
        noindex={seo?.noindex} 
      />
      
      <NoiseBanner color="#b91c1c" title="Documentation" pattern={3} subtitle="Everything you need to get started with GenofX" />

      <div className="flex min-h-[calc(100vh-4rem)]">
        {/* Mobile nav toggle */}
        <button
          onClick={() => setMobileNavOpen(!mobileNavOpen)}
          className="lg:hidden fixed bottom-6 right-6 z-50 p-4 rounded-full bg-accent text-accent-foreground shadow-lg"
          aria-label="Toggle documentation menu"
        >
          {mobileNavOpen ? <HugeiconsIcon icon={X} className="w-5 h-5"  /> : <HugeiconsIcon icon={Menu} className="w-5 h-5"  />}
        </button>

        {/* Mobile sidebar overlay */}
        {mobileNavOpen && (
          <div 
            className="lg:hidden fixed inset-0 bg-background/80 backdrop-blur-sm z-40"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        {/* Sidebar */}
        <div className={cn(
          "fixed lg:sticky top-[4rem] lg:top-0 left-0 h-[calc(100vh-4rem)] lg:h-screen z-40 transition-transform duration-300",
          mobileNavOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}>
          <DocsSidebar articles={articlesSource} categories={[]} />
        </div>

        {/* Main content - Welcome screen */}
        <main className="flex-1 p-8 lg:p-12">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-3xl mx-auto"
          >
            {/* Breadcrumb */}
            <nav className="flex items-center gap-2 text-sm text-muted-foreground mb-8">
              <HugeiconsIcon icon={Home} className="w-4 h-4"  />
              <HugeiconsIcon icon={ChevronRight} className="w-3 h-3"  />
              <span className="text-foreground">Documentation</span>
            </nav>

            <h1 className="text-4xl md:text-5xl font-semibold mb-6">
              Welcome to <span className="text-accent">GenofX</span> Docs
            </h1>
            
            <p className="text-xl text-muted-foreground mb-12">
              Everything you need to know to get the most out of GenofX. 
              Browse by category or search for specific topics.
            </p>

            {/* Search Bar */}
            <div className="relative max-w-xl mx-auto mb-12">
              <div className="relative">
                <HugeiconsIcon icon={Search} className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground pointer-events-none"  />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search docs... (Ctrl+K)"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-12 pl-12 pr-4 rounded-xl bg-card ring-1 ring-border/60 focus:ring-accent/40 outline-none text-sm text-foreground placeholder:text-muted-foreground/60 transition-all"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-md hover:bg-muted/50 text-muted-foreground"
                    aria-label="Clear search"
                  >
                    <HugeiconsIcon icon={X} className="w-4 h-4"  />
                  </button>
                )}
              </div>

              {/* Search Results */}
              {searchQuery.trim() && (
                <div className="mt-3 rounded-xl ring-1 ring-border/60 bg-card overflow-hidden max-h-[400px] overflow-y-auto">
                  {searchResults.length === 0 ? (
                    <div className="p-6 text-center text-sm text-muted-foreground flex flex-col items-center gap-2">
                      <KoboyoIcon name="search" className="h-12 w-auto text-muted-foreground/30" />
                      No results for "{searchQuery}"
                    </div>
                  ) : (
                    <div className="divide-y divide-border/30">
                      {searchResults.slice(0, 10).map(({ article, snippet }) => (
                        <Link
                          key={article.id}
                          to={`/docs/${article.id}`}
                          className="block p-4 hover:bg-muted/30"
                          onClick={() => setSearchQuery("")}
                        >
                          <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-accent/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                              <DynamicIcon 
                                name={article.icon || "FileText"} 
                                customIcon={article.customIcon || undefined} 
                                size={16} 
                                className="text-accent"
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <h4 className="text-sm font-medium text-foreground">{article.title}</h4>
                              {snippet && (
                                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{snippet}</p>
                              )}
                            </div>
                          </div>
                        </Link>
                      ))}
                      {searchResults.length > 10 && (
                        <div className="p-3 text-center text-xs text-muted-foreground">
                          {searchResults.length - 10} more results...
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Quick links grid */}
            <div className="grid sm:grid-cols-2 gap-4 mb-12">
              {articlesSource.slice(0, 4).map((article, index) => (
                <motion.div
                  key={article.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.1 }}
                >
                  <Link 
                    to={`/docs/${article.id}`}
                    className="block p-6 rounded-xl bg-card ring-1 ring-border/60 hover:ring-accent/30 group"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center flex-shrink-0">
                        <DynamicIcon 
                          name={article.icon || "FileText"} 
                          customIcon={article.customIcon || undefined} 
                          size={20} 
                          className="text-accent"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold mb-1 group-hover:text-accent transition-colors">
                          {article.title}
                        </h3>
                        <p className="text-sm text-muted-foreground line-clamp-2">
                          {article.excerpt}
                        </p>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              ))}
            </div>

            {/* All docs link */}
            <div className="text-center">
              <p className="text-muted-foreground mb-4">
                Use the sidebar to browse all {articlesSource.length} documentation articles
              </p>
            </div>
          </motion.div>
        </main>
      </div>
    </PageLayout>
  );
};

const DocsArticleSkeleton = () => (
  <div className="flex min-h-[calc(100vh-4rem)]">
    <div className="hidden lg:block w-64 border-r border-border p-6 space-y-4">
      {[1, 2, 3, 4, 5, 6].map(i => (
        <Skeleton key={i} className="h-6 w-full" />
      ))}
    </div>
    <main className="flex-1 p-8 lg:p-12 max-w-4xl mx-auto w-full">
      <Skeleton className="h-4 w-32 mb-8" />
      <Skeleton className="h-10 w-2/3 mb-4" />
      <div className="flex gap-4 mb-8">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="space-y-4">
        {[1, 2, 3, 4, 5, 6, 7, 8].map(i => (
          <Skeleton key={i} className="h-4 w-full" />
        ))}
      </div>
    </main>
    <div className="hidden xl:block w-64 p-6 space-y-4">
      <Skeleton className="h-6 w-24 mb-4" />
      {[1, 2, 3, 4, 5].map(i => (
        <Skeleton key={i} className="h-4 w-full" />
      ))}
    </div>
  </div>
);

export const DocsArticle = () => {
  const { slug } = useParams();
  
  const { data: article, isLoading: isLoadingArticle } = useQuery({
    queryKey: ["doc-article", slug],
    queryFn: () => slug ? getStaticDocArticleBySlug(slug) : Promise.resolve(null),
    enabled: !!slug
  });

  const { data: articlesSource = [] } = useQuery({ 
    queryKey: ["docs-list"], 
    queryFn: getStaticDocArticles 
  });

  const { data: categoriesSource = [] } = useQuery({
    queryKey: ["doc-categories"],
    queryFn: getStaticDocCategories
  });

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const asideRef = useRef<HTMLElement>(null);

  const headings = useHeadings(article?.content || "");

  if (isLoadingArticle) {
    return (
      <PageLayout solidBg hideFooter>
        <DocsArticleSkeleton />
      </PageLayout>
    );
  }

  if (!article) {
    return (
      <PageLayout solidBg>
        <div className="container mx-auto px-4 py-20 text-center">
          <KoboyoIcon name="shrug" className="h-28 w-auto text-muted-foreground/25 mb-6" />
          <h1 className="text-2xl font-semibold mb-4">Article not found</h1>
          <Link to="/docs" className="text-accent hover:underline">
            Back to Documentation
          </Link>
        </div>
      </PageLayout>
    );
  }

  const category = categoriesSource.find(c => c.id === (article?.category || ""));

  // Find prev/next articles
  const currentIndex = articlesSource.findIndex(a => a.id === article.id);
  const prevArticle = currentIndex > 0 ? articlesSource[currentIndex - 1] : null;
  const nextArticle = currentIndex < articlesSource.length - 1 ? articlesSource[currentIndex + 1] : null;

  return (
    <PageLayout solidBg hideFooter>
      <SEO 
        title={article.seoTitle || article.title} 
        description={article.seoDescription || article.excerpt} 
        keywords={article.seoKeywords} 
        canonical={article.canonical} 
        ogImage={article.ogImage} 
        noindex={article.noindex} 
      />
      
      <div className="flex min-h-[calc(100vh-4rem)]">
        {/* Mobile nav toggle */}
        <button
          onClick={() => setMobileNavOpen(!mobileNavOpen)}
          className="lg:hidden fixed bottom-6 right-6 z-50 p-4 rounded-full bg-accent text-accent-foreground shadow-lg"
          aria-label="Toggle documentation menu"
        >
          {mobileNavOpen ? <HugeiconsIcon icon={X} className="w-5 h-5"  /> : <HugeiconsIcon icon={Menu} className="w-5 h-5"  />}
        </button>

        {/* Mobile sidebar overlay */}
        {mobileNavOpen && (
          <div 
            className="lg:hidden fixed inset-0 bg-background/80 backdrop-blur-sm z-40"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        {/* Sidebar */}
        <div className={cn(
          "fixed lg:sticky top-[4rem] lg:top-0 left-0 h-[calc(100vh-4rem)] lg:h-screen z-40 transition-transform duration-300",
          mobileNavOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}>
          <DocsSidebar articles={articlesSource} categories={categoriesSource} currentSlug={slug} />
        </div>

        {/* Main content */}
        <main className="flex-1 min-w-0">
          <div className="grid grid-cols-1 xl:grid-cols-[1fr_240px] gap-8">
            {/* Article content */}
            <article className="p-6 lg:p-16 max-w-4xl">
              {/* Breadcrumb */}
              <nav className="flex items-center gap-2 text-sm text-muted-foreground mb-6 flex-wrap">
                <Link to="/docs" className="hover:text-foreground transition-colors flex items-center gap-1">
                  <HugeiconsIcon icon={Home} className="w-4 h-4"  />
                </Link>
                <HugeiconsIcon icon={ChevronRight} className="w-3 h-3"  />
                {category && (
                  <>
                    <span>{category.name}</span>
                    <HugeiconsIcon icon={ChevronRight} className="w-3 h-3"  />
                  </>
                )}
                <span className="text-foreground">{article.title}</span>
              </nav>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
              >
                {category && (
                  <span className="inline-flex items-center gap-2 text-sm text-accent mb-4">
                    <DynamicIcon 
                      name={category.icon} 
                      customIcon={category.customIcon || undefined} 
                      size={16} 
                    />
                    {category.name}
                  </span>
                )}

                <h1 className="text-4xl md:text-5xl font-semibold mb-6 text-foreground">
                  {article.title}
                </h1>

                <div className="flex items-center gap-1 text-sm text-muted-foreground mb-12 pb-8 border-b border-border">
                  <HugeiconsIcon icon={Clock} className="w-4 h-4"  />
                  Last updated: {article.updatedAt}
                </div>
                
                <div className="text-sm leading-relaxed">
                  <MarkdownWithTOC content={article.content} />
                </div>

                {/* Prev/Next navigation */}
                <div className="flex gap-4 mt-16 pt-8 border-t border-border">
                  {prevArticle && (
                    <Link 
                      to={`/docs/${prevArticle.id}`}
                      className="flex-1 p-4 rounded-xl ring-1 ring-border/60 hover:ring-accent/30 bg-card group"
                    >
                      <span className="text-xs text-muted-foreground">Previous</span>
                      <p className="font-medium group-hover:text-accent transition-colors">
                        ← {prevArticle.title}
                      </p>
                    </Link>
                  )}
                  {nextArticle && (
                    <Link 
                      to={`/docs/${nextArticle.id}`}
                      className="flex-1 p-4 rounded-xl border border-border hover:border-accent/30 hover:bg-card/50 transition-all group text-right"
                    >
                      <span className="text-xs text-muted-foreground">Next</span>
                      <p className="font-medium group-hover:text-accent transition-colors">
                        {nextArticle.title} →
                      </p>
                    </Link>
                  )}
                </div>

                {/* Related articles */}
                <RelatedArticles 
                  currentArticleId={article.id} 
                  articles={articlesSource}
                  maxItems={3}
                />
              </motion.div>
            </article>

            {/* Table of contents */}
            <aside ref={asideRef} className="hidden xl:block sticky top-6 h-fit p-4">
              <div className="text-sm font-semibold mb-3 text-muted-foreground uppercase ">
                On this page
              </div>
              {headings.length === 0 ? (
                <div className="text-muted-foreground text-sm">No headings</div>
              ) : (
                <nav className="space-y-1">
                  {headings.map((h, i) => (
                    <button
                      key={`${i}-${h.id}`}
                      type="button"
                      onClick={() => {
                        const el = document.getElementById(h.id);
                        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className="block w-full text-left text-sm text-muted-foreground hover:text-accent transition-colors py-1 cursor-pointer"
                      style={{ paddingLeft: (h.level - 1) * 12 }}
                    >
                      {h.text}
                    </button>
                  ))}
                </nav>
              )}
            </aside>
          </div>
        </main>
      </div>
    </PageLayout>
  );
};

export default function Docs() {
  return <DocsList />;
}