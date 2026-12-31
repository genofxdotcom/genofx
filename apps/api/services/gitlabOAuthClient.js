/**
 * GitLab OAuth Client
 * Handles GitLab OAuth authentication and token management
 * Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7
 */

const axios = require('axios');
const crypto = require('crypto');

class GitLabOAuthClient {
  constructor(config = {}) {
    this.clientId = config.clientId || process.env.GITLAB_CLIENT_ID;
    this.clientSecret = config.clientSecret || process.env.GITLAB_CLIENT_SECRET;
    this.redirectUri = config.redirectUri || process.env.GITLAB_REDIRECT_URI;
    this.scopes = config.scopes || ['api', 'read_repository', 'write_repository'];
    this.baseUrl = config.baseUrl || process.env.GITLAB_BASE_URL || 'https://gitlab.com';

    if (!this.clientId || !this.clientSecret) {
      throw new Error('GitLab OAuth credentials are required');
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
      response_type: 'code',
      scope: scopes.join(' '),
      state,
    });

    const authUrl = `${this.baseUrl}/oauth/authorize?${params.toString()}`;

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
        `${this.baseUrl}/oauth/token`,
        {
          client_id: this.clientId,
          client_secret: this.clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: this.redirectUri,
        },
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      if (response.data.error) {
        throw new Error(`OAuth error: ${response.data.error_description}`);
      }

      return {
        accessToken: response.data.access_token,
        tokenType: response.data.token_type || 'Bearer',
        scope: response.data.scope,
        expiresIn: response.data.expires_in,
        refreshToken: response.data.refresh_token,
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
        `${this.baseUrl}/oauth/token`,
        {
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        },
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      if (response.data.error) {
        throw new Error(`OAuth error: ${response.data.error_description}`);
      }

      return {
        accessToken: response.data.access_token,
        tokenType: response.data.token_type || 'Bearer',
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
      await axios.post(
        `${this.baseUrl}/oauth/revoke`,
        {
          client_id: this.clientId,
          client_secret: this.clientSecret,
          token: accessToken,
        },
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      return true;
    } catch (error) {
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
      const response = await axios.get(`${this.baseUrl}/api/v4/user`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      return {
        id: response.data.id,
        username: response.data.username,
        name: response.data.name,
        email: response.data.email,
        avatar_url: response.data.avatar_url,
        bio: response.data.bio,
        location: response.data.location,
        website_url: response.data.website_url,
        public_repos: response.data.projects_limit,
        followers: response.data.followers,
        following: response.data.following,
      };
    } catch (error) {
      throw new Error(`Failed to get user information: ${error.message}`);
    }
  }

  /**
   * Get user projects
   * @param {string} accessToken - Access token
   * @param {Object} options - Options
   * @returns {Promise<Array>} User projects
   */
  async getUserProjects(accessToken, options = {}) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    try {
      const params = {
        per_page: options.perPage || 30,
        page: options.page || 1,
        order_by: options.orderBy || 'updated_at',
        sort: options.sort || 'desc',
      };

      const response = await axios.get(`${this.baseUrl}/api/v4/projects`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        params,
      });

      return response.data.map((project) => ({
        id: project.id,
        name: project.name,
        path: project.path,
        pathWithNamespace: project.path_with_namespace,
        description: project.description,
        url: project.web_url,
        httpUrl: project.http_url_to_repo,
        sshUrl: project.ssh_url_to_repo,
        isPrivate: project.visibility === 'private',
        isForked: project.forked_from_project !== null,
        stars: project.star_count,
        language: project.language,
        topics: project.topics,
        updatedAt: project.updated_at,
      }));
    } catch (error) {
      throw new Error(`Failed to get user projects: ${error.message}`);
    }
  }

  /**
   * Get project information
   * @param {string} accessToken - Access token
   * @param {string|number} projectId - Project ID or path
   * @returns {Promise<Object>} Project information
   */
  async getProject(accessToken, projectId) {
    if (!accessToken) {
      throw new Error('Access token is required');
    }

    if (!projectId) {
      throw new Error('Project ID is required');
    }

    try {
      const encodedProjectId = encodeURIComponent(projectId);
      const response = await axios.get(`${this.baseUrl}/api/v4/projects/${encodedProjectId}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      return {
        id: response.data.id,
        name: response.data.name,
        path: response.data.path,
        pathWithNamespace: response.data.path_with_namespace,
        description: response.data.description,
        url: response.data.web_url,
        httpUrl: response.data.http_url_to_repo,
        sshUrl: response.data.ssh_url_to_repo,
        isPrivate: response.data.visibility === 'private',
        isForked: response.data.forked_from_project !== null,
        stars: response.data.star_count,
        language: response.data.language,
        topics: response.data.topics,
        updatedAt: response.data.updated_at,
      };
    } catch (error) {
      throw new Error(`Failed to get project information: ${error.message}`);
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
      await axios.get(`${this.baseUrl}/api/v4/user`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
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
      const response = await axios.get(`${this.baseUrl}/api/v4/user`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      // GitLab doesn't return scopes in user endpoint, return from token info
      return this.scopes;
    } catch (error) {
      throw new Error(`Failed to get token scopes: ${error.message}`);
    }
  }
}

module.exports = GitLabOAuthClient;
