# Credential Validator Service Guide

## Overview

The Credential Validator Service provides platform-specific validation for API credentials across all supported social platforms and OAuth providers. It validates credentials by making test API calls to verify they are valid and functional.

## Features

- **8 Platform Validators**: Instagram, Facebook, LinkedIn, TikTok, Pinterest, Threads, GitHub, GitLab
- **Retry Logic**: Exponential backoff with max 3 retries for transient failures
- **Timeout Protection**: 10-second timeout per validation request
- **Redis Caching**: 5-minute TTL for validation results to reduce API calls
- **Comprehensive Error Handling**: Specific error messages for each failure type
- **Rate Limit Detection**: Identifies and reports rate limiting errors

## Installation

The service is already integrated into the backend. No additional installation required.

## Usage

### Basic Usage

```javascript
const validator = require('./services/credentialValidatorService');

// Validate Instagram credentials
const result = await validator.validate('instagram', {
  accessToken: 'your_access_token'
});

if (result.valid) {
  console.log('Credentials are valid!');
  console.log('Account ID:', result.accountId);
  console.log('Account Name:', result.accountName);
} else {
  console.error('Validation failed:', result.message);
}
```

### Platform-Specific Validators

```javascript
// Instagram
const instagramResult = await validator.validateInstagramCredentials({
  accessToken: 'token'
});

// Facebook
const facebookResult = await validator.validateFacebookCredentials({
  accessToken: 'token'
});

// LinkedIn
const linkedinResult = await validator.validateLinkedInCredentials({
  accessToken: 'token'
});

// TikTok
const tiktokResult = await validator.validateTikTokCredentials({
  accessToken: 'token'
});

// Pinterest
const pinterestResult = await validator.validatePinterestCredentials({
  accessToken: 'token'
});

// Threads
const threadsResult = await validator.validateThreadsCredentials({
  accessToken: 'token'
});

// GitHub
const githubResult = await validator.validateGitHubToken('token');

// GitLab
const gitlabResult = await validator.validateGitLabToken('token');
```

## Response Structure

All validators return a consistent response structure:

```javascript
{
  valid: boolean,           // Whether credentials are valid
  error: string,            // Error code (if invalid)
  message: string,          // Human-readable message
  accountId?: string,       // Account ID (if valid)
  accountName?: string      // Account name/username (if valid)
}
```

## Error Codes

### Common Error Codes

- `MISSING_ACCESS_TOKEN` - Required access token is missing
- `MISSING_TOKEN` - Required token is missing
- `INVALID_TOKEN` - Token is invalid or expired
- `RATE_LIMITED` - API rate limit exceeded during validation
- `TIMEOUT` - Validation request timed out after 10 seconds
- `NETWORK_ERROR` - Network error during validation
- `VALIDATION_FAILED` - Validation failed for unknown reason
- `UNSUPPORTED_PLATFORM` - Platform is not supported
- `INSUFFICIENT_PERMISSIONS` - Token lacks required permissions (GitHub/GitLab)

## Caching

Validation results are cached in Redis for 5 minutes to reduce API calls:

```javascript
// Cache key format: validation:{platform}:{credentialHash}
// Example: validation:instagram:fcc2e81ddff2cca25841fc8bcbe4ed5ff...
```

Cache is automatically managed by the service. To bypass cache, use a different credential hash.

## Retry Logic

The service implements exponential backoff retry logic:

- **Max Retries**: 3
- **Initial Delay**: 1000ms
- **Backoff Formula**: delay * 2^attempt

Example delays:
- Attempt 1: 1000ms
- Attempt 2: 2000ms
- Attempt 3: 4000ms

## Timeout

All validation requests have a 10-second timeout. If a request exceeds this timeout, it returns:

```javascript
{
  valid: false,
  error: 'TIMEOUT',
  message: 'Platform validation timed out after 10 seconds'
}
```

## API Endpoints Used

### Instagram
- **Endpoint**: `GET https://graph.instagram.com/me`
- **Fields**: `id, username`
- **Auth**: Query parameter `access_token`

### Facebook
- **Endpoint**: `GET https://graph.facebook.com/me`
- **Fields**: `id, name`
- **Auth**: Query parameter `access_token`

### LinkedIn
- **Endpoint**: `GET https://api.linkedin.com/v2/me`
- **Auth**: Bearer token in Authorization header

### TikTok
- **Endpoint**: `GET https://open.tiktokapis.com/v1/user/info/`
- **Fields**: `open_id, union_id, display_name`
- **Auth**: Bearer token in Authorization header

### Pinterest
- **Endpoint**: `GET https://api.pinterest.com/v1/me`
- **Fields**: `id, username`
- **Auth**: Query parameter `access_token`

### Threads
- **Endpoint**: `GET https://graph.threads.net/me`
- **Fields**: `id, username`
- **Auth**: Query parameter `access_token`

### GitHub
- **Endpoint**: `GET https://api.github.com/user`
- **Auth**: Token in Authorization header

### GitLab
- **Endpoint**: `GET https://gitlab.com/api/v4/user`
- **Auth**: PRIVATE-TOKEN header

## Integration with Credentials API

The validator is used in the credentials management flow:

```
1. User submits credentials
2. Validator tests credentials with platform API
3. If valid, credentials are encrypted and stored
4. If invalid, error message is returned to user
```

## Testing

### Unit Tests

Run unit tests:

```bash
npm test -- services/__tests__/credentialValidatorService.test.js
```

### Integration Tests

Run integration tests:

```bash
npm test -- services/__tests__/credentialValidatorService.integration.test.js
```

### Test Coverage

- 50+ test cases covering all validators
- Error handling tests (network failures, rate limits, invalid credentials)
- Caching tests
- Retry logic tests
- Performance tests (validation time < 5 seconds)
- Edge case tests

## Performance

- **Validation Time**: < 5 seconds (typical)
- **Timeout**: 10 seconds
- **Cache Hit**: < 50ms
- **Concurrent Validations**: Supports multiple concurrent validations

## Security Considerations

1. **No Credential Logging**: Credentials are never logged
2. **HTTPS Only**: All API calls use HTTPS
3. **Timeout Protection**: Prevents hanging requests
4. **Error Messages**: Sanitized to not expose sensitive information
5. **Memory Cleanup**: Credentials are not stored in memory after validation

## Environment Variables

Optional Redis configuration:

```
REDIS_HOST=localhost (default)
REDIS_PORT=6379 (default)
REDIS_PASSWORD=optional
```

If Redis is not available, the service will work without caching.

## Troubleshooting

### Validation Always Fails

1. Check if credentials are correct
2. Verify platform API is accessible
3. Check for rate limiting (429 errors)
4. Verify network connectivity

### Timeout Errors

1. Check network connectivity
2. Verify platform API is responding
3. Try again after a few seconds

### Rate Limit Errors

1. Wait for rate limit to reset
2. Use different credentials if available
3. Implement rate limit handling in your application

## Future Enhancements

- [ ] Support for additional platforms
- [ ] Credential refresh token validation
- [ ] Scope validation for OAuth tokens
- [ ] Credential expiration detection
- [ ] Batch validation for multiple credentials
- [ ] Webhook notifications for credential expiration

## Related Services

- `encryptionService.js` - Encrypts credentials before storage
- `credentialManager.js` - Manages credential CRUD operations
- `oauthService.js` - Handles OAuth flows

## Support

For issues or questions, contact the development team or check the main documentation.
