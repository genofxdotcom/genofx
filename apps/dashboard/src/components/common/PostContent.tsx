import React from 'react';
import { detectHashtags } from '../../utils/hashtagDetector';
import { HashtagLink } from './HashtagLink';

/**
 * PostContent component props
 */
export interface PostContentProps {
  content: string;
  className?: string;
  onHashtagClick?: (hashtag: string) => void;
}

/**
 * PostContent Component
 * 
 * Renders post text with hashtag support.
 * Automatically detects and renders hashtags as clickable links.
 * 
 * Features:
 * - Parses post text with HashtagDetector
 * - Renders text with HashtagLink components
 * - Applies consistent styling with mentions
 * - Handles multiple hashtags
 * - Theme-aware colors
 */
export function PostContent({
  content,
  className = '',
  onHashtagClick
}: PostContentProps) {
  if (!content) {
    return null;
  }

  // Detect hashtags in content
  const hashtags = detectHashtags(content);

  // If no hashtags, return plain text
  if (hashtags.length === 0) {
    return (
      <p className={`text-foreground whitespace-pre-wrap break-words ${className}`}>
        {content}
      </p>
    );
  }

  // Build array of text segments and hashtag links
  const segments: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const hashtag of hashtags) {
    // Add text before hashtag
    if (hashtag.index > lastIndex) {
      segments.push(
        <span key={`text-${lastIndex}`}>
          {content.substring(lastIndex, hashtag.index)}
        </span>
      );
    }

    // Add hashtag link
    segments.push(
      <HashtagLink
        key={`hashtag-${hashtag.index}`}
        hashtag={hashtag.hashtag}
        onClick={onHashtagClick}
      />
    );

    lastIndex = hashtag.index + hashtag.length;
  }

  // Add remaining text after last hashtag
  if (lastIndex < content.length) {
    segments.push(
      <span key={`text-${lastIndex}`}>
        {content.substring(lastIndex)}
      </span>
    );
  }

  return (
    <p className={`text-foreground whitespace-pre-wrap break-words ${className}`}>
      {segments}
    </p>
  );
}
