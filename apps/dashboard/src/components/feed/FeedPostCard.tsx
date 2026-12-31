/**
 * FeedPostCard — Display a post from the feed algorithm.
 * Community PostActions removed (community feature discontinued).
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { HeartIcon as Heart, Message01Icon as MessageCircle } from '@hugeicons/core-free-icons';
import { Repeat as Repeat2 } from "phosphor-react";
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';
import { FeedPost } from '@/hooks/useAdvancedFeedAlgorithm';
import { getProfileRoute } from '@/utils/profileRouter';
import { DefaultAvatar } from '@/components/common/DefaultAvatar';
import { FollowButton } from '@/components/common/FollowButton';
import { PostContent } from '@/components/common/PostContent';
import { formatDistanceToNowStrict } from 'date-fns';

interface FeedPostCardProps {
  post: FeedPost;
  className?: string;
  onReply?: () => void;
}

function formatTimestamp(dateStr: string): string {
  try { return formatDistanceToNowStrict(new Date(dateStr), { addSuffix: false }); }
  catch { return ''; }
}

export function FeedPostCard({ post, className, onReply }: FeedPostCardProps) {
  const navigate = useNavigate();
  const [isHovered, setIsHovered] = useState(false);

  const handleProfileClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigate(getProfileRoute(post.username));
  };

  return (
    <motion.article
      onHoverStart={() => setIsHovered(true)}
      onHoverEnd={() => setIsHovered(false)}
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className={cn(
        'flex gap-4 px-4 py-4 border-b border-border/40 hover:bg-muted/30 transition-colors',
        className
      )}
    >
      {/* Avatar */}
      <div className="flex-shrink-0">
        <motion.div whileHover={{ scale: 1.05 }} transition={{ duration: 0.15 }} onClick={handleProfileClick} className="cursor-pointer">
          <Avatar className="h-12 w-12 ring-2 ring-transparent hover:ring-primary/30 transition-all">
            <AvatarImage src={post.avatar_url} alt={post.author_name} />
            <AvatarFallback><DefaultAvatar name={post.author_name} size="md" /></AvatarFallback>
          </Avatar>
        </motion.div>
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="font-semibold text-sm truncate cursor-pointer hover:underline" onClick={handleProfileClick}>
              {post.author_name}
            </span>
            <span className="text-muted-foreground text-xs truncate">@{post.username}</span>
            <span className="text-muted-foreground text-xs">·</span>
            <span className="text-muted-foreground text-xs shrink-0">{formatTimestamp(post.created_at)}</span>
          </div>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: isHovered ? 1 : 0 }} transition={{ duration: 0.15 }}>
            <FollowButton userId={String(post.author_id)} username={post.username} size="sm" />
          </motion.div>
        </div>

        {/* Text */}
        <PostContent content={post.content} className="mb-3 text-foreground" />

        {/* Hashtags */}
        {post.hashtags && post.hashtags.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {post.hashtags.map(tag => (
              <span key={tag} className="text-blue-500 hover:underline cursor-pointer text-sm"
                onClick={e => { e.stopPropagation(); navigate(`/hashtags/${tag}`); }}>
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Stats */}
        <div className="flex items-center gap-5 mt-3 text-muted-foreground text-xs">
          <span className="flex items-center gap-1.5">
            <HugeiconsIcon icon={Heart} className="h-3.5 w-3.5"  />{post.like_count ?? 0}
          </span>
          <span className="flex items-center gap-1.5 cursor-pointer hover:text-foreground" onClick={onReply}>
            <HugeiconsIcon icon={MessageCircle} className="h-3.5 w-3.5"  />{post.comment_count ?? 0}
          </span>
          <span className="flex items-center gap-1.5">
            <Repeat2 className="h-3.5 w-3.5" />{post.repost_count ?? 0}
          </span>
        </div>

        {/* Source badge */}
        {post.source && (
          <div className="mt-2 inline-block">
            <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
              {{ interest: 'Interest-based', suggestion: 'Suggested', connection: 'Connection',
                 followed: 'Following', random: 'Discovery', own: 'Your post' }[post.source] ?? post.source}
            </span>
          </div>
        )}
      </div>
    </motion.article>
  );
}
