import { useState, useEffect } from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft, Calendar01Icon as Calendar, UserIcon as User } from '@hugeicons/core-free-icons';
import { useParams, Link } from "react-router-dom";
import { motion } from "framer-motion";
import { PageLayout } from "@/components/PageLayout";
import { MarkdownWithTOC } from "@/components/MarkdownWithTOC";
import { getBlogPostBySlug, type BlogPost as BlogPostType } from "@/lib/cms";
import { useHeadings } from "@/hooks/useHeadings";
import { SEO } from "@/components/SEO";

import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";

const BlogPostSkeleton = () => (
  <div className="py-20">
    <div className="container mx-auto px-4">
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-8">
        <aside className="hidden lg:block w-[280px] glass rounded-2xl p-6 space-y-4">
          <Skeleton className="h-6 w-32" />
          {[1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </aside>
        <div className="space-y-6">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-2/3" />
          <div className="flex gap-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-24" />
          </div>
          <Skeleton className="h-80 w-full rounded-2xl" />
          <div className="space-y-4">
            {[1, 2, 3, 4, 5, 6].map(i => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);

export default function BlogPost() {
  const { slug } = useParams();
  const [activeHeading, setActiveHeading] = useState<string | null>(null);

  const { data: post, isLoading: isLoadingPost } = useQuery({
    queryKey: ["blog-post", slug],
    queryFn: () => slug ? getBlogPostBySlug(slug) : Promise.resolve(null),
    enabled: !!slug
  });

  const headings = useHeadings(post?.content || "");

  if (isLoadingPost) {
    return (
      <PageLayout solidBg>
        <BlogPostSkeleton />
      </PageLayout>
    );
  }

  if (!post) {
    return (
      <PageLayout solidBg>
        <div className="container mx-auto px-4 py-20 text-center">
          <h1 className="text-2xl font-semibold mb-4">Post not found</h1>
          <Link to="/blog" className="text-accent hover:underline">Back to Blog</Link>
        </div>
      </PageLayout>
    );
  }

  return (
    <PageLayout solidBg>
      <article className="py-20">
        <div className="container max-w-none mx-auto px-0">
          <SEO title={post.seoTitle || post.title} description={post.seoDescription || post.excerpt} keywords={post.seoKeywords} canonical={post.canonical} ogImage={post.ogImage} noindex={post.noindex} />
          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-8">
          <aside className="hidden lg:block w-[280px] glass rounded-2xl p-3">
            {headings.length === 0 ? (
              <div className="text-muted-foreground text-sm px-4 pb-4">No headings</div>
            ) : (
              <div className="sticky top-[var(--sticky-offset)] z-10">
              <nav className="space-y-1 pb-2" aria-label="On this page">
                {headings.map((h, i) => (
                  <button
                    key={`${i}-${h.id}`}
                    type="button"
                    onClick={() => {
                      const el = document.getElementById(h.id);
                      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                      setActiveHeading(h.id);
                    }}
                    className={`w-full text-left text-sm px-3 py-2 rounded-md  cursor-pointer 
                      ${activeHeading === h.id ? "bg-accent/20 text-foreground font-semibold" : "text-muted-foreground hover:bg-muted/40 hover:text-foreground"}
                      ${h.level > 1 ? "border-l border-border" : ""}
                    `}
                    style={{ paddingLeft: 16 + (h.level - 1) * 12 }}
                  >
                    {h.text}
                  </button>
                ))}
              </nav>
              </div>
            )}
          </aside>
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="px-4">
            <Link to="/blog" className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground mb-8">
              <HugeiconsIcon icon={ArrowLeft} className="w-4 h-4"  />
              Back to Blog
            </Link>
            <span className="block text-sm uppercase  text-muted-foreground">{post.category}</span>
            <h1 className="text-4xl md:text-5xl font-semibold mt-2 mb-6">{post.title}</h1>
            <div className="flex items-center gap-4 text-sm text-muted-foreground mb-8">
              <span className="flex items-center gap-1">
                <HugeiconsIcon icon={Calendar} className="w-4 h-4"  />
                {post.date}
              </span>
              <span className="flex items-center gap-1">
                <HugeiconsIcon icon={User} className="w-4 h-4"  />
                {post.author}
              </span>
            </div>
            {post.image && (
              <div className="bg-card rounded-2xl overflow-hidden mb-8 w-full lg:w-2/3 aspect-video">
                <img src={post.image} alt={post.title} className="w-full h-full object-cover" />
              </div>
            )}
            <MarkdownWithTOC content={post.content} />
          </motion.div>
          </div>
        </div>
      </article>
    </PageLayout>
  );
}
