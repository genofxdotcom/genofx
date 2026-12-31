import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { DefaultAvatar } from '../common/DefaultAvatar';
import { FollowButton } from '../common/FollowButton';

/**
 * Person data interface
 */
export interface Person {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string;
  bio?: string;
  is_following?: boolean;
}

/**
 * PersonCard component props
 */
export interface PersonCardProps {
  person: Person;
  index?: number;
  onFollowChange?: (userId: string, isFollowing: boolean) => void;
}

/**
 * PersonCard Component
 * 
 * Displays a person's profile card with follow button.
 * Used in followers, following, and mutuals lists.
 * 
 * Features:
 * - Displays profile picture or DefaultAvatar
 * - Shows username and display name
 * - Shows bio if available
 * - Includes follow/unfollow button
 * - Clickable to navigate to profile
 * - Smooth animations
 * - Theme-aware styling
 */
export function PersonCard({
  person,
  index = 0,
  onFollowChange
}: PersonCardProps) {
  const navigate = useNavigate();

  const handleProfileClick = () => {
    navigate(`/u/${person.username}`);
  };

  const handleFollowChange = (isFollowing: boolean) => {
    onFollowChange?.(person.id, isFollowing);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05, duration: 0.3 }}
      whileHover={{ y: -2 }}
      className="bg-card border border-border rounded-lg p-4 hover:shadow-md transition-all duration-200"
    >
      {/* Header with Avatar and Follow Button */}
      <div className="flex items-start justify-between gap-3 mb-3">
        {/* Avatar and Name */}
        <div
          className="flex-1 cursor-pointer group"
          onClick={handleProfileClick}
        >
          <div className="flex items-center gap-3 mb-2">
            {person.avatar_url ? (
              <motion.img
                src={person.avatar_url}
                alt={person.display_name}
                className="w-12 h-12 rounded-full object-cover"
                whileHover={{ scale: 1.05 }}
              />
            ) : (
              <DefaultAvatar name={person.display_name} size="md" />
            )}
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-foreground truncate group-hover:text-foreground/80 transition-colors">
                {person.display_name}
              </h3>
              <p className="text-sm text-muted-foreground truncate">
                @{person.username}
              </p>
            </div>
          </div>
        </div>

        {/* Follow Button */}
        <FollowButton
          userId={person.id}
          username={person.username}
          size="sm"
          onFollowChange={handleFollowChange}
        />
      </div>

      {/* Bio */}
      {person.bio && (
        <p className="text-sm text-muted-foreground line-clamp-2">
          {person.bio}
        </p>
      )}
    </motion.div>
  );
}
