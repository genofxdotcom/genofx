/**
 * Tests for POST /api/marketplace/submit endpoint
 * Validates: Requirements 6.2, 6.3
 */

const express = require('express');
const request = require('supertest');

// Mock the database module
jest.mock('../../config/db', () => ({
  query: jest.fn(),
  pool: null,
  isRDSEnabled: () => true,
}));

// Mock the auth middleware
jest.mock('../../middleware/auth', () => ({
  authenticateToken: (req, res, next) => {
    req.user = { id: 42, sub: 42, email: 'testuser@example.com' };
    next();
  },
  requireAuth: (req, res, next) => next(),
}));

const { query } = require('../../config/db');
const marketplaceRoutes = require('../marketplaceRoutes');

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/marketplace', marketplaceRoutes);
  return app;
}

describe('POST /api/marketplace/submit', () => {
  let app;

  beforeEach(() => {
    app = createApp();
    jest.clearAllMocks();
  });

  it('should create a submission in user_submitted_apps with status "pending"', async () => {
    const mockSubmission = {
      id: 7,
      name: 'My Cool App',
      docker_hub_url: 'myuser/coolapp:latest',
      description: 'A cool app for everyone',
      category: 'productivity',
      status: 'pending',
      created_at: '2025-01-01T00:00:00.000Z',
    };

    query.mockResolvedValueOnce({ rows: [mockSubmission] });

    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({
        name: 'My Cool App',
        dockerImage: 'myuser/coolapp:latest',
        description: 'A cool app for everyone',
        category: 'productivity',
      });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: 7,
      message: 'App submitted for review',
    });

    // Verify it inserts into user_submitted_apps with correct params
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO user_submitted_apps'),
      [42, 'My Cool App', 'myuser/coolapp:latest', 'A cool app for everyone', 'productivity']
    );

    // Verify status is 'pending' in the SQL
    expect(query.mock.calls[0][0]).toContain("'pending'");
  });

  it('should return 400 when name is missing', async () => {
    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({
        dockerImage: 'myuser/app:latest',
        description: 'Some description',
        category: 'tools',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('name');
    expect(query).not.toHaveBeenCalled();
  });

  it('should return 400 when dockerImage is missing', async () => {
    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({
        name: 'My App',
        description: 'Some description',
        category: 'tools',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('dockerImage');
    expect(query).not.toHaveBeenCalled();
  });

  it('should return 400 when description is missing', async () => {
    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({
        name: 'My App',
        dockerImage: 'myuser/app:latest',
        category: 'tools',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('description');
    expect(query).not.toHaveBeenCalled();
  });

  it('should return 400 when category is missing', async () => {
    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({
        name: 'My App',
        dockerImage: 'myuser/app:latest',
        description: 'Some description',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('category');
    expect(query).not.toHaveBeenCalled();
  });

  it('should return 400 listing all missing fields when multiple are absent', async () => {
    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('name');
    expect(res.body.error).toContain('dockerImage');
    expect(res.body.error).toContain('description');
    expect(res.body.error).toContain('category');
    expect(query).not.toHaveBeenCalled();
  });

  it('should return the submission ID and confirmation message', async () => {
    query.mockResolvedValueOnce({
      rows: [{
        id: 99,
        name: 'Test App',
        docker_hub_url: 'test/app:v1',
        description: 'A test app',
        category: 'development',
        status: 'pending',
        created_at: '2025-06-01T12:00:00.000Z',
      }]
    });

    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({
        name: 'Test App',
        dockerImage: 'test/app:v1',
        description: 'A test app',
        category: 'development',
      });

    expect(res.status).toBe(201);
    expect(res.body.id).toBe(99);
    expect(res.body.message).toBe('App submitted for review');
  });

  it('should return 500 when database insert fails', async () => {
    query.mockRejectedValueOnce(new Error('DB connection failed'));

    const res = await request(app)
      .post('/api/marketplace/submit')
      .send({
        name: 'Fail App',
        dockerImage: 'fail/app:latest',
        description: 'This will fail',
        category: 'tools',
      });

    expect(res.status).toBe(500);
    expect(res.body.error).toBe('DB connection failed');
  });
});
