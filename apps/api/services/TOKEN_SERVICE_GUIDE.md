# Unified Token Service Guide

## Overview

The `TokenService` provides a standardized token generation and parsing system for all authentication tokens in the GenOfx platform. All tokens now follow a unified format: `gfx_live_{type}_{random}`.

## Token Format

### Format Specification
```
gfx_live_{type}_{random}
```

- **Prefix**: `gfx_live` - Identifies GenOfx tokens
- **Type**: One of `key`, `cli`, or `app`
- **Random**: 64 hexadecimal characters (32 bytes)

### Examples
- API Key: `gfx_live_key_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6a7b8c9d0e1f2`
- CLI Token: `gfx_live_cli_f2e1d0c9b8a7z6y5x4w3v2u1t0s9r8q7p6o5n4m3l2k1j0i9h8g7f6e5d4c3b2a1`
- App Token: `gfx_live_app_1a2b3c4d5e6f7g8h9i0j1k2l3m4n5o6p7q8r9s0t1u2v3w4x5y6z7a8b9c0d1e2f`

## Token Types

| Type | Use Case | Service |
|------|----------|---------|
| `key` | API authentication | `apiKeyService.js` |
| `cli` | CLI authentication | `cliTokenService.js` |
| `app` | App runtime authentication | `appTokenService.js` |

## API Reference

### `generateToken(type)`
Generates a new token of the specified type.

**Parameters:**
- `type` (string): Token type - `'key'`, `'cli'`, or `'app'`

**Returns:**
- (string) Generated token in format `gfx_live_{type}_{random}`

**Throws:**
- Error if type is invalid

**Example:**
```javascript
const TokenService = require('./tokenService');

const apiKey = TokenService.generateToken('key');
// Returns: gfx_live_key_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6...

const cliToken = TokenService.generateToken('cli');
// Returns: gfx_live_cli_f2e1d0c9b8a7z6y5x4w3v2u1t0s9r8q7...

const appToken = TokenService.generateToken('app');
// Returns: gfx_live_app_1a2b3c4d5e6f7g8h9i0j1k2l3m4n5o6p...
```

### `parseToken(token)`
Parses a token to extract its components.

**Parameters:**
- `token` (string): Token to parse

**Returns:**
- (object) Object with properties:
  - `type` (string|null): Token type or null if invalid
  - `random` (string|null): Random component or null if invalid
  - `isValid` (boolean): Whether token format is valid

**Example:**
```javascript
const parsed = TokenService.parseToken('gfx_live_key_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6...');
// Returns: {
//   type: 'key',
//   random: 'a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6...',
//   isValid: true
// }

const invalid = TokenService.parseToken('invalid-token');
// Returns: {
//   type: null,
//   random: null,
//   isValid: false
// }
```

### `isValidFormat(token)`
Validates token format without parsing.

**Parameters:**
- `token` (string): Token to validate

**Returns:**
- (boolean) True if token has valid format

**Example:**
```javascript
TokenService.isValidFormat('gfx_live_key_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6...');
// Returns: true

TokenService.isValidFormat('invalid');
// Returns: false
```

### `hashToken(token)`
Hashes a token using bcrypt (async).

**Parameters:**
- `token` (string): Token to hash

**Returns:**
- (Promise<string>) Hashed token

**Example:**
```javascript
const token = TokenService.generateToken('key');
const hash = await TokenService.hashToken(token);
// hash is bcrypt hash of token
```

### `compareToken(plainToken, hashedToken)`
Compares a plain token with a hashed token (async).

**Parameters:**
- `plainToken` (string): Plain token
- `hashedToken` (string): Hashed token

**Returns:**
- (Promise<boolean>) True if tokens match

**Example:**
```javascript
const token = TokenService.generateToken('key');
const hash = await TokenService.hashToken(token);
const isMatch = await TokenService.compareToken(token, hash);
// Returns: true
```

### `generatePreview(token)`
Generates a preview of a token (first 8 + last 8 characters).

**Parameters:**
- `token` (string): Token to preview

**Returns:**
- (string) Token preview in format `{first8}...{last8}`

