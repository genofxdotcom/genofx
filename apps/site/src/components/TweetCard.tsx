import { HugeiconsIcon } from '@hugeicons/react';
import { BadgeCheckIcon as BadgeCheck, HeartIcon as Heart, Message01Icon as MessageCircle } from '@hugeicons/core-free-icons';
/**
 * TweetCard — reusable embedded-tweet style component
 *
 * Looks like an embedded tweet: avatar, name, @username, verified badge,
 * tweet text, timestamp, and like/retweet counts.
 * Uses the site's glass + dark theme.
 */

export interface TweetData {
  id: string;
  name: string;
  username: string;
  /** URL to avatar image — use https://i.pravatar.cc/150?img=N for imaginary users */
  avatar: string;
  text: string;
  timestamp: string;
  likes: number;
  retweets: number;
  replies?: number;
  verified?: boolean;
}

interface TweetCardProps {
  tweet: TweetData;
  className?: string;
  /** Hide the engagement section (likes, retweets, replies) */
  hideEngagement?: boolean;
}

export function TweetCard({ tweet, className = "", hideEngagement = false }: TweetCardProps) {
  return (
    <div
      className={`
        glass rounded-2xl p-4 border border-border/50 w-[300px] shrink-0
        hover:border-accent/30 transition-colors duration-200
        ${className}
      `}
    >
      {/* Header */}
      <div className="flex items-start gap-3 mb-3">
        <img
          src={tweet.avatar}
          alt={tweet.name}
          className="w-10 h-10 rounded-full object-cover shrink-0 ring-1 ring-border/50"
          loading="lazy"
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1">
            <span className="text-sm font-semibold text-foreground truncate">{tweet.name}</span>
            {tweet.verified && (
              <HugeiconsIcon icon={BadgeCheck} className="w-4 h-4 text-[#1d9bf0] shrink-0"  />
            )}
          </div>
          <span className="text-xs text-muted-foreground">@{tweet.username}</span>
        </div>
        {/* X logo */}
        <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 text-muted-foreground/50 shrink-0 mt-0.5">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      </div>

      {/* Tweet text */}
      <p className="text-sm text-foreground/90 leading-relaxed mb-3">{tweet.text}</p>

      {/* Timestamp */}
      <p className="text-xs text-muted-foreground mb-3">{tweet.timestamp}</p>

      {/* Divider + Engagement (hidden if hideEngagement is true) */}
      {!hideEngagement && (
        <div className="border-t border-border/30 pt-3">
          {/* Engagement */}
          <div className="flex items-center gap-5 text-xs text-muted-foreground">
            {tweet.replies !== undefined && (
              <div className="flex items-center gap-1.5 hover:text-[#1d9bf0] transition-colors cursor-default">
                <HugeiconsIcon icon={MessageCircle} className="w-3.5 h-3.5"  />
                <span>{tweet.replies}</span>
              </div>
            )}
            <div className="flex items-center gap-1.5 hover:text-green-500 transition-colors cursor-default">
              <Repeat2 className="w-3.5 h-3.5" />
              <span>{tweet.retweets}</span>
            </div>
            <div className="flex items-center gap-1.5 hover:text-pink-500 transition-colors cursor-default">
              <HugeiconsIcon icon={Heart} className="w-3.5 h-3.5"  />
              <span>{tweet.likes}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Testimonial data ─────────────────────────────────────────────────────────

export const TESTIMONIALS: TweetData[] = [
  {
    id: "1",
    name: "Aiko Tanaka",
    username: "aiko_renders",
    avatar: "https://i.pravatar.cc/150?img=47",
    text: "Just rendered my entire Blender scene in the browser. No $3000 workstation needed. @genofx is genuinely insane — smooth streaming, zero lag. This is the future.",
    timestamp: "2:14 PM · May 18, 2026",
    likes: 847,
    retweets: 203,
    replies: 41,
    verified: false,
  },
  {
    id: "2",
    name: "Devraj Mehta",
    username: "devraj_builds",
    avatar: "https://i.pravatar.cc/150?img=12",
    text: "Running VS Code + databases + dev tools all in a browser tab. My Chromebook is now a full dev machine. @genofx Pro is $12/mo and it handles everything I throw at it.",
    timestamp: "9:33 AM · May 21, 2026",
    likes: 1204,
    retweets: 389,
    replies: 87,
    verified: false,
  },
  {
    id: "3",
    name: "Sakura Mori",
    username: "sakura.creates",
    avatar: "https://i.pravatar.cc/150?img=5",
    text: "GIMP, Inkscape, and Krita all ready to go. I opened my workspace and just... started designing. No setup, no waiting. Just opened the browser and my tools were there.",
    timestamp: "4:52 PM · May 19, 2026",
    likes: 632,
    retweets: 118,
    replies: 29,
    verified: false,
  },
  {
    id: "4",
    name: "Luca Ferretti",
    username: "luca_oss",
    avatar: "https://i.pravatar.cc/150?img=33",
    text: "Compiling a 200k line C++ project on @genofx Pro. 16GB RAM, 4 vCPU, $24/mo. My laptop would have caught fire. This thing didn't even break a sweat.",
    timestamp: "11:07 AM · May 22, 2026",
    likes: 2103,
    retweets: 541,
    replies: 134,
    verified: false,
  },
  {
    id: "5",
    name: "Yuki Nakamura",
    username: "yuki_edits",
    avatar: "https://i.pravatar.cc/150?img=9",
    text: "DaVinci Resolve in a browser tab. I'm color grading 4K footage on my iPad. @genofx just made my whole video workflow portable. I can't go back to local software.",
    timestamp: "7:41 PM · May 20, 2026",
    likes: 3891,
    retweets: 1024,
    replies: 267,
    verified: false,
  },
  {
    id: "6",
    name: "Priya Sharma",
    username: "priya.codes",
    avatar: "https://i.pravatar.cc/150?img=16",
    text: "Student here. Free tier on @genofx gives me 45 min/day + I watch a 30s ad to extend it. LibreOffice, Python, Firefox — everything I need for uni. Literally $0.",
    timestamp: "3:28 PM · May 17, 2026",
    likes: 5672,
    retweets: 1847,
    replies: 412,
    verified: false,
  },
  {
    id: "7",
    name: "Kenji Watanabe",
    username: "kenji_3d",
    avatar: "https://i.pravatar.cc/150?img=52",
    text: "Opened @genofx on my phone browser. Full desktop. Blender running. Mouse and keyboard work perfectly. I'm doing 3D work on a phone. What timeline is this.",
    timestamp: "1:15 PM · May 23, 2026",
    likes: 7234,
    retweets: 2103,
    replies: 589,
    verified: false,
  },
  {
    id: "8",
    name: "Amara Osei",
    username: "amara_devs",
    avatar: "https://i.pravatar.cc/150?img=25",
    text: "Switched from GitHub Codespaces to @genofx. Full desktop instead of just VS Code. Same price range. My files persist between sessions automatically. No more losing work.",
    timestamp: "8:55 AM · May 24, 2026",
    likes: 1893,
    retweets: 467,
    replies: 103,
    verified: false,
  },
  {
    id: "9",
    name: "Hiroshi Tanaka",
    username: "hiroshi.streams",
    avatar: "https://i.pravatar.cc/150?img=61",
    text: "OBS Studio running in my browser. Setting up a stream from @genofx. The latency is genuinely low enough to use for real work. Impressed.",
    timestamp: "6:20 PM · May 16, 2026",
    likes: 943,
    retweets: 231,
    replies: 58,
    verified: false,
  },
  {
    id: "10",
    name: "Sofia Reyes",
    username: "sofia_illustrates",
    avatar: "https://i.pravatar.cc/150?img=38",
    text: "Krita on @genofx feels exactly like running it locally. Pressure sensitivity works through the browser. I've been doing digital illustration for 3 weeks straight on this. Zero issues.",
    timestamp: "10:44 AM · May 25, 2026",
    likes: 2341,
    retweets: 612,
    replies: 147,
    verified: false,
  },
];

// Founder tweet for About page
export const FOUNDER_TWEET: TweetData = {
  id: "founder",
  name: "Hannan",
  username: "truehannan",
  avatar: "/static-assets/about/founder-hannan.png",
  text: "I built GenofX because I was tired of paying for expensive hardware just to run creative tools. A full desktop in your browser. That's the dream. We're making it real, one workspace at a time.",
  timestamp: "12:00 PM · May 25, 2026",
  likes: 4821,
  retweets: 1203,
  replies: 287,
  verified: true,
};
