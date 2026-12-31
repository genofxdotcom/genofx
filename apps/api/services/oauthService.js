// OAuth Service for Apps
// Implements OAuth 2.0 Client Credentials flow

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const dynamoService = require('./dynamoService');
const appRegistryService = require('./appRegistryService');

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
const ACCESS_TOKEN_EXPIRY = 3600; // 1 hour
const REFRESH_TOKEN_EXPIRY = 30 * 24 * 3600; // 30 days

const TABLES = {
  TOKENS: 'genofx-oauth-tokens',
  REVOCATIONS: 'genofx-token-revocations',
};

class OAuthService {
  
  // ============================================
  // TOKEN GENERATION
  // ============================================
  
  async issueToken(clientId, clientSecret, scopes = []) {
    // Validate client credentials
    const install = await appRegistryService.getInstallByClientId(clientId);
    if (!install) {
      throw new Error('Invalid client credentials');
    }
    
    if (install.clientSecret !== clientSecret) {
      throw new Error('Invalid client credentials');
    }
    
    if (install.status !== 'active') {
      throw new Error('App install is not active');
    }
    
    // Validate requested scopes against granted permissions
    const grantedScopes = install.permissionsGranted || [];
    const requestedScopes = scopes.length > 0 ? scopes : grantedScopes;
    
    const validScopes = requestedScopes.filter(scope => grantedScopes.includes(scope));
    
    if (validScopes.length === 0) {
      throw new Error('No valid scopes requested');
    }
    
    // Generate access token
    const accessToken = this.generateAccessToken({
      clientId,
      appId: install.appId,
      workspaceId: install.workspaceId,
      scopes: validScopes,
      installId: install.id,
    });
    
    // Generate refresh token
    const refreshToken = this.generateRefreshToken();
    
    // Store tokens
    await this.storeToken({
      clientId,
      accessToken,
      refreshToken,
      scopes: validScopes,
      expiresAt: new Date(Date.now() + ACCESS_TOKEN_EXPIRY * 1000).toISOString(),
      createdAt: new Date().toISOString(),
    });
    
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_EXPIRY,
      refresh_token: refreshToken,
      scope: validScopes.join(' '),
    };
  }
  
  async refreshToken(refreshToken) {
    // Find token in DB
    const result = await dynamoService.scan(TABLES.TOKENS);
    const tokens = result?.Items || [];
    const tokenRecord = tokens.find(t => t.refreshToken === refreshToken);
    
    if (!tokenRecord) {
      throw new Error('Invalid refresh token');
    }
    
    // Check if revoked
    const isRevoked = await this.isTokenRevoked(tokenRecord.accessToken);
    if (isRevoked) {
      throw new Error('Token has been revoked');
    }
    
    // Issue new tokens
    return await this.issueToken(tokenRecord.clientId, null, tokenRecord.scopes);
  }
  
  generateAccessToken(payload) {
    const jti = crypto.randomBytes(16).toString('hex');
    
    return jwt.sign(
      {
        ...payload,
        jti,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + ACCESS_TOKEN_EXPIRY,
      },
      JWT_SECRET,
      { algorithm: 'HS256' }
    );
  }
  
  generateRefreshToken() {
    return crypto.randomBytes(32).toString('hex');
  }
  
  verifyAccessToken(token) {
    try {
      return jwt.verify(token, JWT_SECRET);
    } catch (error) {
      throw new Error('Invalid or expired token');
    }
  }
  
  // ============================================
  // TOKEN STORAGE
  // ============================================
  
  async storeToken(tokenData) {
    const id = crypto.randomBytes(16).toString('hex');
    await dynamoService.put(TABLES.TOKENS, { id, ...tokenData });
  }
  
  async getToken(clientId) {
    const tokens = await dynamoService.scan(TABLES.TOKENS);
    return tokens.find(t => t.clientId === clientId);
  }
  
  // ============================================
  // REVOCATION
  // ============================================
  
  async revokeToken(token) {
    try {
      const decoded = this.verifyAccessToken(token);
      
      const revocation = {
        jti: decoded.jti,
        revokedAt: new Date().toISOString(),
        reason: 'Manual revocation',
      };
      
      await dynamoService.put(TABLES.REVOCATIONS, revocation);
      return true;
    } catch (error) {
      console.error('Error revoking token:', error);
      return false;
    }
  }
  
  async isTokenRevoked(token) {
    try {
      const decoded = this.verifyAccessToken(token);
      const revocations = await dynamoService.scan(TABLES.REVOCATIONS);
      return revocations.some(r => r.jti === decoded.jti);
    } catch (error) {
      return true; // Treat invalid tokens as revoked
    }
  }
  
  // ============================================
  // VALIDATION
  // ============================================
  
  async validateTokenAndScopes(token, requiredScopes = []) {
    // Check if revoked
    const isRevoked = await this.isTokenRevoked(token);
    if (isRevoked) {
      throw new Error('Token has been revoked');
    }
    
    // Verify and decode
    const decoded = this.verifyAccessToken(token);
    
    // Check scopes
    if (requiredScopes.length > 0) {
      const grantedScopes = decoded.scopes || [];
      const hasAllScopes = requiredScopes.every(scope => grantedScopes.includes(scope));
      
      if (!hasAllScopes) {
        throw new Error(`Insufficient scopes. Required: ${requiredScopes.join(', ')}`);
      }
    }
    
    return decoded;
  }
}

module.exports = new OAuthService();
