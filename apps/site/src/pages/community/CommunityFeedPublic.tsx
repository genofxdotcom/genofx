import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft02Icon as ChevronLeft, ArrowRight02Icon as ChevronRight, Cancel01Icon as X, Clock01Icon as Clock, Copy01Icon as Copy, HeartIcon as Heart, Message01Icon as MessageCircle, Search01Icon as Search, Share01Icon as Share2, TrendingUp as TrendingUp, UserMultipleIcon as Users } from '@hugeicons/core-free-icons';
import { Link } from 'react-router-dom';
import { AppStoreLayout } from '@/layouts/AppStoreLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { getExploreFeed, getTrendingHashtags, searchCommunity, type CommunityPost, type CommunityProfile } from '@/lib/communityApi';
import { AuthRequiredDialog } from '@/components/community/AuthRequiredDialog';
import { useSiteContent } from '@/hooks/useSiteContent';
import { useToast } from '@/hooks/use-toast';

export default function CommunityFeedPublic() {
  const [trendingPosts, setTrendingPosts] = useState<CommunityPost[]>([]);
  const [latestPosts, setLatestPosts] = useState<CommunityPost[]>([]);
  const [feedPosts, setFeedPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedLoading, setFeedLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [trendingTags, setTrendingTags] = useState<{ tag: string; post_count: number }[]>([]);
  const [searchResults, setSearchResults] = useState<{ posts: CommunityPost[]; users: CommunityProfile[] } | null>(null);
  const [sharePopupPostId, setSharePopupPostId] = useState<number | null>(null);
  const [feedOffset, setFeedOffset] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [bannerIndex, setBannerIndex] = useState(0);
  const { data: content } = useSiteContent();
  const { toast } = useToast();
  const isMaintenance = content?.launchEnabled === false;
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const trendingScrollRef = useRef<HTMLDivElement>(null);
  const latestScrollRef = useRef<HTMLDivElement>(null);

  // Fetch initial data
  useEffect(() => {
    document.title = 'Community - GenofX';
    setLoading(true);
    setError(null);

    Promise.all([
      fetch(`${getBackendUrlInternal()}/api/community/feed/explore?limit=10&offset=0`)
        .then(r => r.ok ? r.json() : null)
        .then(d => d?.posts || [])
        .catch(() => getExploreFeed(10, 0)),
      fetch(`${getBackendUrlInternal()}/api/community/feed/explore?limit=10&offset=0&sort=latest`)
        .then(r => r.ok ? r.json() : null)
        .then(d => d?.posts || [])
        .catch(() => []),
      fetch(`${getBackendUrlInternal()}/api/community/feed/explore?limit=20&offset=0`)
        .then(r => r.ok ? r.json() : null)
        .then(d => d?.posts || [])
        .catch(() => getExploreFeed(20, 0)),
    ])
      .then(([trending, latest, feed]) => {
        setTrendingPosts(trending);
        setLatestPosts(latest);
        setFeedPosts(feed);
        setFeedOffset(feed.length);
        setHasMore(feed.length >= 20);
      })
      .catch(() => setError('Failed to load community posts'))
      .finally(() => setLoading(false));
  }, []);

  // Fetch trending tags
  useEffect(() => {
    getTrendingHashtags().then(setTrendingTags).catch(() => {});
  }, []);

  // Banner auto-rotate
  const bannerPosts = useMemo(() => {
    return trendingPosts.filter(p => p.media && p.media.length > 0).slice(0, 5);
  }, [trendingPosts]);

  useEffect(() => {
    if (bannerPosts.length <= 1) return;
    const interval = setInterval(() => {
      setBannerIndex(prev => (prev + 1) % bannerPosts.length);
    }, 5000);
    return () => clearInterval(interval);
  }, [bannerPosts.length]);

  // Infinite scroll
  useEffect(() => {
    if (!feedEndRef.current || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !feedLoading && hasMore) {
          loadMoreFeed();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(feedEndRef.current);
    return () => observer.disconnect();
  }, [feedLoading, hasMore, feedOffset]);

  const loadMoreFeed = useCallback(() => {
    setFeedLoading(true);
    fetch(`${getBackendUrlInternal()}/api/community/feed/explore?limit=20&offset=${feedOffset}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        const newPosts = d?.posts || [];
        setFeedPosts(prev => [...prev, ...newPosts]);
        setFeedOffset(prev => prev + newPosts.length);
        setHasMore(newPosts.length >= 20);
      })
      .catch(() => setHasMore(false))
      .finally(() => setFeedLoading(false));
  }, [feedOffset]);

  // Debounced search
  const handleSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (!value.trim()) { setSearchResults(null); return; }
    searchDebounceRef.current = setTimeout(() => {
      searchCommunity(value).then(setSearchResults).catch(() => setSearchResults(null));
    }, 300);
  }, []);

  const handleLike = useCallback(() => {
    setAuthDialogOpen(true);
  }, []);

  const handleReply = useCallback(() => {
    setAuthDialogOpen(true);
  }, []);

  const handleShare = useCallback((postId: number) => {
    setSharePopupPostId(prev => prev === postId ? null : postId);
  }, []);

  const copyLink = useCallback((postId: number) => {
    navigator.clipboard.writeText(`https://genofx.com/community/post/${postId}`);
    toast({ title: "Link copied", description: "Post link copied to clipboard." });
    setSharePopupPostId(null);
  }, [toast]);

  const shareOnPlatform = useCallback((postId: number, platform: string) => {
    const url = encodeURIComponent(`https://genofx.com/community/post/${postId}`);
    const text = encodeURIComponent("Check out this post on GenofX Community");
    let shareUrl = '';
    switch (platform) {
      case 'twitter': shareUrl = `https://twitter.com/intent/tweet?url=${url}&text=${text}`; break;
      case 'linkedin': shareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${url}`; break;
      case 'facebook': shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${url}`; break;
    }
    if (shareUrl) window.open(shareUrl, '_blank', 'noopener,noreferrer');
    setSharePopupPostId(null);
  }, []);

  const scrollCarousel = (ref: React.RefObject<HTMLDivElement | null>, dir: 'left' | 'right') => {
    if (!ref.current) return;
    const amount = ref.current.clientWidth * 0.8;
    ref.current.scrollBy({ left: dir === 'left' ? -amount : amount, behavior: 'smooth' });
  };

  const returnTo = useMemo(() => '/community', []);

  // If searching, show search results
  if (searchResults) {
    return (
      <AppStoreLayout>
        <div className="max-w-4xl mx-auto space-y-6">
          <SearchBar value={searchQuery} onChange={handleSearchChange} isMaintenance={isMaintenance} onCreatePost={() => setAuthDialogOpen(true)} />
          <h2 className="text-base font-semibold text-foreground">Search Results</h2>
          {searchResults.users.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase ">People</h3>
              {searchResults.users.map(user => (
                <Link key={user.id} to={`/u/${user.handle}`} className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted/30 transition-colors glass border border-border/50">
                  <Avatar src={user.avatar} name={user.name} />
                  <div><p className="text-sm font-semibold text-foreground">{user.name}</p><p className="text-xs text-muted-foreground">@{user.handle}</p></div>
                </Link>
              ))}
            </div>
          )}
          {searchResults.posts.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase ">Posts</h3>
              {searchResults.posts.map(post => <PostCard key={post.id} post={post} onLike={handleLike} onReply={handleReply} onShare={handleShare} sharePopupPostId={sharePopupPostId} onCopyLink={copyLink} onSharePlatform={shareOnPlatform} />)}
            </div>
          )}
          {searchResults.posts.length === 0 && searchResults.users.length === 0 && (
            <p className="text-muted-foreground text-sm text-center py-10">No results found.</p>
          )}
        </div>
        <AuthRequiredDialog open={authDialogOpen} onOpenChange={setAuthDialogOpen} actionLabel="Create a post" returnTo={returnTo} />
      </AppStoreLayout>
    );
  }

  return (
    <AppStoreLayout>
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Header + Search */}
        <SearchBar value={searchQuery} onChange={handleSearchChange} isMaintenance={isMaintenance} onCreatePost={() => setAuthDialogOpen(true)} />

        {loading ? (
          <LoadingSkeleton />
        ) : error ? (
          <div className="glass rounded-2xl p-6 border border-destructive/30 text-center">
            <p className="text-destructive text-sm">{error}</p>
          </div>
        ) : (
          <>
            {/* Banner Carousel — featured posts with images */}
            {bannerPosts.length > 0 && (
              <div className="relative rounded-2xl overflow-hidden h-64 sm:h-80 group">
                {bannerPosts.map((post, idx) => (
                  <Link
                    key={post.id}
                    to={`/community/post/${post.id}`}
                    className={`absolute inset-0 transition-opacity duration-700 ${idx === bannerIndex ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
                  >
                    <img
                      src={post.media![0].url}
                      alt=""
                      className="w-full h-full object-cover"
                      loading={idx === 0 ? 'eager' : 'lazy'}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                    <div className="absolute bottom-0 left-0 right-0 p-5 sm:p-6">
                      <div className="flex items-center gap-2 mb-2">
                        <Avatar src={post.author.avatar} name={post.author.name} size="sm" />
                        <span className="text-white/90 text-sm font-medium">{post.author.name}</span>
                        <span className="text-white/60 text-xs">@{post.author.handle}</span>
                      </div>
                      <p className="text-white text-sm sm:text-base line-clamp-2 leading-relaxed">{post.content}</p>
                    </div>
                  </Link>
                ))}
                {/* Dots */}
                {bannerPosts.length > 1 && (
                  <div className="absolute bottom-3 right-5 flex items-center gap-1.5">
                    {bannerPosts.map((_, idx) => (
                      <button key={idx} onClick={() => setBannerIndex(idx)} className={`w-2 h-2 rounded-full transition-colors ${idx === bannerIndex ? 'bg-white' : 'bg-white/40'}`} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Trending Section — peekaboo carousel */}
            <CarouselSection
              title="Trending"
              icon={<HugeiconsIcon icon={TrendingUp} className="w-4 h-4 text-accent" />}
              posts={trendingPosts}
              scrollRef={trendingScrollRef}
              onScroll={scrollCarousel}
              onLike={handleLike}
              onReply={handleReply}
              onShare={handleShare}
              sharePopupPostId={sharePopupPostId}
              onCopyLink={copyLink}
              onSharePlatform={shareOnPlatform}
            />

            {/* Latest Section — peekaboo carousel */}
            <CarouselSection
              title="Latest"
              icon={<HugeiconsIcon icon={Clock} className="w-4 h-4 text-accent"  />}
              posts={latestPosts}
              scrollRef={latestScrollRef}
              onScroll={scrollCarousel}
              onLike={handleLike}
              onReply={handleReply}
              onShare={handleShare}
              sharePopupPostId={sharePopupPostId}
              onCopyLink={copyLink}
              onSharePlatform={shareOnPlatform}
            />

            {/* Trending Tags */}
            {trendingTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Hash className="w-4 h-4 text-muted-foreground" />
                {trendingTags.slice(0, 10).map(t => (
                  <span key={t.tag} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-muted/40 text-xs font-medium text-muted-foreground hover:text-accent hover:bg-accent/10 cursor-pointer transition-colors">
                    #{t.tag.replace('#', '')}
                  </span>
                ))}
              </div>
            )}

            {/* Infinite Scroll Feed */}
            <div>
              <h2 className="text-base font-semibold text-foreground mb-4 flex items-center gap-2">
                <HugeiconsIcon icon={Users} className="w-4 h-4 text-accent"  />
                Feed
              </h2>
              <div className="space-y-0">
                {feedPosts.map((post, idx) => {
                  const isReply = !!(post.reply_to_id || post.parent_id);
                  const nextIsReply = idx < feedPosts.length - 1 && !!(feedPosts[idx + 1].reply_to_id || feedPosts[idx + 1].parent_id);
                  return (
                    <div key={post.id} className="relative">
                      {isReply && <div className="absolute left-[35px] top-0 w-0.5 h-5 bg-accent/30" />}
                      {nextIsReply && !isReply && <div className="absolute left-[35px] bottom-0 w-0.5 h-3 bg-accent/30" />}
                      {isReply && nextIsReply && <div className="absolute left-[35px] bottom-0 w-0.5 h-3 bg-accent/30" />}
                      <div className={isReply ? 'ml-8 mt-0' : 'mt-3'}>
                        <PostCard post={post} onLike={handleLike} onReply={handleReply} onShare={handleShare} sharePopupPostId={sharePopupPostId} onCopyLink={copyLink} onSharePlatform={shareOnPlatform} isReply={isReply} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Infinite scroll trigger */}
              <div ref={feedEndRef} className="h-10" />
              {feedLoading && (
                <div className="flex justify-center py-4">
                  <div className="w-6 h-6 border-2 border-accent/30 border-t-accent rounded-full animate-spin" />
                </div>
              )}
              {!hasMore && feedPosts.length > 0 && (
                <p className="text-center text-xs text-muted-foreground py-4">You've reached the end</p>
              )}
            </div>
          </>
        )}
      </div>

      <AuthRequiredDialog open={authDialogOpen} onOpenChange={setAuthDialogOpen} actionLabel="Create a post" returnTo={returnTo} />
    </AppStoreLayout>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────────────

function Avatar({ src, name, size = 'md' }: { src?: string; name: string; size?: 'sm' | 'md' }) {
  const sizeClass = size === 'sm' ? 'w-7 h-7 text-xs' : 'w-10 h-10 text-sm';
  if (src && src.startsWith('http')) {
    return (
      <img src={src} alt={name} className={`${sizeClass} rounded-full object-cover ring-1 ring-border/50 shrink-0`} loading="lazy" />
    );
  }
  return (
    <div className={`${sizeClass} rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-semibold shrink-0`}>
      {(name || 'U')[0].toUpperCase()}
    </div>
  );
}

function SearchBar({ value, onChange, isMaintenance, onCreatePost }: { value: string; onChange: (v: string) => void; isMaintenance: boolean; onCreatePost: () => void }) {
  return (
    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-foreground">Community</h1>
        <p className="text-sm text-muted-foreground mt-1">Discuss GenofX, share setups, and connect with other users.</p>
      </div>
      <div className="flex items-center gap-3 w-full sm:w-auto">
        <div className="relative flex-1 sm:w-64">
          <HugeiconsIcon icon={Search} className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground"  />
          <Input type="text" placeholder="Search..." value={value} onChange={e => onChange(e.target.value)} className="pl-10 bg-muted/30 border-border/50 focus:border-accent rounded-xl h-10" />
        </div>
        <Button onClick={onCreatePost} className="shrink-0" size="sm"><MessageSquarePlus className="w-4 h-4" /></Button>
      </div>
    </div>
  );
}

function CarouselSection({
  title, icon, posts, scrollRef, onScroll, onLike, onReply, onShare, sharePopupPostId, onCopyLink, onSharePlatform
}: {
  title: string;
  icon: React.ReactNode;
  posts: CommunityPost[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onScroll: (ref: React.RefObject<HTMLDivElement | null>, dir: 'left' | 'right') => void;
  onLike: () => void;
  onReply: () => void;
  onShare: (id: number) => void;
  sharePopupPostId: number | null;
  onCopyLink: (id: number) => void;
  onSharePlatform: (id: number, platform: string) => void;
}) {
  if (posts.length === 0) return null;
  return (
    <div className="relative group/carousel">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-semibold text-foreground flex items-center gap-2">{icon}{title}</h2>
      </div>
      {/* Scroll buttons */}
      <button onClick={() => onScroll(scrollRef, 'left')} className="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/50 flex items-center justify-center opacity-0 group-hover/carousel:opacity-100 transition-opacity shadow-lg" aria-label="Scroll left">
        <HugeiconsIcon icon={ChevronLeft} className="w-4 h-4"  />
      </button>
      <button onClick={() => onScroll(scrollRef, 'right')} className="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/50 flex items-center justify-center opacity-0 group-hover/carousel:opacity-100 transition-opacity shadow-lg" aria-label="Scroll right">
        <HugeiconsIcon icon={ChevronRight} className="w-4 h-4"  />
      </button>
      {/* Peekaboo carousel */}
      <div ref={scrollRef} className="flex gap-4 overflow-x-auto scrollbar-hide pb-2 -mx-2 px-2 scroll-smooth snap-x snap-mandatory">
        {posts.map(post => (
          <div key={post.id} className="w-[300px] sm:w-[340px] shrink-0 snap-start">
            <PostCard post={post} onLike={onLike} onReply={onReply} onShare={onShare} sharePopupPostId={sharePopupPostId} onCopyLink={onCopyLink} onSharePlatform={onSharePlatform} compact />
          </div>
        ))}
      </div>
    </div>
  );
}

function PostCard({
  post, onLike, onReply, onShare, sharePopupPostId, onCopyLink, onSharePlatform, compact, isReply
}: {
  post: CommunityPost;
  onLike: () => void;
  onReply: () => void;
  onShare: (id: number) => void;
  sharePopupPostId: number | null;
  onCopyLink: (id: number) => void;
  onSharePlatform: (id: number, platform: string) => void;
  compact?: boolean;
  isReply?: boolean;
}) {
  return (
    <Card className={`glass rounded-2xl border border-border/50 hover:border-accent/20 transition-colors overflow-hidden ${isReply ? 'rounded-tl-none border-l-2 border-l-accent/30' : ''}`}>
      <CardContent className={compact ? 'p-4' : 'p-4 sm:p-5'}>
        {/* Author */}
        <div className="flex items-center gap-3 mb-3">
          <Link to={`/u/${post.author?.handle || 'user'}`} className="shrink-0 hover:scale-105 transition-transform">
            <Avatar src={post.author?.avatar} name={post.author?.name || 'User'} />
          </Link>
          <div className="flex-1 min-w-0">
            <Link to={`/u/${post.author?.handle || 'user'}`} className="text-sm font-semibold text-foreground hover:text-accent transition-colors truncate block">
              {post.author?.name || 'User'}
            </Link>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>@{post.author?.handle || 'user'}</span>
              <span>·</span>
              <span>{new Date(post.created_at).toLocaleDateString()}</span>
            </div>
          </div>
        </div>

        {/* Content */}
        <Link to={`/community/post/${post.id}`} className="block group">
          <p className={`text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap group-hover:text-foreground transition-colors ${compact ? 'line-clamp-3' : ''}`}>
            {post.content}
          </p>
        </Link>

        {/* Media image */}
        {post.media && post.media.length > 0 && (
          <Link to={`/community/post/${post.id}`} className="block mt-3">
            <img
              src={post.media[0].url}
              alt=""
              className="w-full rounded-xl object-cover max-h-64 border border-border/30"
              loading="lazy"
            />
          </Link>
        )}

        {/* Engagement */}
        <div className="flex items-center gap-5 mt-4 pt-3 border-t border-border/30">
          <button onClick={onLike} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-pink-500 transition-colors">
            <HugeiconsIcon icon={Heart} className="w-4 h-4"  /><span>{post.like_count || 0}</span>
          </button>
          <button onClick={onReply} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-accent transition-colors">
            <HugeiconsIcon icon={MessageCircle} className="w-4 h-4"  /><span>{post.reply_count || 0}</span>
          </button>
          <div className="relative ml-auto">
            <button onClick={() => onShare(post.id)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-green-500 transition-colors">
              <HugeiconsIcon icon={Share2} className="w-4 h-4"  />
            </button>
            {sharePopupPostId === post.id && (
              <div className="absolute bottom-8 right-0 z-50 w-52 glass rounded-xl border border-border/50 p-2 shadow-xl animate-fade-in">
                <button onClick={() => onCopyLink(post.id)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-foreground hover:bg-muted/50 transition-colors">
                  <HugeiconsIcon icon={Copy} className="w-3.5 h-3.5"  /> Copy Link
                </button>
                <button onClick={() => onSharePlatform(post.id, 'twitter')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-foreground hover:bg-muted/50 transition-colors">
                  <HugeiconsIcon icon={X} className="w-3.5 h-3.5"  /> Share on X
                </button>
                <button onClick={() => onSharePlatform(post.id, 'linkedin')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-foreground hover:bg-muted/50 transition-colors">
                  <HugeiconsIcon icon={Share2} className="w-3.5 h-3.5"  /> Share on LinkedIn
                </button>
                <button onClick={() => onSharePlatform(post.id, 'facebook')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-foreground hover:bg-muted/50 transition-colors">
                  <HugeiconsIcon icon={Share2} className="w-3.5 h-3.5"  /> Share on Facebook
                </button>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-muted/30 h-64 animate-pulse" />
      <div className="flex gap-4 overflow-hidden">
        {[1, 2, 3].map(i => <div key={i} className="w-[300px] shrink-0 h-40 rounded-2xl bg-muted/30 animate-pulse" />)}
      </div>
      <div className="space-y-3">
        {[1, 2, 3].map(i => <div key={i} className="h-32 rounded-2xl bg-muted/30 animate-pulse" />)}
      </div>
    </div>
  );
}

function getBackendUrlInternal(): string {
  const isProduction =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';
  if (isProduction) return 'https://api.genofx.com';
  return import.meta.env.VITE_BACKEND_URL || 'http://localhost:5000';
}
