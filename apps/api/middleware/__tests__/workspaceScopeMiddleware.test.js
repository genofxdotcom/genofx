/**
 * Tests for workspaceScopeMiddleware
 * 
 * Validates that the middleware:
 * 1. Extracts workspaceId from request (body, params, query)
 * 2. Validates user is a member of the workspace
 * 3. Attaches workspace context to req.workspace
 * 4. Returns 403 if user lacks access
 * 5. Works with existing authentication middleware
 */

const workspaceScopeMiddleware = require('../workspaceScopeMiddleware');

// Mock the database
jest.mock('../../config/db', () => ({
  query: jest.fn()
}));

// Mock the logger
jest.mock('../../utils/logger', () => ({
  log: {
    warn: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
    info: jest.fn()
  }
}));

const db = require('../../config/db');

describe('workspaceScopeMiddleware', () => {
  let req, res, next;

  beforeEach(() => {
    req = {
      user: { id: 123, sub: null, userId: null },
      body: {},
      params: {},
      query: {}
    };

    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis()
    };

    next = jest.fn();

    // Clear all mocks
    jest.clearAllMocks();
  });

  describe('workspaceId extraction', () => {
    it('should extract workspaceId from req.body', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('workspace_members'),
        [456, 123]
      );
      expect(next).toHaveBeenCalled();
    });

    it('should extract workspaceId from req.params', async () => {
      req.params.workspaceId = 789;
      db.query.mockResolvedValue({
        rows: [{
          id: 789,
          name: 'Test Workspace',
          plan: 'enterprise',
          ram_tier: '8gb',
          role: 'admin',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('workspace_members'),
        [789, 123]
      );
      expect(next).toHaveBeenCalled();
    });

    it('should extract workspaceId from req.query', async () => {
      req.query.workspaceId = 999;
      db.query.mockResolvedValue({
        rows: [{
          id: 999,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'member',
          session_access: false
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('workspace_members'),
        [999, 123]
      );
      expect(next).toHaveBeenCalled();
    });

    it('should prioritize body over params and query', async () => {
      req.body.workspaceId = 111;
      req.params.workspaceId = 222;
      req.query.workspaceId = 333;

      db.query.mockResolvedValue({
        rows: [{
          id: 111,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('workspace_members'),
        [111, 123]
      );
    });

    it('should return 400 if workspaceId is missing', async () => {
      await workspaceScopeMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: 'workspaceId is required'
        })
      );
      expect(next).not.toHaveBeenCalled();
    });
  });

  describe('authentication validation', () => {
    it('should return 401 if user is not authenticated', async () => {
      req.body.workspaceId = 456;
      req.user = null;

      await workspaceScopeMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: 'Authentication required'
        })
      );
      expect(next).not.toHaveBeenCalled();
    });

    it('should extract userId from req.user.id', async () => {
      req.body.workspaceId = 456;
      req.user = { id: 123 };

      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('workspace_members'),
        [456, 123]
      );
    });

    it('should extract userId from req.user.sub', async () => {
      req.body.workspaceId = 456;
      req.user = { sub: 456 };

      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('workspace_members'),
        [456, 456]
      );
    });

    it('should extract userId from req.user.userId', async () => {
      req.body.workspaceId = 456;
      req.user = { userId: 789 };

      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('workspace_members'),
        [456, 789]
      );
    });
  });

  describe('workspace membership validation', () => {
    it('should return 403 if user is not a member of the workspace', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({ rows: [] });

      await workspaceScopeMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: expect.stringContaining('not a member')
        })
      );
      expect(next).not.toHaveBeenCalled();
    });

    it('should allow access if user is a member with owner role', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should allow access if user is a member with admin role', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'enterprise',
          ram_tier: '8gb',
          role: 'admin',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });

    it('should allow access if user is a member with member role', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'member',
          session_access: false
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
    });
  });

  describe('workspace context attachment', () => {
    it('should attach workspace context to req.workspace', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'My Workspace',
          plan: 'enterprise',
          ram_tier: '16gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(req.workspace).toEqual({
        id: 456,
        name: 'My Workspace',
        plan: 'enterprise',
        ram_tier: '16gb'
      });
    });

    it('should use default plan if not provided', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: null,
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(req.workspace.plan).toBe('free');
    });

    it('should use default ram_tier if not provided', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: null,
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(req.workspace.ram_tier).toBe('4gb');
    });

    it('should attach member context to req.workspaceMember', async () => {
      req.body.workspaceId = 456;
      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'admin',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(req.workspaceMember).toEqual({
        userId: 123,
        role: 'admin',
        session_access: true
      });
    });
  });

  describe('error handling', () => {
    it('should return 500 on database error', async () => {
      req.body.workspaceId = 456;
      db.query.mockRejectedValue(new Error('Database connection failed'));

      await workspaceScopeMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: 'Internal server error while validating workspace access'
        })
      );
      expect(next).not.toHaveBeenCalled();
    });

    it('should log error details on database error', async () => {
      const { log } = require('../../utils/logger');
      req.body.workspaceId = 456;
      const error = new Error('Database connection failed');
      db.query.mockRejectedValue(error);

      await workspaceScopeMiddleware(req, res, next);

      expect(log.error).toHaveBeenCalledWith(
        expect.stringContaining('Error validating workspace membership'),
        expect.objectContaining({
          error: 'Database connection failed'
        })
      );
    });
  });

  describe('integration with authentication middleware', () => {
    it('should work after authenticateToken middleware sets req.user', async () => {
      // Simulate authenticateToken middleware setting req.user
      req.user = { id: 123 };
      req.body.workspaceId = 456;

      db.query.mockResolvedValue({
        rows: [{
          id: 456,
          name: 'Test Workspace',
          plan: 'free',
          ram_tier: '4gb',
          role: 'owner',
          session_access: true
        }]
      });

      await workspaceScopeMiddleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(req.workspace).toBeDefined();
      expect(req.workspaceMember).toBeDefined();
    });

    it('should reject if authenticateToken did not set req.user', async () => {
      req.user = null;
      req.body.workspaceId = 456;

      await workspaceScopeMiddleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });
  });
});
