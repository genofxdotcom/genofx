/**
 * GitHub OAuth Client
 * Handles GitHub OAuth authentication and token management
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7
 */

const axios = require('axios');
const crypto = require('crypto');

class GitHubOAuthClient {
  constructor(config = {}) {
    this.clientId = config.clientId || process.env.GITHUB_CLIENT_ID;
    this.clientSecret = config.clientSecret || process.env.GITHUB_CLIENT_SECRET;
    this.redirectUri = config.redirectUri || process.env.GITHUB_REDIRECT_URI;
    this.scopes = config.scopes || ['repo', 'workflow', 'user:email'];
    this.baseUrl = 'https://github.com';
    this.apiUrl = 'https://api.github.com';

    if (!this.clientId || !this.clientSecret) {
      throw new Error('GitHub OAuth credentials are required');
    }
  }

  /**
   * Generate authorization URL
   * @param {Object} options - Options
   * @returns {Object} Authorization URL and state
   */
  generateAuthorizationUrl(options = {}) {
    const state = crypto.randomBytes(32).toString('hex');
    const scopes = options.scopes || this.scopes;

    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      scope: scopes.join(' '),
      state,
      allow_signup: options.allowSignup !== false,
    });

    const authUrl = `${this.baseUrl}/login/oauth/authorize?${params.toString()}`;

    return {
      authUrl,
      state,
    };
  }

  /**
   * Exchange authorization code for access token
   * @param {string} code - Authorization code
   * @param {string} state - State parameter
   * @returns {Promise<Object>} Token response
   */
  async exchangeCodeForToken(code, state) {
    if (!code) {
      throw new Error('Authorization code is required');
    }

    if (!state) {
      throw new Error('State parameter is required');
    }

    try {
      const response = await axios.post(
        `${this.baseUrl}/login/oauth/access_token`,
        {
          client_id: this.clientId,
          client_secret: this.clientSecret,
          code,
          redirect_uri: this.redirectUri,
          state,
        },
        {
          headers: {
            Accept: 'application/json',
          },
        }
      );

      if (response.data.error) {
        throw new Error(`OAuth error: ${response.data.error_description}`);
      }

      return {
        accessToken: response.data.access_token,
        tokenType: response.data.token_type || 'bearer',
        scope: response.data.scope,
        expiresIn: response.data.expires_in,
      };
    } catch (error) {
      throw new Error(`Failed to exchange code for token: ${error.message}`);
    }
  }

  /**
   * Refresh access token
   * @param {string} refreshToken - Refresh token
   * @returns {Promise<Object>} New token response
   */
  async refreshToken(refreshToken) {
    if (!refreshToken) {
      throw new Error('Refresh token is required');
    }

    try {
      const response = await axios.post(
        `${this.baseUrl}/login/oauth/access_token`,
        {
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        },
        {
          headers: {
            Accept: 'application/json',
          },
        }
      );

      if (response.data.error) {
        throw new Error(`OAuth error: ${response.data.error_description}`);
      }

      return {
        accessToken: response.data.access_token,
        tokenType: response.data.token_type || 'bearer',
        scope: response.data.scope,
        expiresIn: response.data.expires_in,
        refreshToken: response.data.refresh_token || refreshToken,
      };
    } catch (error) {
      throw new Error(`Failed to refresh token: ${error.message}`);
    }
  }

  /**
   * Revoke access token
   * @param {string} accessToken - Access token to revoke
   * @returns {Promise<boolean>} Success status
   */
  async revokeToken(accessToken) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    try {
      await axios.delete(
        `${this.apiUrl}/applications/${this.clientId}/grants`,
        {
          auth: {
            username: this.clientId,
            password: this.clientSecret,
          },
          data: {
            access_token: accessToken,
          },
        }
      );

      return true;
    } catch (error) {
      // GitHub returns 204 No Content on success, which axios treats as error
      if (error.response && error.response.status === 204) {
        return true;
      }

      throw new Error(`Failed to revoke token: ${error.message}`);
    }
  }

  /**
   * Get authenticated user information
   * @param {string} accessToken - Access token
   * @returns {Promise<Object>} User information
   */
  async getUser(accessToken) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    try {
      const response = await axios.get(`${this.apiUrl}/user`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      return {
        id: response.data.id,
        login: response.data.login,
        name: response.data.name,
        email: response.data.email,
        avatar_url: response.data.avatar_url,
        bio: response.data.bio,
        company: response.data.company,
        location: response.data.location,
        blog: response.data.blog,
        public_repos: response.data.public_repos,
        followers: response.data.followers,
        following: response.data.following,
      };
    } catch (error) {
      throw new Error(`Failed to get user information: ${error.message}`);
    }
  }

  /**
   * Get user repositories
   * @param {string} accessToken - Access token
   * @param {Object} options - Options
   * @returns {Promise<Array>} User repositories
   */
  async getUserRepositories(accessToken, options = {}) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    try {
      const params = {
        per_page: options.perPage || 30,
        page: options.page || 1,
        sort: options.sort || 'updated',
        direction: options.direction || 'desc',
      };

      const response = await axios.get(`${this.apiUrl}/user/repos`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
        params,
      });

      return response.data.map((repo) => ({
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        description: repo.description,
        url: repo.html_url,
        cloneUrl: repo.clone_url,
        sshUrl: repo.ssh_url,
        isPrivate: repo.private,
        isForked: repo.fork,
        stars: repo.stargazers_count,
        watchers: repo.watchers_count,
        language: repo.language,
        topics: repo.topics,
        updatedAt: repo.updated_at,
      }));
    } catch (error) {
      throw new Error(`Failed to get user repositories: ${error.message}`);
    }
  }

  /**
   * Get repository information
   * @param {string} accessToken - Access token
   * @param {string} owner - Repository owner
   * @param {string} repo - Repository name
   * @returns {Promise<Object>} Repository information
   */
  async getRepository(accessToken, owner, repo) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    if (!owner || !repo) {
      throw new Error('Owner and repository name are required');
    }

    try {
      const response = await axios.get(`${this.apiUrl}/repos/${owner}/${repo}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      return {
        id: response.data.id,
        name: response.data.name,
        fullName: response.data.full_name,
        description: response.data.description,
        url: response.data.html_url,
        cloneUrl: response.data.clone_url,
        sshUrl: response.data.ssh_url,
        isPrivate: response.data.private,
        isForked: response.data.fork,
        stars: response.data.stargazers_count,
        watchers: response.data.watchers_count,
        language: response.data.language,
        topics: response.data.topics,
        updatedAt: response.data.updated_at,
      };
    } catch (error) {
      throw new Error(`Failed to get repository information: ${error.message}`);
    }
  }

  /**
   * Validate access token
   * @param {string} accessToken - Access token
   * @returns {Promise<boolean>} Token validity
   */
  async validateToken(accessToken) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    try {
      await axios.get(`${this.apiUrl}/user`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      return true;
    } catch (error) {
      if (error.response && error.response.status === 401) {
        return false;
      }

      throw new Error(`Failed to validate token: ${error.message}`);
    }
  }

  /**
   * Get token scopes
   * @param {string} accessToken - Access token
   * @returns {Promise<Array>} Token scopes
   */
  async getTokenScopes(accessToken) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    try {
      const response = await axios.get(`${this.apiUrl}/user`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github.v3+json',
        },
      });

      const scopes = response.headers['x-oauth-scopes'];

      if (!scopes) {
        return [];
      }

      return scopes.split(', ').filter((s) => s.length > 0);
    } catch (error) {
      throw new Error(`Failed to get token scopes: ${error.message}`);
    }
  }
}

module.exports = GitHubOAuthClient;
