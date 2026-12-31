/**
 * ProfileRouter Utility
 *
 * Provides consistent routing for user profile pages across the application.
 * All profile links should use the `/u/{username}` format for consistency and maintainability.
 *
 * @module utils/profileRouter
 */

/**
 * Generates a profile route path for a given username.
 *
 * This function ensures all profile navigation uses a consistent format (`/u/{username}`)
 * throughout the application. It validates the username and returns the properly formatted route.
 *
 * @param {string} username - The username to generate a route for
 * @returns {string} The profile route path in the format `/u/{username}`
 *
 * @throws {Error} If username is empty or contains only whitespace
 *
 * @example
 * // Basic usage
 * getProfileRoute('john_doe') // Returns: '/u/john_doe'
 *
 * @example
 * // With special characters (allowed)
 * getProfileRoute('user-123') // Returns: '/u/user-123'
 *
 * @example
 * // Error case
 * getProfileRoute('') // Throws: Error: Username cannot be empty
 */
export function getProfileRoute(username: string): string {
  // Validate input
  if (!username || typeof username !== 'string') {
    throw new Error('Username must be a non-empty string');
  }

  const trimmedUsername = username.trim();

  if (trimmedUsername.length === 0) {
    throw new Error('Username cannot be empty or contain only whitespace');
  }

  // Return the standardized profile route
  return `/u/${trimmedUsername}`;
}

/**
 * Checks if a given route is a profile route.
 *
 * Useful for conditional logic based on whether a route is a profile page.
 *
 * @param {string} route - The route path to check
 * @returns {boolean} True if the route matches the profile route pattern
 *
 * @example
 * isProfileRoute('/u/john_doe') // Returns: true
 * isProfileRoute('/community/posts') // Returns: false
 */
function isProfileRoute(route: string): boolean {
  if (!route || typeof route !== 'string') {
    return false;
  }

  return /^\/u\/[^/]+$/.test(route);
}

/**
 * Extracts the username from a profile route.
 *
 * Useful for parsing route parameters and extracting the username.
 *
 * @param {string} route - The profile route path
 * @returns {string | null} The extracted username, or null if the route is not a valid profile route
 *
 * @example
 * extractUsernameFromRoute('/u/john_doe') // Returns: 'john_doe'
 * extractUsernameFromRoute('/community/posts') // Returns: null
 */
function extractUsernameFromRoute(route: string): string | null {
  if (!isProfileRoute(route)) {
    return null;
  }

  const match = route.match(/^\/u\/([^/]+)$/);
  return match ? match[1] : null;
}
