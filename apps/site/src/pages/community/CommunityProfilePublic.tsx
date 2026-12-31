import { useEffect, useMemo, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { BadgeCheckIcon as BadgeCheck, HeartIcon as Heart, Message01Icon as MessageCircle, Share01Icon as Share2 } from '@hugeicons/core-free-icons';
import { Link, useParams } from 'react-router-dom';
import { AppStoreLayout } from '@/layouts/AppStoreLayout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getUserFeed, type CommunityPost, type CommunityProfile } from '@/lib/communityApi';
import { AuthRequiredDialog } from '@/components/community/AuthRequiredDialog';
import { useSiteContent } from '@/hooks/useSiteContent';

type ProfileTab = 'posts' | 'replies' | 'likes';

export default function CommunityProfilePublic() {
  const { handle } = useParams();
  const cleanHandle = (handle || '').replace(/^@/, '');
  const [profile, setProfile] = useState<CommunityProfile | null>(null);
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const { data: content } = useSiteContent();
  const isMaintenance = content?.launchEnabled === false;

  useEffect(() => {
    if (!cleanHandle) return;
    setLoading(true);
    getUserFeed(cleanHandle)
      .then((data) => {
        setProfile(data.profile);
        setPosts(data.posts || []);
      })
      .catch(() => setError('Failed to load profile'))
      .finally(() => setLoading(false));
  }, [cleanHandle]);

  useEffect(() => {
    if (!profile) return;
    document.title = `${profile.name} (@${profile.handle}) - GenofX Community`;
  }, [profile]);

  const returnTo = useMemo(() => `/u/${cleanHandle}`, [cleanHandle]);

  const handleFollow = () => {
    setAuthDialogOpen(true);
  };

  // Avatar color based on name
  const avatarColor = useMemo(() => {
    if (!profile) return 'hsl(200, 60%, 50%)';
    const hash = profile.name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return `hsl(${hash % 360}, 60%, 50%)`;
  }, [profile]);

  return (
    <AppStoreLayout>
      <div className="max-w-2xl mx-auto pb-12">
        {/* Back link */}
        <Link to="/community" className="inline-block mb-4 text-sm text-muted-foreground hover:text-foreground transition-colors">
          ← Back to community
        </Link>

        {/* Loading state */}
        {loading && (
          <div className="space-y-4">
            <div className="h-48 rounded-2xl bg-muted/30 animate-pulse" />
            <div className="flex items-end gap-4 -mt-12 px-4">
              <div className="w-24 h-24 rounded-full bg-muted/50 border-4 border-background animate-pulse" />
              <div className="flex-1 space-y-2 pb-2">
                <div className="h-5 w-32 bg-muted/50 rounded animate-pulse" />
                <div className="h-4 w-24 bg-muted/30 rounded animate-pulse" />
              </div>
            </div>
          </div>
        )}

        {/* Error state */}
        {error && (
          <div className="glass rounded-2xl p-6 border border-destructive/30 text-center">
            <p className="text-destructive text-sm">{error}</p>
          </div>
        )}

        {/* Profile content */}
        {profile && (
          <>
            {/* Banner */}
            <div className="relative h-48 rounded-2xl overflow-hidden bg-gradient-to-br from-accent/30 via-purple-500/20 to-pink-500/20 border border-border/50">
              <div className="absolute inset-0 bg-gradient-to-t from-background/60 to-transparent" />
            </div>

            {/* Avatar + Name section */}
            <div className="relative px-4 -mt-14">
              {/* Avatar */}
              <div className="relative inline-block">
                {profile.avatar ? (
                  <img
                    src={profile.avatar}
                    alt={profile.name}
                    className="w-28 h-28 rounded-full border-4 border-background object-cover shadow-xl"
                  />
                ) : (
                  <div
                    className="w-28 h-28 rounded-full border-4 border-background flex items-center justify-center text-3xl font-semibold text-white shadow-xl"
                    style={{ backgroundColor: avatarColor }}
                  >
                    {profile.name[0]?.toUpperCase() || '?'}
                  </div>
                )}
              </div>

              {/* Follow button - positioned top right */}
              <div className="absolute top-16 right-4">
                <Button
                  onClick={handleFollow}
                  className="rounded-full px-6 font-semibold"
                  variant="outline"
                >
                  Follow
                </Button>
              </div>
            </div>

            {/* Name, handle, bio */}
            <div className="px-4 mt-4 space-y-3">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-lg font-semibold text-foreground">{profile.name}</h1>
                  {profile.verified && (
                    <HugeiconsIcon icon={BadgeCheck} className="w-5 h-5 text-[#1d9bf0]"  />
                  )}
                </div>
                <p className="text-sm text-muted-foreground">@{profile.handle}</p>
              </div>

              {profile.bio && (
                <p className="text-sm text-foreground/90 leading-relaxed">{profile.bio}</p>
              )}

              {/* Stats row */}
              <div className="flex items-center gap-5 text-sm">
                <span className="text-foreground">
                  <strong>{profile.post_count || 0}</strong>{' '}
                  <span className="text-muted-foreground">Posts</span>
                </span>
                <span className="text-foreground">
                  <strong>{profile.follower_count || 0}</strong>{' '}
                  <span className="text-muted-foreground">Followers</span>
                </span>
                <span className="text-foreground">
                  <strong>{profile.following_count || 0}</strong>{' '}
                  <span className="text-muted-foreground">Following</span>
                </span>
              </div>
            </div>

            {/* Tab bar */}
            <div className="mt-6 border-b border-border/50">
              <div className="flex">
                {(['posts', 'replies', 'likes'] as ProfileTab[]).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    className={`flex-1 py-3 text-sm font-medium text-center capitalize transition-colors relative ${
                      activeTab === tab
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:text-foreground/70'
                    }`}
                  >
                    {tab}
                    {activeTab === tab && (
                      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-1 rounded-full bg-accent" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab content */}
            <div className="mt-4">
              {activeTab === 'posts' && (
                <div className="space-y-0">
                  {posts.length === 0 && !loading && (
                    <div className="glass rounded-2xl p-10 border border-border/50 text-center">
                      <p className="text-muted-foreground text-sm">No posts yet.</p>
                    </div>
                  )}
                  {posts.map((post) => (
                    <Card
                      key={post.id}
                      className="glass rounded-2xl border border-border/50 hover:border-accent/20 transition-colors overflow-hidden mt-3"
                    >
                      <CardContent className="p-4 sm:p-5">
                        {/* Author row */}
                        <div className="flex items-center gap-3 mb-3">
                          {(post.author?.avatar || profile.avatar) && (post.author?.avatar || profile.avatar)!.startsWith('http') ? (
                            <img src={post.author?.avatar || profile.avatar} alt={post.author?.name || profile.name} className="w-10 h-10 rounded-full object-cover ring-1 ring-border/50 shrink-0" loading="lazy" />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-semibold text-sm shrink-0">
                              {(post.author?.name || profile.name || 'U')[0].toUpperCase()}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-semibold text-foreground truncate block">
                              {post.author?.name || profile.name}
                            </span>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span>@{post.author?.handle || profile.handle}</span>
                              <span>·</span>
                              <span>{new Date(post.created_at).toLocaleDateString()}</span>
                            </div>
                          </div>
                        </div>

                        {/* Post content */}
                        <Link to={`/community/post/${post.id}`} className="block group">
                          <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap group-hover:text-foreground transition-colors">
                            {post.content}
                          </p>
                        </Link>

                        {/* Post media */}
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

                        {/* Engagement row */}
                        <div className="flex items-center gap-5 mt-4 pt-3 border-t border-border/30">
                          <button
                            onClick={handleFollow}
                            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-pink-500 transition-colors"
                          >
                            <HugeiconsIcon icon={Heart} className="w-4 h-4"  />
                            <span>{post.like_count || 0}</span>
                          </button>
                          <button
                            onClick={handleFollow}
                            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-accent transition-colors"
                          >
                            <HugeiconsIcon icon={MessageCircle} className="w-4 h-4"  />
                            <span>{post.reply_count || 0}</span>
                          </button>
                          <button
                            onClick={handleFollow}
                            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-green-500 transition-colors ml-auto"
                          >
                            <HugeiconsIcon icon={Share2} className="w-4 h-4"  />
                          </button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}

              {activeTab !== 'posts' && (
                <div className="glass rounded-2xl p-10 border border-border/50 text-center">
                  <p className="text-muted-foreground text-sm">
                    Sign in to view {activeTab}.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => setAuthDialogOpen(true)}
                  >
                    Sign in
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <AuthRequiredDialog
        open={authDialogOpen}
        onOpenChange={setAuthDialogOpen}
        actionLabel="Follow this user"
        returnTo={returnTo}
      />
    </AppStoreLayout>
  );
}
