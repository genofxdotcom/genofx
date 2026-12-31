import { useEffect, useMemo, useState, useCallback } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft, Cancel01Icon as X, Copy01Icon as Copy, HeartIcon as Heart, Message01Icon as MessageCircle, Share01Icon as Share2 } from '@hugeicons/core-free-icons';
import { Link, useParams } from 'react-router-dom';
import { AppStoreLayout } from '@/layouts/AppStoreLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { getPost, type CommunityPost } from '@/lib/communityApi';
import { AuthRequiredDialog } from '@/components/community/AuthRequiredDialog';
import { useSiteContent } from '@/hooks/useSiteContent';
import { useToast } from '@/hooks/use-toast';

export default function CommunityPostPublic() {
  const { id } = useParams();
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [replies, setReplies] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const { data: content } = useSiteContent();
  const { toast } = useToast();
  const isMaintenance = content?.launchEnabled === false;

  useEffect(() => {
    if (!id) return;
    getPost(id)
      .then((data) => {
        setPost(data.post);
        setReplies(data.replies || []);
      })
      .catch(() => setError('Failed to load post'))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!post) return;
    const words = (post.content || '').trim().split(/\s+/).slice(0, 8).join(' ');
    const title = `${words || 'Post'} - GenofX Community`;
    document.title = title;

    // SEO: Set og:meta tags for social sharing and crawlers
    const setMeta = (property: string, content: string) => {
      let el = document.querySelector(`meta[property="${property}"]`) || document.querySelector(`meta[name="${property}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(property.startsWith('og:') ? 'property' : 'name', property);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    const description = (post.content || '').slice(0, 160);
    const url = `https://genofx.com/community/post/${id}`;
    const authorName = (post as any).author_name || (post as any).username || 'GenofX User';

    setMeta('og:title', title);
    setMeta('og:description', description);
    setMeta('og:url', url);
    setMeta('og:type', 'article');
    setMeta('og:site_name', 'GenofX Community');
    setMeta('twitter:card', 'summary');
    setMeta('twitter:title', title);
    setMeta('twitter:description', description);
    setMeta('description', description);

    // JSON-LD structured data for SEO
    const existingLd = document.querySelector('script[data-genofx-ld]');
    if (existingLd) existingLd.remove();

    const ldScript = document.createElement('script');
    ldScript.type = 'application/ld+json';
    ldScript.setAttribute('data-genofx-ld', 'true');
    ldScript.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'DiscussionForumPosting',
      headline: title,
      text: post.content,
      datePublished: post.created_at,
      url,
      author: {
        '@type': 'Person',
        name: authorName,
      },
      interactionStatistic: [
        { '@type': 'InteractionCounter', interactionType: 'https://schema.org/LikeAction', userInteractionCount: (post as any).like_count || 0 },
        { '@type': 'InteractionCounter', interactionType: 'https://schema.org/CommentAction', userInteractionCount: (post as any).comment_count || 0 },
      ],
    });
    document.head.appendChild(ldScript);

    return () => { ldScript.remove(); };
  }, [post, id]);

  const handleInteraction = useCallback(() => {
    setAuthDialogOpen(true);
  }, []);

  const copyLink = useCallback(() => {
    navigator.clipboard.writeText(`https://genofx.com/community/post/${id}`);
    toast({ title: "Link copied", description: "Post link copied to clipboard." });
    setShareOpen(false);
  }, [id, toast]);

  const shareOnPlatform = useCallback((platform: string) => {
    const url = encodeURIComponent(`https://genofx.com/community/post/${id}`);
    const text = encodeURIComponent("Check out this post on GenofX Community");
    let shareUrl = '';
    switch (platform) {
      case 'twitter': shareUrl = `https://twitter.com/intent/tweet?url=${url}&text=${text}`; break;
      case 'linkedin': shareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${url}`; break;
      case 'facebook': shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${url}`; break;
    }
    if (shareUrl) window.open(shareUrl, '_blank', 'noopener,noreferrer');
    setShareOpen(false);
  }, [id]);

  const returnTo = useMemo(() => `/community/post/${id}`, [id]);

  return (
    <AppStoreLayout>
      <div className="max-w-3xl mx-auto space-y-4">
        {/* Back link */}
        <Link to="/community" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <HugeiconsIcon icon={ArrowLeft} className="w-4 h-4"  />
          Back to community
        </Link>

        {loading && (
          <div className="glass rounded-2xl p-6 border border-border/50 animate-pulse">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-muted/50" />
              <div className="space-y-2"><div className="w-28 h-3 bg-muted/50 rounded" /><div className="w-20 h-2.5 bg-muted/30 rounded" /></div>
            </div>
            <div className="space-y-2"><div className="w-full h-3 bg-muted/40 rounded" /><div className="w-3/4 h-3 bg-muted/30 rounded" /></div>
          </div>
        )}

        {error && (
          <div className="glass rounded-2xl p-6 border border-destructive/30 text-center">
            <p className="text-destructive text-sm">{error}</p>
          </div>
        )}

        {/* Main post */}
        {post && (
          <Card className="glass rounded-2xl border border-border/50 overflow-hidden">
            <CardContent className="p-5 sm:p-6">
              {/* Author */}
              <div className="flex items-center gap-3 mb-4">
                <Link
                  to={`/u/${post.author?.handle || 'user'}`}
                  className="shrink-0 hover:scale-105 transition-transform"
                >
                  {post.author?.avatar && post.author.avatar.startsWith('http') ? (
                    <img src={post.author.avatar} alt={post.author.name} className="w-12 h-12 rounded-full object-cover ring-1 ring-border/50 shrink-0" loading="lazy" />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-semibold text-base shrink-0">
                      {(post.author?.name || 'U')[0].toUpperCase()}
                    </div>
                  )}
                </Link>
                <div className="flex-1 min-w-0">
                  <Link to={`/u/${post.author?.handle || 'user'}`} className="text-base font-semibold text-foreground hover:text-accent transition-colors block truncate">
                    {post.author?.name || 'User'}
                  </Link>
                  <span className="text-sm text-muted-foreground">@{post.author?.handle || 'user'} · {new Date(post.created_at).toLocaleDateString()}</span>
                </div>
              </div>

              {/* Content */}
              <p className="text-base text-foreground leading-relaxed whitespace-pre-wrap mb-3">{post.content}</p>

              {/* Post media */}
              {post.media && post.media.length > 0 && (
                <div className="mb-5">
                  <img
                    src={post.media[0].url}
                    alt=""
                    className="w-full rounded-xl object-cover max-h-96 border border-border/30"
                    loading="lazy"
                  />
                </div>
              )}

              {/* Timestamp full */}
              <p className="text-xs text-muted-foreground mb-4 pb-4 border-b border-border/30">
                {new Date(post.created_at).toLocaleString()}
              </p>

              {/* Engagement row */}
              <div className="flex items-center gap-6">
                <button onClick={handleInteraction} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-pink-500 transition-colors">
                  <HugeiconsIcon icon={Heart} className="w-5 h-5"  />
                  <span>{post.like_count || 0}</span>
                </button>
                <button onClick={handleInteraction} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-accent transition-colors">
                  <HugeiconsIcon icon={MessageCircle} className="w-5 h-5"  />
                  <span>{post.reply_count || 0}</span>
                </button>
                <div className="relative ml-auto">
                  <button onClick={() => setShareOpen(!shareOpen)} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-green-500 transition-colors">
                    <HugeiconsIcon icon={Share2} className="w-5 h-5"  />
                  </button>
                  {shareOpen && (
                    <div className="absolute right-0 top-8 z-50 glass rounded-xl border border-border/50 p-2 shadow-xl min-w-[180px]">
                      <button onClick={copyLink} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-muted/50 transition-colors">
                        <HugeiconsIcon icon={Copy} className="w-4 h-4"  /> Copy Link
                      </button>
                      <button onClick={() => shareOnPlatform('twitter')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-muted/50 transition-colors">
                        <HugeiconsIcon icon={X} className="w-4 h-4"  /> Share on X
                      </button>
                      <button onClick={() => shareOnPlatform('linkedin')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-muted/50 transition-colors">
                        <HugeiconsIcon icon={Share2} className="w-4 h-4"  /> LinkedIn
                      </button>
                      <button onClick={() => shareOnPlatform('facebook')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-muted/50 transition-colors">
                        <HugeiconsIcon icon={Share2} className="w-4 h-4"  /> Facebook
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Replies with thread lines */}
        {replies.length > 0 && (
          <div className="space-y-0">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase  mb-3 px-1">
              Replies
            </h2>
            {replies.map((reply, idx) => (
              <div key={reply.id} className="relative pl-6">
                {/* Vertical thread line */}
                <div
                  className="absolute left-[19px] top-0 w-0.5 bg-accent/30"
                  style={{ height: idx < replies.length - 1 ? '100%' : '24px' }}
                />
                {/* Horizontal connector to avatar */}
                <div className="absolute left-[19px] top-[24px] w-4 h-0.5 bg-accent/30" />

                <Card className="glass rounded-2xl border border-border/50 hover:border-accent/20 transition-colors overflow-hidden mb-0">
                  <CardContent className="p-4">
                    {/* Author */}
                    <div className="flex items-center gap-3 mb-2">
                      <Link
                        to={`/u/${reply.author?.handle || 'user'}`}
                        className="shrink-0"
                      >
                        {reply.author?.avatar && reply.author.avatar.startsWith('http') ? (
                          <img src={reply.author.avatar} alt={reply.author.name} className="w-8 h-8 rounded-full object-cover ring-1 ring-border/50 shrink-0" loading="lazy" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-semibold text-xs shrink-0">
                            {(reply.author?.name || 'U')[0].toUpperCase()}
                          </div>
                        )}
                      </Link>
                      <div className="flex items-center gap-2 text-sm">
                        <Link to={`/u/${reply.author?.handle || 'user'}`} className="font-semibold text-foreground hover:text-accent transition-colors">
                          {reply.author?.name || 'User'}
                        </Link>
                        <span className="text-muted-foreground">@{reply.author?.handle || 'user'}</span>
                        <span className="text-muted-foreground">·</span>
                        <span className="text-muted-foreground text-xs">{new Date(reply.created_at).toLocaleDateString()}</span>
                      </div>
                    </div>

                    {/* Content */}
                    <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap ml-11">{reply.content}</p>

                    {/* Reply media */}
                    {reply.media && reply.media.length > 0 && (
                      <div className="mt-2 ml-11">
                        <img
                          src={reply.media[0].url}
                          alt=""
                          className="w-full rounded-xl object-cover max-h-64 border border-border/30"
                          loading="lazy"
                        />
                      </div>
                    )}

                    {/* Engagement */}
                    <div className="flex items-center gap-5 mt-3 ml-11">
                      <button onClick={handleInteraction} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-pink-500 transition-colors">
                        <HugeiconsIcon icon={Heart} className="w-3.5 h-3.5"  />
                        <span>{reply.like_count || 0}</span>
                      </button>
                      <button onClick={handleInteraction} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-accent transition-colors">
                        <HugeiconsIcon icon={MessageCircle} className="w-3.5 h-3.5"  />
                        <span>{reply.reply_count || 0}</span>
                      </button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            ))}
          </div>
        )}
      </div>

      <AuthRequiredDialog
        open={authDialogOpen}
        onOpenChange={setAuthDialogOpen}
        actionLabel="interact with this post"
        returnTo={returnTo}
      />
    </AppStoreLayout>
  );
}
