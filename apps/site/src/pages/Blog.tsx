import { useState, useMemo, useEffect } from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft, Calendar01Icon as Calendar, Clock01Icon as Clock, Tag01Icon as Tag, TrendingUp as TrendingUp, UserIcon as User } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";
import { useParams, Link } from "react-router-dom";
import { PageLayout, PageHero } from "@/components/PageLayout";
import { NoiseBanner } from "@/components/NoiseBanner";
import { SEO } from "@/components/SEO";
import { useQuery } from "@tanstack/react-query";
import { getPageSEO } from "@/lib/cms";
import { MarkdownWithTOC } from "@/components/MarkdownWithTOC";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/SearchInput";
import { PaginationControls } from "@/components/PaginationControls";
import { FeaturedSlider } from "@/components/blog/FeaturedSlider";
import { BlogSection } from "@/components/blog/BlogSection";
import { getBlogPosts, getBlogPostBySlug, type BlogPost } from "@/lib/cms";
import { KoboyoIcon } from "@/components/KoboyoIcon";
import { useHeadings } from "@/hooks/useHeadings";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

const BlogSkeleton = () => (
  <div className="container mx-auto px-4 py-12">
    <div className="max-w-2xl mx-auto mb-12">
      <Skeleton className="h-12 w-full rounded-xl" />
    </div>
    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => (
        <div key={i} className="space-y-4">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-6 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  </div>
);

const BlogList = () => {
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const postsPerPage = 9;
  
  const { data: postsSource = [], isLoading: isLoadingPosts } = useQuery({
    queryKey: ["blog-posts"],
    queryFn: getBlogPosts
  });

  const categories = useMemo(() => {
    const cats = new Set(postsSource.map(p => p.category));
    return Array.from(cats);
  }, [postsSource]);

  // Derived post sections
  const featuredPosts = useMemo(() => {
    // Sort by date, take latest as featured
    return [...postsSource].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 3);
  }, [postsSource]);
  const latestPosts = useMemo(() => {
    return [...postsSource].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [postsSource]);
  const trendingPosts = useMemo(() => {
    // Simulate trending based on title length (in real app, use view counts)
    return [...postsSource].sort((a, b) => b.title.length - a.title.length).slice(0, 4);
  }, [postsSource]);
  const filteredPosts = useMemo(() => {
    return postsSource.filter(post => {
      const matchesSearch = searchQuery === "" || post.title.toLowerCase().includes(searchQuery.toLowerCase()) || post.excerpt.toLowerCase().includes(searchQuery.toLowerCase()) || post.content.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory = !selectedCategory || post.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [searchQuery, selectedCategory, postsSource]);
  const totalPages = Math.ceil(filteredPosts.length / postsPerPage);
  const paginatedPosts = filteredPosts.slice((currentPage - 1) * postsPerPage, currentPage * postsPerPage);
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  };
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory]);

  const {
    data: seo
  } = useQuery({
    queryKey: ["seo", "blog"],
    queryFn: () => getPageSEO("blog")
  });

  if (isLoadingPosts) {
    return (
      <PageLayout solidBg>
        <SEO title={seo?.title || "Blog"} description={seo?.description || "News, guides, and deep dives into GenofX."} />
        <BlogSkeleton />
      </PageLayout>
    );
  }

  // Show full blog experience or filtered view
  const isFiltering = searchQuery !== "" || selectedCategory !== null;
  return <PageLayout solidBg>
      <SEO title={seo?.title || "Blog"} description={seo?.description || "News, guides, and deep dives into GenofX."} keywords={seo?.keywords} canonical={seo?.canonical} ogImage={seo?.ogImage} noindex={seo?.noindex} />
      
      {/* Noise Banner */}
      <NoiseBanner color="#d4a017" title="Blog" pattern={2} subtitle="News, guides, and deep dives into GenofX" />

      {/* Hero Section */}
      <section className="pt-12 pb-12">
        <div className="container mx-auto px-4">
          

          {/* Search and Filter */}
          <div className="max-w-2xl mx-auto mb-8">
            <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search articles..." />
          </div>

          {/* Category filters */}
          
        </div>
      </section>

      {/* Content Sections */}
      <section className="pb-20">
        <div className="container mx-auto px-4">
          {isFiltering ? (/* Filtered Results — List View with cover images */
        <>
              <div className="mb-8">
                <h2 className="text-lg font-semibold">
                  {filteredPosts.length} result{filteredPosts.length !== 1 ? 's' : ''} 
                  {searchQuery && <span className="text-muted-foreground"> for "{searchQuery}"</span>}
                  {selectedCategory && <span className="text-muted-foreground"> in {selectedCategory}</span>}
                </h2>
              </div>
              
              {/* Search results as list with cover images */}
              <div className="space-y-3 max-w-3xl">
                {paginatedPosts.map((post, index) => (
                  <motion.article
                    key={post.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                  >
                    <Link
                      to={`/blog/${post.id}`}
                      className="flex gap-4 p-4 rounded-xl bg-card ring-1 ring-border/60 hover:border-accent/30 hover:bg-card transition-all group"
                    >
                      {post.image ? (
                        <div className="w-24 h-24 sm:w-32 sm:h-24 rounded-lg overflow-hidden flex-shrink-0">
                          <img
                            src={post.image}
                            alt={post.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                      ) : (
                        <div className="w-24 h-24 sm:w-32 sm:h-24 rounded-lg flex-shrink-0 bg-gradient-to-br from-accent/20 to-accent/5 flex items-center justify-center">
                          <span className="text-2xl font-semibold text-accent/30">{post.title.charAt(0)}</span>
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <span className="text-xs uppercase  text-accent/80">
                          {post.category}
                        </span>
                        <h3 className="font-semibold mt-1 mb-1 group-hover:text-accent  line-clamp-2">
                          {post.title}
                        </h3>
                        <p className="text-sm text-muted-foreground line-clamp-2 mb-2">
                          {post.excerpt}
                        </p>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <HugeiconsIcon icon={Calendar} className="w-3 h-3"  />
                            {post.date}
                          </span>
                          <span className="flex items-center gap-1">
                            <HugeiconsIcon icon={User} className="w-3 h-3"  />
                            {post.author}
                          </span>
                        </div>
                      </div>
                    </Link>
                  </motion.article>
                ))}
              </div>
              
              <div className="mt-8">
                <PaginationControls currentPage={currentPage} totalPages={totalPages} onPageChange={handlePageChange} />
              </div>
            </>) : (/* Full Blog Experience */
        <>
              {/* Featured Slider */}
              {featuredPosts.length > 0 && <FeaturedSlider posts={featuredPosts} />}

              {/* Latest Posts Section */}
              <BlogSection title="Latest Posts" subtitle="Fresh from the blog" posts={latestPosts.slice(0, 6)} layout="grid" />

              {/* Trending & Suggested Layout */}
              <div className="grid lg:grid-cols-3 gap-8 mt-8">
                {/* Trending Section */}
                <div className="lg:col-span-2">
                  <div className="flex items-center gap-2 mb-6">
                    <HugeiconsIcon icon={TrendingUp} className="w-5 h-5 text-accent" />
                    <h2 className="text-lg font-semibold">Trending</h2>
                  </div>
                  <BlogSection title="" posts={trendingPosts} layout="featured" />
                </div>

                {/* Suggested Reads Sidebar */}
                <div>
                  <div className="flex items-center gap-2 mb-6">
                    <HugeiconsIcon icon={Clock} className="w-5 h-5 text-accent"  />
                    <h2 className="text-lg font-semibold">Quick Reads</h2>
                  </div>
                  <BlogSection title="" posts={latestPosts.slice(0, 5)} layout="list" />
                </div>
              </div>

              {/* All Posts Grid */}
              {postsSource.length > 6 && <div className="mt-16">
                  <BlogSection title="All Articles" subtitle="Browse our complete archive" posts={paginatedPosts} layout="grid" />
                  
                  <PaginationControls currentPage={currentPage} totalPages={totalPages} onPageChange={handlePageChange} />
                </div>}
            </>)}
        </div>
      </section>
    </PageLayout>;
};
const BlogPostPage = () => {
  const {
    slug
  } = useParams();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [relatedPosts, setRelatedPosts] = useState<BlogPost[]>([]);
  useEffect(() => {
    let mounted = true;
    if (slug) {
      getBlogPostBySlug(slug).then(item => {
        if (mounted && item) setPost(item);
      }).catch(() => {});
    }

    // Fetch related posts
    getBlogPosts().then(items => {
      if (mounted && items) {
        const related = items.filter(p => p.id !== slug).slice(0, 3);
        setRelatedPosts(related);
      }
    }).catch(() => {});
    return () => {
      mounted = false;
    };
  }, [slug]);
  const headings = useHeadings(post?.content || "");
  if (!post) {
    return <PageLayout solidBg>
        <div className="container mx-auto px-4 py-20 text-center">
          <KoboyoIcon name="shrug" className="h-28 w-auto text-muted-foreground/25 mb-6" />
          <h1 className="text-2xl font-semibold mb-4">Post not found</h1>
          <Link to="/blog" className="text-accent hover:underline">
            Back to Blog
          </Link>
        </div>
      </PageLayout>;
  }
  return <PageLayout solidBg>
      <article className="py-12">
        <div className="container mx-auto px-4">
          {/* Back link */}
          <Link to="/blog" className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground mb-8 ">
            <HugeiconsIcon icon={ArrowLeft} className="w-4 h-4"  />
            Back to Blog
          </Link>

          <div className="grid grid-cols-1 xl:grid-cols-[1fr_280px] gap-12">
            {/* Main Content */}
            <motion.div initial={{
            opacity: 0,
            y: 20
          }} animate={{
            opacity: 1,
            y: 0
          }} className="max-w-3xl">
              <SEO title={post.seoTitle || post.title} description={post.seoDescription || post.excerpt} keywords={post.seoKeywords} canonical={post.canonical} ogImage={post.ogImage || post.image} noindex={post.noindex} />
              
              <span className="inline-flex items-center gap-2 text-sm font-medium text-accent mb-4">
                <HugeiconsIcon icon={Tag} className="w-3 h-3"  />
                {post.category}
              </span>
              
              <h1 className="text-3xl md:text-4xl lg:text-5xl font-semibold mb-6 leading-tight">
                {post.title}
              </h1>
              
              <div className="flex items-center gap-4 text-sm text-muted-foreground mb-8 pb-8 border-b border-border">
                <span className="flex items-center gap-1.5">
                  <HugeiconsIcon icon={Calendar} className="w-4 h-4"  />
                  {post.date}
                </span>
                <span className="flex items-center gap-1.5">
                  <HugeiconsIcon icon={User} className="w-4 h-4"  />
                  {post.author}
                </span>
              </div>
              
              {post.image && <div className="aspect-video bg-card rounded-2xl overflow-hidden mb-10 border border-border/50">
                  <img src={post.image} alt={post.title} className="w-full h-full object-cover" />
                </div>}
              
              <div className="prose prose-invert prose-lg max-w-none">
                <MarkdownWithTOC content={post.content} />
              </div>
            </motion.div>

            {/* Sidebar */}
            <aside className="hidden xl:block">
              <div className="sticky top-24 space-y-8">
                {/* Table of Contents */}
                {headings.length > 0 && <div className="p-5 rounded-xl bg-card ring-1 ring-border/60">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase  mb-4">
                      On this page
                    </h3>
                    <nav className="space-y-1">
                      {headings.map((h, i) => <button key={`${i}-${h.id}`} type="button" onClick={() => {
                    const el = document.getElementById(h.id);
                    if (el) el.scrollIntoView({
                      behavior: "smooth",
                      block: "start"
                    });
                  }} className="block w-full text-left text-sm text-muted-foreground hover:text-accent  py-1 cursor-pointer" style={{
                    paddingLeft: (h.level - 1) * 12
                  }}>
                          {h.text}
                        </button>)}
                    </nav>
                  </div>}

                {/* Related Posts */}
                {relatedPosts.length > 0 && <div className="p-5 rounded-xl bg-card ring-1 ring-border/60">
                    <h3 className="text-sm font-semibold text-muted-foreground uppercase  mb-4">
                      Related Posts
                    </h3>
                    <div className="space-y-4">
                      {relatedPosts.map(related => <Link key={related.id} to={`/blog/${related.id}`} className="block group">
                          <h4 className="text-sm font-medium group-hover:text-accent  line-clamp-2">
                            {related.title}
                          </h4>
                          <span className="text-xs text-muted-foreground mt-1">
                            {related.date}
                          </span>
                        </Link>)}
                    </div>
                  </div>}
              </div>
            </aside>
          </div>
        </div>
      </article>
    </PageLayout>;
};
export default function Blog() {
  return <BlogList />;
}