**Example:**
```javascript
const token = 'gfx_live_key_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0u1v2w3x4y5z6a7b8c9d0e1f2';
const preview = TokenService.generatePreview(token);
// Returns: 'gfx_live_..._d0e1f2'
```

### `getTokenType(token)`
Extracts token type from a token.

**Parameters:**
- `token` (string): Token to extract type from

**Returns:**
- (string|null) Token type or null if invalid

**Example:**
```javascript
const token = TokenService.generateToken('key');
const type = TokenService.getTokenType(token);
// Returns: 'key'
```

### `getTokenTypes()`
Returns all valid token types.

**Returns:**
- (object) Object with token types:
  - `KEY`: `'key'`
  - `CLI`: `'cli'`
  - `APP`: `'app'`

**Example:**
```javascript
const types = TokenService.getTokenTypes();
// Returns: { KEY: 'key', CLI: 'cli', APP: 'app' }
```

## Integration with Existing Services

### API Key Service
```javascript
// Old format: genofx-api-key-{32-chars}
// New format: gfx_live_key_{64-chars}

const apiKeyService = require('./apiKeyService');
const key = apiKeyService.generateKey();
// Returns: gfx_live_key_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6...
```

### CLI Token Service
```javascript
// Old format: genofx-cli-token-{32-chars}
// New format: gfx_live_cli_{64-chars}

const CLITokenService = require('./cliTokenService');
const token = CLITokenService.generateToken();
// Returns: gfx_live_cli_f2e1d0c9b8a7z6y5x4w3v2u1t0s9r8q7...
```

## Migration Guide

### Database Migration
Run the SQL migration to add token_type columns:
```bash
psql -U postgres -d genofx < genofxdotcom/backend/database/migrations/049_standardize_token_format.sql
```

### Token Format Migration
Run the migration script to convert existing tokens:
```bash
# Dry run (no changes)
node genofxdotcom/backend/migrations/migrate-token-format.js --dry-run

# Migrate all tables
node genofxdotcom/backend/migrations/migrate-token-format.js

# Migrate specific table
node genofxdotcom/backend/migrations/migrate-token-format.js --table=api_keys
node genofxdotcom/backend/migrations/migrate-token-format.js --table=cli_tokens
node genofxdotcom/backend/migrations/migrate-token-format.js --table=app_runtime_tokens
```

### Backward Compatibility
During migration, the system supports both old and new token formats:
- Old tokens continue to work until explicitly revoked
- New tokens are generated in unified format
- `token_format_version` column tracks format version (1 = old, 2 = new)

## Security Considerations

1. **Token Storage**: Always hash tokens before storing in database
2. **Token Transmission**: Always use HTTPS for token transmission
3. **Token Rotation**: Implement regular token rotation policies
4. **Token Revocation**: Revoke tokens immediately when compromised
5. **Rate Limiting**: Implement rate limiting on token validation endpoints

## Testing

Run the test suite:
```bash
npm test -- genofxdotcom/backend/services/__tests__/tokenService.test.js
```

## Troubleshooting

### Invalid Token Format Error
**Problem**: "Invalid token format" error when validating token

**Solution**: Ensure token follows format `gfx_live_{type}_{random}` where:
- Type is one of: `key`, `cli`, `app`
- Random is 64 hexadecimal characters

### Token Type Mismatch
**Problem**: Token type doesn't match expected type

**Solution**: Use `TokenService.getTokenType()` to verify token type before validation

### Migration Issues
**Problem**: Migration script fails or hangs

**Solution**:
1. Check database connectivity
2. Verify migration script has proper permissions
3. Run with `--dry-run` first to identify issues
4. Check migration logs in `token_format_migration_log` table

## Performance Notes

- Token generation: ~1ms per token
- Token parsing: <1ms per token
- Token hashing: ~100ms per token (bcrypt)
- Token comparison: ~100ms per token (bcrypt)

## Future Enhancements

1. Token expiration policies
2. Token scoping (limited permissions)
3. Token refresh mechanisms
4. Token audit logging
5. Token analytics and usage tracking
