/**
 * TweetMarquee — single-row tweet testimonials marquee (simplified)
 *
 * 1 row: left → right
 * 5 tweets total (no engagement section visible)
 * Theme-aware dark fade at both sides (w-48).
 * Feels like embedded tweets scrolling past.
 */
import { motion } from "framer-motion";
import { TweetCard, TESTIMONIALS, type TweetData } from "./TweetCard";

// Single row of 5 tweets
const ROW_BASE = TESTIMONIALS.slice(0, 5);

// Duplicate for seamless loop
const ROW = [...ROW_BASE, ...ROW_BASE];

interface TweetMarqueeProps {
  /** Optional section heading */
  title?: string;
  subtitle?: string;
  className?: string;
  /** Hide engagement section (likes, retweets, replies) */
  hideEngagement?: boolean;
}

export function TweetMarquee({ title, subtitle, className = "", hideEngagement = true }: TweetMarqueeProps) {
  return (
    <div className={`w-full overflow-hidden py-12 ${className}`}>
      {(title || subtitle) && (
        <div className="container mx-auto px-4 text-center mb-10">
          {title && (
            <h2 className="text-4xl md:text-5xl font-display font-semibold mb-3">
              {title}
            </h2>
          )}
          {subtitle && (
            <p className="text-lg text-muted-foreground max-w-xl mx-auto">{subtitle}</p>
          )}
        </div>
      )}

      {/* Single row — left to right */}
      <div className="relative flex overflow-hidden">
        {/* Fade left */}
        <div className="absolute left-0 top-0 bottom-0 w-48 z-10 bg-gradient-to-r from-background to-transparent pointer-events-none" />
        {/* Fade right */}
        <div className="absolute right-0 top-0 bottom-0 w-48 z-10 bg-gradient-to-l from-background to-transparent pointer-events-none" />

        <motion.div
          className="flex gap-4 items-stretch"
          animate={{ x: ["0%", "-50%"] }}
          transition={{
            x: { repeat: Infinity, repeatType: "loop", duration: 40, ease: "linear" },
          }}
          style={{ width: "max-content" }}
        >
          {ROW.map((tweet, i) => (
            <TweetCard key={`r-${tweet.id}-${i}`} tweet={tweet} hideEngagement={hideEngagement} />
          ))}
        </motion.div>
      </div>
    </div>
  );
}
