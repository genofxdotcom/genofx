import { useState, useCallback, useEffect } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon as Loader2, UserCheckIcon as UserCheck, UserAdd01Icon as UserPlus } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useFollowStatus, invalidateFollowStatusCache } from '@/hooks/useFollowStatus';
import { toast } from 'sonner';

interface FollowButtonProps {
  userId: string;
  username: string;
  onFollowChange?: (isFollowing: boolean) => void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * FollowButton Component
 *
 * Displays a follow/unfollow button with optimistic updates and theme-aware colors.
 * Fetches follow status from the backend and allows users to follow/unfollow other users.
 *
 * @component
 * @example
 * <FollowButton
 *   userId="user123"
 *   username="john_doe"
 *   onFollowChange={(isFollowing) => console.log(isFollowing)}
 *   size="md"
 * />
 */
export function FollowButton({
  userId,
  username,
  onFollowChange,
  size = 'md',
  className = '',
}: FollowButtonProps) {
  const authFetch = useAuthFetch();
  const { isFollowing: initialIsFollowing, loading: statusLoading } = useFollowStatus(username);
  const [isFollowing, setIsFollowing] = useState(initialIsFollowing);
  const [isActionLoading, setIsActionLoading] = useState(false);

  // Sync local state with initial status when it changes and no action is in progress
  useEffect(() => {
    if (!isActionLoading) {
      setIsFollowing(initialIsFollowing);
    }
  }, [initialIsFollowing, isActionLoading]);

  /**
   * Handle follow action
   */
  const handleFollow = useCallback(async () => {
    try {
      setIsActionLoading(true);

      // Optimistic update
      setIsFollowing(true);
      onFollowChange?.(true);

      const response = await authFetch(`/api/users/${username}/follow`, {
        method: 'POST',
      });

      if (!response.ok) {
        // Revert optimistic update on error
        setIsFollowing(false);
        onFollowChange?.(false);
        toast.error('Failed to follow user');
        return;
      }

      // Invalidate cache
      invalidateFollowStatusCache(username);
      toast.success(`Following ${username}`);
    } catch (error) {
      // Revert optimistic update on error
      setIsFollowing(false);
      onFollowChange?.(false);
      console.error('Error following user:', error);
      toast.error('Failed to follow user');
    } finally {
      setIsActionLoading(false);
    }
  }, [username, authFetch, onFollowChange]);

  /**
   * Handle unfollow action
   */
  const handleUnfollow = useCallback(async () => {
    try {
      setIsActionLoading(true);

      // Optimistic update
      setIsFollowing(false);
      onFollowChange?.(false);

      const response = await authFetch(`/api/users/${username}/follow`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        // Revert optimistic update on error
        setIsFollowing(true);
        onFollowChange?.(true);
        toast.error('Failed to unfollow user');
        return;
      }

      // Invalidate cache
      invalidateFollowStatusCache(username);
      toast.success(`Unfollowed ${username}`);
    } catch (error) {
      // Revert optimistic update on error
      setIsFollowing(true);
      onFollowChange?.(true);
      console.error('Error unfollowing user:', error);
      toast.error('Failed to unfollow user');
    } finally {
      setIsActionLoading(false);
    }
  }, [username, authFetch, onFollowChange]);

  /**
   * Determine button size
   */
  const buttonSize = size === 'sm' ? 'sm' : size === 'lg' ? 'lg' : 'default';

  /**
   * Determine button variant and styling
   */
  const isLoading = statusLoading || isActionLoading;
  const variant = isFollowing ? 'outline' : 'default';

  return (
    <Button
      variant={variant}
      size={buttonSize}
      onClick={isFollowing ? handleUnfollow : handleFollow}
      disabled={isLoading}
      className={className}
      aria-label={isFollowing ? `Unfollow ${username}` : `Follow ${username}`}
    >
      {isLoading ? (
        <>
          <HugeiconsIcon icon={Loader2} className="w-4 h-4 mr-1 animate-spin"  />
          {isFollowing ? 'Following' : 'Follow'}
        </>
      ) : isFollowing ? (
        <>
          <HugeiconsIcon icon={UserCheck} className="w-4 h-4 mr-1"  />
          Following
        </>
      ) : (
        <>
          <HugeiconsIcon icon={UserPlus} className="w-4 h-4 mr-1"  />
          Follow
        </>
      )}
    </Button>
  );
}

