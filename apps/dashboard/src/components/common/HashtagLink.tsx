import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';

/**
 * HashtagLink component props
 */
export interface HashtagLinkProps {
  hashtag: string;
  className?: string;
  onClick?: (hashtag: string) => void;
}

/**
 * HashtagLink Component
 * 
 * Renders a hashtag as a clickable link.
 * Navigates to hashtag search page when clicked.
 * 
 * Features:
 * - Clickable hashtag link
 * - Navigates to `/hashtags/:hashtag` page
 * - Distinct styling (consistent with mentions)
 * - Hover effects
 * - Theme-aware colors
 */
export function HashtagLink({
  hashtag,
  className = '',
  onClick
}: HashtagLinkProps) {
  const navigate = useNavigate();

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (onClick) {
      onClick(hashtag);
    } else {
      navigate(`/hashtags/${encodeURIComponent(hashtag)}`);
    }
  };

  return (
    <motion.a
      href={`/hashtags/${encodeURIComponent(hashtag)}`}
      onClick={handleClick}
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      className={`
        text-foreground/80 hover:text-muted-foreground 
        font-medium 
        transition-colors 
        duration-200
        cursor-pointer
        inline-block
        ${className}
      `}
      title={`Search for #${hashtag}`}
    >
      #{hashtag}
    </motion.a>
  );
}
