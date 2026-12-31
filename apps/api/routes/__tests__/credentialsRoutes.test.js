const request = require('supertest');
const express = require('express');
const credentialsRoutes = require('../credentialsRoutes');
const db = require('../../config/db');
const encryptionService = require('../../services/encryptionService');
const credentialValidatorService = require('../../services/credentialValidatorService');

jest.mock('../../config/db');
jest.mock('../../services/encryptionService');
jest.mock('../../services/credentialValidatorService');
jest.mock('../../middleware/auth', () => ({
  authenticateToken: (req, res, next) => {
    req.user = { id: 'test-user-id' };
    next();
  }
}));

describe('Credentials Routes', () => {
  let app;

  beforeEach(() => {
    app = express();
    app.use(express.json());
    app.use('/api/credentials', credentialsRoutes);
    jest.clearAllMocks();
  });

  describe('POST /api/credentials/add', () => {
    it('should add credentials successfully', async () => {
      const mockEncryptedData = { iv: 'test-iv', encryptedData: 'test-data', authTag: 'test-tag' };
      const mockCredential = {
        id: 'cred-id',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: JSON.stringify(mockEncryptedData),
        credential_type: 'api_key',
        is_default: false,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: { accountName: 'My Instagram' }
      };

      credentialValidatorService.validate.mockResolvedValue({ valid: true });
      encryptionService.encrypt.mockResolvedValue(mockEncryptedData);
      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      db.query.mockResolvedValueOnce({ rows: [] });

      const response = await request(app)
        .post('/api/credentials/add')
        .send({
          platform: 'instagram',
          label: 'My Instagram',
          credentials: { accessToken: 'token123' }
        });

      expect(response.status).toBe(201);
      expect(response.body.success).toBe(true);
      expect(response.body.credential.platform).toBe('instagram');
    });

    it('should return 400 for missing fields', async () => {
      const response = await request(app)
        .post('/api/credentials/add')
        .send({ platform: 'instagram' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('MISSING_FIELDS');
    });

    it('should return 400 for invalid platform', async () => {
      const response = await request(app)
        .post('/api/credentials/add')
        .send({
          platform: 'invalid-platform',
          label: 'Test',
          credentials: { token: 'test' }
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('INVALID_PLATFORM');
    });

    it('should return 400 for validation failure', async () => {
      credentialValidatorService.validate.mockResolvedValue({
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'Instagram access token is invalid',
        field: 'accessToken'
      });

      const response = await request(app)
        .post('/api/credentials/add')
        .send({
          platform: 'instagram',
          label: 'My Instagram',
          credentials: { accessToken: 'invalid-token' }
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('INVALID_TOKEN');
    });
  });

  describe('GET /api/credentials', () => {
    it('should list all credentials for user', async () => {
      const mockCredentials = [
        {
          id: 'cred-1',
          user_id: 'test-user-id',
          platform: 'instagram',
          label: 'Instagram 1',
          encrypted_credentials: '{}',
          credential_type: 'api_key',
          is_default: true,
          is_valid: true,
          last_validated: new Date(),
          created_at: new Date(),
          updated_at: new Date(),
          expires_at: null,
          metadata: {}
        }
      ];

      db.query.mockResolvedValue({ rows: mockCredentials });

      const response = await request(app)
        .get('/api/credentials');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.credentials).toHaveLength(1);
    });

    it('should filter credentials by platform', async () => {
      const mockCredentials = [
        {
          id: 'cred-1',
          user_id: 'test-user-id',
          platform: 'instagram',
          label: 'Instagram 1',
          encrypted_credentials: '{}',
          credential_type: 'api_key',
          is_default: true,
          is_valid: true,
          last_validated: new Date(),
          created_at: new Date(),
          updated_at: new Date(),
          expires_at: null,
          metadata: {}
        }
      ];

      db.query.mockResolvedValue({ rows: mockCredentials });

      const response = await request(app)
        .get('/api/credentials?platform=instagram');

      expect(response.status).toBe(200);
      expect(response.body.credentials).toHaveLength(1);
    });
  });

  describe('GET /api/credentials/:id', () => {
    it('should retrieve specific credential', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: '{}',
        credential_type: 'api_key',
        is_default: true,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      db.query.mockResolvedValue({ rows: [mockCredential] });

      const response = await request(app)
        .get('/api/credentials/cred-1');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.credential.id).toBe('cred-1');
    });

    it('should return 404 for non-existent credential', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const response = await request(app)
        .get('/api/credentials/non-existent');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NOT_FOUND');
    });
  });

  describe('PUT /api/credentials/:id', () => {
    it('should update credential label', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: '{}',
        credential_type: 'api_key',
        is_default: false,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      const updatedCredential = { ...mockCredential, label: 'Updated Label' };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      db.query.mockResolvedValueOnce({ rows: [updatedCredential] });
      db.query.mockResolvedValueOnce({ rows: [] });

      const response = await request(app)
        .put('/api/credentials/cred-1')
        .send({ label: 'Updated Label' });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.credential.label).toBe('Updated Label');
    });

    it('should return 404 for non-existent credential', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const response = await request(app)
        .put('/api/credentials/cred-1')
        .send({ label: 'New Label' });

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NOT_FOUND');
    });
  });

  describe('DELETE /api/credentials/:id', () => {
    it('should delete credential successfully', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: '{}',
        credential_type: 'api_key',
        is_default: false,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      db.query.mockResolvedValueOnce({ rows: [] });
      db.query.mockResolvedValueOnce({ rows: [] });

      const response = await request(app)
        .delete('/api/credentials/cred-1');

      expect(response.status).toBe(204);
    });

    it('should return 404 for non-existent credential', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const response = await request(app)
        .delete('/api/credentials/non-existent');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NOT_FOUND');
    });
  });

  describe('POST /api/credentials/:id/test', () => {
    it('should test credential successfully', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: JSON.stringify({ iv: 'test', encryptedData: 'test', authTag: 'test' }),
        credential_type: 'api_key',
        is_default: false,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      encryptionService.decrypt.mockResolvedValue(JSON.stringify({ accessToken: 'token123' }));
      credentialValidatorService.validate.mockResolvedValue({ valid: true });
      db.query.mockResolvedValueOnce({ rows: [] });
      db.query.mockResolvedValueOnce({ rows: [] });
      encryptionService.secureWipe.mockResolvedValue(undefined);

      const response = await request(app)
        .post('/api/credentials/cred-1/test');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.valid).toBe(true);
    });

    it('should return 404 for non-existent credential', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const response = await request(app)
        .post('/api/credentials/non-existent/test');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NOT_FOUND');
    });
  });

  describe('GET /api/credentials/:id/rate-limits', () => {
    it('should get rate limit info', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: '{}',
        credential_type: 'api_key',
        is_default: true,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      const mockRateLimit = {
        id: 'rl-1',
        credential_id: 'cred-1',
        platform: 'instagram',
        total_limit: 200,
        remaining: 150,
        reset: new Date(Date.now() + 3600000),
        last_updated: new Date()
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      db.query.mockResolvedValueOnce({ rows: [mockRateLimit] });

      const response = await request(app)
        .get('/api/credentials/cred-1/rate-limits');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.rateLimitInfo.remaining).toBe(150);
      expect(response.body.rateLimitInfo.percentageUsed).toBe(25);
    });

    it('should return 404 for non-existent credential', async () => {
      db.query.mockResolvedValue({ rows: [] });

      const response = await request(app)
        .get('/api/credentials/non-existent/rate-limits');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('NOT_FOUND');
    });

    it('should return null rate limit info if not found', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: '{}',
        credential_type: 'api_key',
        is_default: true,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      db.query.mockResolvedValueOnce({ rows: [] });

      const response = await request(app)
        .get('/api/credentials/cred-1/rate-limits');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.rateLimitInfo.totalLimit).toBeNull();
      expect(response.body.rateLimitInfo.remaining).toBeNull();
    });

    it('should calculate percentage used correctly', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: '{}',
        credential_type: 'api_key',
        is_default: true,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      const mockRateLimit = {
        id: 'rl-1',
        credential_id: 'cred-1',
        platform: 'instagram',
        total_limit: 100,
        remaining: 15,
        reset: new Date(Date.now() + 3600000),
        last_updated: new Date()
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      db.query.mockResolvedValueOnce({ rows: [mockRateLimit] });

      const response = await request(app)
        .get('/api/credentials/cred-1/rate-limits');

      expect(response.status).toBe(200);
      expect(response.body.rateLimitInfo.percentageUsed).toBe(85);
    });

    it('should include reset time in seconds', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: '{}',
        credential_type: 'api_key',
        is_default: true,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      const futureTime = new Date(Date.now() + 3600000);
      const mockRateLimit = {
        id: 'rl-1',
        credential_id: 'cred-1',
        platform: 'instagram',
        total_limit: 200,
        remaining: 150,
        reset: futureTime,
        last_updated: new Date()
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      db.query.mockResolvedValueOnce({ rows: [mockRateLimit] });

      const response = await request(app)
        .get('/api/credentials/cred-1/rate-limits');

      expect(response.status).toBe(200);
      expect(response.body.rateLimitInfo.resetInSeconds).toBeGreaterThan(0);
      expect(response.body.rateLimitInfo.resetInSeconds).toBeLessThanOrEqual(3600);
    });
  });

  describe('POST /api/credentials/:id/test - Error Handling', () => {
    it('should handle decryption errors', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: JSON.stringify({ iv: 'test', ciphertext: 'test', authTag: 'test' }),
        credential_type: 'api_key',
        is_default: false,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      encryptionService.decrypt.mockRejectedValue(new Error('Decryption failed'));

      const response = await request(app)
        .post('/api/credentials/cred-1/test');

      expect(response.status).toBe(500);
      expect(response.body.error).toBe('DECRYPTION_ERROR');
    });

    it('should handle validation failures', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: JSON.stringify({ iv: 'test', ciphertext: 'test', authTag: 'test' }),
        credential_type: 'api_key',
        is_default: false,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      encryptionService.decrypt.mockResolvedValue(JSON.stringify({ accessToken: 'invalid' }));
      credentialValidatorService.validate.mockResolvedValue({
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'Token is invalid'
      });
      db.query.mockResolvedValueOnce({ rows: [] });
      encryptionService.secureWipe.mockResolvedValue(undefined);

      const response = await request(app)
        .post('/api/credentials/cred-1/test');

      expect(response.status).toBe(200);
      expect(response.body.valid).toBe(false);
      expect(encryptionService.secureWipe).toHaveBeenCalled();
    });

    it('should update last_validated timestamp', async () => {
      const mockCredential = {
        id: 'cred-1',
        user_id: 'test-user-id',
        platform: 'instagram',
        label: 'My Instagram',
        encrypted_credentials: JSON.stringify({ iv: 'test', ciphertext: 'test', authTag: 'test' }),
        credential_type: 'api_key',
        is_default: false,
        is_valid: true,
        last_validated: new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        expires_at: null,
        metadata: {}
      };

      db.query.mockResolvedValueOnce({ rows: [mockCredential] });
      encryptionService.decrypt.mockResolvedValue(JSON.stringify({ accessToken: 'token123' }));
      credentialValidatorService.validate.mockResolvedValue({ valid: true });
      db.query.mockResolvedValueOnce({ rows: [] });
      encryptionService.secureWipe.mockResolvedValue(undefined);

      const response = await request(app)
        .post('/api/credentials/cred-1/test');

      expect(response.status).toBe(200);
      expect(db.query).toHaveBeenCalledWith(
        'UPDATE credentials SET last_validated = CURRENT_TIMESTAMP, is_valid = $1 WHERE id = $2',
        [true, 'cred-1']
      );
    });
  });
});
