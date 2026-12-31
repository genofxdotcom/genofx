import { useState, useEffect } from "react";
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft02Icon as ChevronLeft, ArrowRight01Icon as ArrowRight, ArrowRight02Icon as ChevronRight, Calendar01Icon as Calendar, UserIcon as User } from '@hugeicons/core-free-icons';
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { type BlogPost } from "@/lib/cms";
import { cn } from "@/lib/utils";

interface FeaturedSliderProps {
  posts: BlogPost[];
}

export function FeaturedSlider({ posts }: FeaturedSliderProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(0);

  const featuredPosts = posts.slice(0, 4);

  useEffect(() => {
    if (featuredPosts.length <= 1) return;
    
    const timer = setInterval(() => {
      setDirection(1);
      setCurrentIndex((prev) => (prev + 1) % featuredPosts.length);
    }, 6000);

    return () => clearInterval(timer);
  }, [featuredPosts.length]);

  const goToSlide = (index: number) => {
    setDirection(index > currentIndex ? 1 : -1);
    setCurrentIndex(index);
  };

  const goToPrevious = () => {
    setDirection(-1);
    setCurrentIndex((prev) => (prev - 1 + featuredPosts.length) % featuredPosts.length);
  };

  const goToNext = () => {
    setDirection(1);
    setCurrentIndex((prev) => (prev + 1) % featuredPosts.length);
  };

  if (featuredPosts.length === 0) return null;

  const currentPost = featuredPosts[currentIndex];

  const variants = {
    enter: (direction: number) => ({
      x: direction > 0 ? 100 : -100,
      opacity: 0,
    }),
    center: {
      zIndex: 1,
      x: 0,
      opacity: 1,
    },
    exit: (direction: number) => ({
      zIndex: 0,
      x: direction < 0 ? 100 : -100,
      opacity: 0,
    }),
  };

  return (
    <section className="relative mb-16">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-accent/20 via-card to-card border border-accent/20">
        <div className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/30 to-transparent z-10" />
        
        <AnimatePresence initial={false} custom={direction} mode="wait">
          <motion.div
            key={currentIndex}
            custom={direction}
            variants={variants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{
              x: { type: "spring", stiffness: 300, damping: 30 },
              opacity: { duration: 0.2 },
            }}
            className="relative"
          >
            <div className="grid lg:grid-cols-2 gap-8 p-8 lg:p-12 min-h-[400px]">
              {/* Content */}
              <div className="flex flex-col justify-center z-20 relative">
                <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase  text-accent mb-4">
                  <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
                  Featured Post
                </span>
                
                <Link 
                  to={`/blog/${currentPost.id}`}
                  className="group"
                >
                  <h2 className="text-3xl lg:text-4xl font-semibold mb-4 group-hover:text-accent transition-colors leading-tight">
                    {currentPost.title}
                  </h2>
                </Link>
                
                <p className="text-muted-foreground text-lg mb-6 line-clamp-3">
                  {currentPost.excerpt}
                </p>
                
                <div className="flex items-center gap-4 text-sm text-muted-foreground mb-6">
                  <span className="flex items-center gap-1.5">
                    <HugeiconsIcon icon={Calendar} className="w-4 h-4"  />
                    {currentPost.date}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <HugeiconsIcon icon={User} className="w-4 h-4"  />
                    {currentPost.author}
                  </span>
                </div>

                <Link to={`/blog/${currentPost.id}`}>
                  <Button className="group/btn w-fit gap-2">
                    Read Article
                    <HugeiconsIcon icon={ArrowRight} className="w-4 h-4 group-hover/btn:translate-x-1 transition-transform"  />
                  </Button>
                </Link>
              </div>

              {/* Image */}
              <div className="relative z-10 hidden lg:flex items-center justify-center">
                {currentPost.image ? (
                  <div className="relative w-full aspect-video rounded-xl overflow-hidden shadow-2xl border border-border/50">
                    <img 
                      src={currentPost.image} 
                      alt={currentPost.title}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-background/40 to-transparent" />
                  </div>
                ) : (
                  <div className="w-full aspect-video rounded-xl bg-gradient-to-br from-accent/30 to-accent/10 flex items-center justify-center border border-accent/20">
                    <span className="text-6xl font-semibold text-accent/40">
                      {currentPost.title.charAt(0)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Navigation Arrows */}
        {featuredPosts.length > 1 && (
          <>
            <button
              onClick={goToPrevious}
              className="absolute left-4 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-background/80 border border-border hover:bg-accent hover:text-accent-foreground transition-colors"
              aria-label="Previous slide"
            >
              <HugeiconsIcon icon={ChevronLeft} className="w-5 h-5"  />
            </button>
            <button
              onClick={goToNext}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-background/80 border border-border hover:bg-accent hover:text-accent-foreground transition-colors"
              aria-label="Next slide"
            >
              <HugeiconsIcon icon={ChevronRight} className="w-5 h-5"  />
            </button>
          </>
        )}

        {/* Dots */}
        {featuredPosts.length > 1 && (
          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-20 flex gap-2">
            {featuredPosts.map((_, index) => (
              <button
                key={index}
                onClick={() => goToSlide(index)}
                className={cn(
                  "w-2 h-2 rounded-full transition-all",
                  index === currentIndex
                    ? "bg-accent w-6"
                    : "bg-muted-foreground/30 hover:bg-muted-foreground/50"
                )}
                aria-label={`Go to slide ${index + 1}`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}