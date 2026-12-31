import { Link } from "react-router-dom";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon as ArrowRight, Calendar01Icon as Calendar, UserIcon as User } from '@hugeicons/core-free-icons';
import { motion } from "framer-motion";
import { type BlogPost } from "@/lib/cms";

interface BlogSectionProps {
  title: string;
  subtitle?: string;
  posts: BlogPost[];
  showViewAll?: boolean;
  layout?: "grid" | "list" | "featured";
}

export function BlogSection({ title, subtitle, posts, showViewAll = false, layout = "grid" }: BlogSectionProps) {
  if (posts.length === 0) return null;

  return (
    <section className="mb-16">
      <div className="flex items-end justify-between mb-8">
        <div>
          <h2 className="text-2xl font-semibold mb-1">{title}</h2>
          {subtitle && (
            <p className="text-muted-foreground">{subtitle}</p>
          )}
        </div>
        {showViewAll && (
          <Link 
            to="/blog" 
            className="text-sm text-accent hover:underline flex items-center gap-1"
          >
            View all <HugeiconsIcon icon={ArrowRight} className="w-3 h-3"  />
          </Link>
        )}
      </div>

      {layout === "list" ? (
        <div className="space-y-4">
          {posts.map((post, index) => (
            <motion.article
              key={post.id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: index * 0.1 }}
              className="group"
            >
              <Link 
                to={`/blog/${post.id}`}
                className="flex gap-4 p-4 rounded-xl bg-card/50 border border-border/50 hover:border-accent/30 hover:bg-card transition-all"
              >
                {post.image && (
                  <div className="w-20 h-20 rounded-lg overflow-hidden flex-shrink-0">
                    <img 
                      src={post.image} 
                      alt={post.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <span className="text-xs uppercase  text-accent/80">
                    {post.category}
                  </span>
                  <h3 className="font-semibold mt-1 group-hover:text-accent transition-colors line-clamp-1">
                    {post.title}
                  </h3>
                  <p className="text-sm text-muted-foreground mt-1 line-clamp-1">
                    {post.excerpt}
                  </p>
                </div>
              </Link>
            </motion.article>
          ))}
        </div>
      ) : layout === "featured" ? (
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Large featured card */}
          {posts[0] && (
            <motion.article
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="lg:row-span-2"
            >
              <Link 
                to={`/blog/${posts[0].id}`}
                className="block h-full rounded-2xl overflow-hidden bg-card border border-border/50 hover:border-accent/30 transition-all group"
              >
                <div className="aspect-[4/3] bg-muted">
                  {posts[0].image && (
                    <img 
                      src={posts[0].image} 
                      alt={posts[0].title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  )}
                </div>
                <div className="p-6">
                  <span className="text-xs uppercase  text-accent">
                    {posts[0].category}
                  </span>
                  <h3 className="text-lg font-semibold mt-2 mb-3 group-hover:text-accent transition-colors">
                    {posts[0].title}
                  </h3>
                  <p className="text-muted-foreground line-clamp-2 mb-4">
                    {posts[0].excerpt}
                  </p>
                  <div className="flex items-center gap-4 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <HugeiconsIcon icon={Calendar} className="w-3 h-3"  />
                      {posts[0].date}
                    </span>
                    <span className="flex items-center gap-1">
                      <HugeiconsIcon icon={User} className="w-3 h-3"  />
                      {posts[0].author}
                    </span>
                  </div>
                </div>
              </Link>
            </motion.article>
          )}

          {/* Smaller cards */}
          <div className="space-y-4">
            {posts.slice(1, 4).map((post, index) => (
              <motion.article
                key={post.id}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.1 }}
              >
                <Link 
                  to={`/blog/${post.id}`}
                  className="flex gap-4 p-4 rounded-xl bg-card/50 border border-border/50 hover:border-accent/30 hover:bg-card transition-all group"
                >
                  {post.image && (
                    <div className="w-24 h-24 rounded-lg overflow-hidden flex-shrink-0">
                      <img 
                        src={post.image} 
                        alt={post.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <span className="text-xs uppercase  text-accent/80">
                      {post.category}
                    </span>
                    <h3 className="font-semibold mt-1 mb-2 group-hover:text-accent transition-colors line-clamp-2">
                      {post.title}
                    </h3>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <span>{post.date}</span>
                      <span>•</span>
                      <span>{post.author}</span>
                    </div>
                  </div>
                </Link>
              </motion.article>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {posts.map((post, index) => (
            <motion.article
              key={post.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
              className="rounded-2xl overflow-hidden bg-card border border-border/50 hover:border-accent/30 transition-all hover-lift group"
            >
              <Link to={`/blog/${post.id}`}>
                <div className="aspect-video bg-muted">
                  {post.image ? (
                    <img 
                      src={post.image} 
                      alt={post.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-accent/20 to-accent/5">
                      <span className="text-4xl font-semibold text-accent/30">
                        {post.title.charAt(0)}
                      </span>
                    </div>
                  )}
                </div>
                <div className="p-5">
                  <span className="text-xs uppercase  text-accent">
                    {post.category}
                  </span>
                  <h3 className="font-semibold mt-2 mb-2 group-hover:text-accent transition-colors line-clamp-2">
                    {post.title}
                  </h3>
                  <p className="text-sm text-muted-foreground line-clamp-2 mb-4">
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
      )}
    </section>
  );
}