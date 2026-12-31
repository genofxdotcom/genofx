/**
 * Scope Auth Middleware Tests
 * Unit tests for OAuth scope and role validation
 */

const scopeAuth = require('../middleware/scopeAuth');
const { requireRole, validateScope, hasImpliedScope } = scopeAuth;

describe('Scope Auth Middleware', () => {
  let req, res, next;

  beforeEach(() => {
    req = {
      headers: {},
      user: {},
      context: {},
    };
    res = {
      status: jest.fn().returnThis(),
      json: jest.fn(),
      set: jest.fn(),
    };
    next = jest.fn();
  });

  describe('Token Extraction', () => {
    it('should extract token from Bearer header', async () => {
      req.headers.authorization = 'Bearer test-token-123';
      const middleware = scopeAuth.verifyOAuthToken(req, res, next);
      // Token extraction happens, next called if valid
      expect(next).toHaveBeenCalledOrError();
    });

    it('should reject missing authorization header', async () => {
      const middleware = scopeAuth.verifyOAuthToken(req, res, next);
      expect(res.status).toHaveBeenCalledWith(401);
    });
  });

  describe('Scope Validation', () => {
    beforeEach(() => {
      req.user = {
        id: 'user-123',
        scopes: ['notifications:send', 'notifications:read', 'database:read'],
      };
    });

    it('should allow requests with matching scope', () => {
      const middleware = validateScope('notifications:send');
      middleware(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it('should deny requests without matching scope', () => {
      const middleware = validateScope('notifications:admin');
      middleware(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it('should check multiple scopes with OR logic', () => {
      const middleware = validateScope(['notifications:send', 'notifications:admin']);
      req.user.scopes = ['notifications:send'];
      middleware(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it('should check multiple scopes with AND logic', () => {
      const middleware = validateScope(
        ['notifications:send', 'notifications:read'],
        { requireAll: true }
      );
      req.user.scopes = ['notifications:send'];
      middleware(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('Scope Implication (Hierarchy)', () => {
    it('notifications:admin should imply notifications:send', () => {
      const result = hasImpliedScope('notifications:send', 'notifications:admin');
      expect(result).toBe(true);
    });

    it('notifications:send should not imply notifications:admin', () => {
      const result = hasImpliedScope('notifications:admin', 'notifications:send');
      expect(result).toBe(false);
    });

    it('database:admin should imply database:write and database:read', () => {
      expect(hasImpliedScope('database:write', 'database:admin')).toBe(true);
      expect(hasImpliedScope('database:read', 'database:admin')).toBe(true);
    });

    it('notifications:send should imply notifications:read (data access)', () => {
      expect(hasImpliedScope('notifications:read', 'notifications:send')).toBe(true);
    });
  });

  describe('Role-Based Access Control', () => {
    beforeEach(() => {
      req.user = {
        id: 'user-123',
        roles: ['user', 'moderator'],
      };
    });

    it('should allow user with required role', () => {
      const middleware = requireRole('moderator');
      middleware(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it('should deny user without required role', () => {
      const middleware = requireRole('admin');
      middleware(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it('should allow multiple role options (OR)', () => {
      const middleware = requireRole(['superadmin', 'moderator']);
      middleware(req, res, next);
      expect(next).toHaveBeenCalled();
    });

    it('should deny all options missing (OR)', () => {
      const middleware = requireRole(['superadmin', 'admin']);
      middleware(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('Security Event Emission', () => {
    it('should emit scope_violation event on access denial', () => {
      req.user = { id: 'user-123', scopes: ['database:read'] };
      req.context = { emitSecurityEvent: jest.fn() };

      const middleware = validateScope('notifications:send');
      middleware(req, res, next);

      expect(req.context.emitSecurityEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'scope_violation',
          userId: 'user-123',
          requiredScope: 'notifications:send',
          userScopes: ['database:read'],
        })
      );
    });

    it('should emit role_violation event on role denial', () => {
      req.user = { id: 'user-123', roles: ['user'] };
      req.context = { emitSecurityEvent: jest.fn() };

      const middleware = requireRole('admin');
      middleware(req, res, next);

      expect(req.context.emitSecurityEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'role_violation',
          userId: 'user-123',
          requiredRole: 'admin',
          userRoles: ['user'],
        })
      );
    });
  });

  describe('Edge Cases', () => {
    it('should handle null scope gracefully', () => {
      req.user = { id: 'user-123', scopes: null };
      const middleware = validateScope('notifications:send');
      middleware(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it('should handle empty scope array', () => {
      req.user = { id: 'user-123', scopes: [] };
      const middleware = validateScope('notifications:send');
      middleware(req, res, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });

    it('should handle wildcard scopes (notifications:*)', () => {
      req.user = { id: 'user-123', scopes: ['notifications:*'] };
      const middleware = validateScope('notifications:send');
      middleware(req, res, next);
      expect(next).toHaveBeenCalled();
    });
  });
});
