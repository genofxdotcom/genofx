/**
 * Hashtag Detection Utility
 * 
 * Detects and extracts hashtags from text content.
 * Handles edge cases like punctuation and multiple hashtags.
 */

/**
 * Hashtag match result
 */
export interface HashtagMatch {
  text: string;
  hashtag: string;
  index: number;
  length: number;
}

/**
 * Regex pattern for hashtag detection
 * Matches: #word, #word123, #word_123
 * Does NOT match: ##word, #123 (must start with letter)
 */
const HASHTAG_REGEX = /#([a-zA-Z][a-zA-Z0-9_]*)/g;

/**
 * Punctuation that can follow a hashtag
 */
const TRAILING_PUNCTUATION = /[.,!?;:\-—–]/;

/**
 * Detect hashtags in text
 * 
 * Features:
 * - Detects hashtags starting with #
 * - Handles hashtags at end of sentences
 * - Handles hashtags with trailing punctuation
 * - Detects multiple hashtags in single text
 * - Returns array of hashtag matches
 * 
 * @param text - Text to search for hashtags
 * @returns Array of hashtag matches
 */
export function detectHashtags(text: string): HashtagMatch[] {
  if (!text || typeof text !== 'string') {
    return [];
  }

  const matches: HashtagMatch[] = [];
  let match;

  // Reset regex state
  HASHTAG_REGEX.lastIndex = 0;

  while ((match = HASHTAG_REGEX.exec(text)) !== null) {
    const fullMatch = match[0]; // e.g., "#hashtag"
    const hashtag = match[1]; // e.g., "hashtag"
    const index = match.index;

    // Check if hashtag is followed by punctuation
    const nextCharIndex = index + fullMatch.length;
    const nextChar = text[nextCharIndex];
    const hasPunctuation = nextChar && TRAILING_PUNCTUATION.test(nextChar);

    matches.push({
      text: fullMatch,
      hashtag: hashtag.toLowerCase(),
      index,
      length: fullMatch.length
    });
  }

  return matches;
}

/**
 * Extract unique hashtags from text
 * 
 * @param text - Text to extract hashtags from
 * @returns Array of unique hashtags (lowercase)
 */
function extractHashtags(text: string): string[] {
  const matches = detectHashtags(text);
  const unique = new Set(matches.map(m => m.hashtag));
  return Array.from(unique);
}

/**
 * Check if text contains hashtags
 * 
 * @param text - Text to check
 * @returns True if text contains at least one hashtag
 */
function hasHashtags(text: string): boolean {
  return detectHashtags(text).length > 0;
}

/**
 * Replace hashtags in text with a custom replacement
 * 
 * @param text - Text to process
 * @param replacer - Function to replace each hashtag
 * @returns Text with hashtags replaced
 */
function replaceHashtags(
  text: string,
  replacer: (hashtag: string, fullMatch: string) => string
): string {
  const matches = detectHashtags(text);
  
  if (matches.length === 0) {
    return text;
  }

  // Sort matches in reverse order to maintain correct indices
  const sortedMatches = [...matches].sort((a, b) => b.index - a.index);

  let result = text;
  for (const match of sortedMatches) {
    const replacement = replacer(match.hashtag, match.text);
    result = result.substring(0, match.index) + replacement + result.substring(match.index + match.length);
  }

  return result;
}

/**
 * Normalize hashtag (remove # and convert to lowercase)
 * 
 * @param hashtag - Hashtag to normalize (with or without #)
 * @returns Normalized hashtag
 */
function normalizeHashtag(hashtag: string): string {
  return hashtag.replace(/^#/, '').toLowerCase();
}

/**
 * Validate hashtag format
 * 
 * @param hashtag - Hashtag to validate (with or without #)
 * @returns True if hashtag is valid
 */
function isValidHashtag(hashtag: string): boolean {
  const normalized = normalizeHashtag(hashtag);
  return /^[a-zA-Z][a-zA-Z0-9_]*$/.test(normalized);
}

/**
 * Get hashtag statistics from text
 * 
 * @param text - Text to analyze
 * @returns Object with hashtag statistics
 */
function getHashtagStats(text: string): {
  count: number;
  unique: number;
  hashtags: string[];
} {
  const matches = detectHashtags(text);
  const unique = new Set(matches.map(m => m.hashtag));

  return {
    count: matches.length,
    unique: unique.size,
    hashtags: Array.from(unique)
  };
}
