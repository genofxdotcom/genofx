# App Integration URLs Guide

## Overview

The App Integration URL Manager service provides comprehensive URL management for GenOfX applications, including app hosting URLs and OAuth redirect URLs for all supported platforms.

## Features

- **App Hosting URL Generation**: Automatically generates hosting URLs in the format `https://api.genofx.com/apps/{app-id}`
- **OAuth Redirect URL Generation**: Generates platform-specific OAuth callback URLs
- **URL Validation**: Validates URLs against platform requirements
- **Multi-Environment Support**: Supports development and production environments
- **Database Persistence**: Stores URLs in PostgreSQL for retrieval
- **HTTPS Enforcement**: All URLs must use HTTPS protocol

## Supported Platforms

The following OAuth platforms are supported:

1. **GitHub** - `github`
2. **GitLab** - `gitlab`
3. **Instagram** - `instagram`
4. **Facebook** - `facebook`
5. **LinkedIn** - `linkedin`
6. **TikTok** - `tiktok`
7. **Pinterest** - `pinterest`
8. **Threads** - `threads`

## URL Formats

### App Hosting URL

```
https://api.genofx.com/apps/{app-id}
```

**Example:**
```
https://api.genofx.com/apps/my-app-123
```

### OAuth Redirect URL

```
https://api.genofx.com/apps/{app-id}/oauth/callback/{platform}
```

**Examples:**
```
https://api.genofx.com/apps/my-app-123/oauth/callback/github
https://api.genofx.com/apps/my-app-123/oauth/callback/instagram
https://api.genofx.com/apps/my-app-123/oauth/callback/facebook
```

### Webhook URL

```
https://webhooks.genofx.com/apps/{app-id}/webhooks
```

## API Endpoints

### Get App Hosting URL

**Endpoint:** `GET /api/apps/{appId}/hosting-url`

**Query Parameters:**
- `environment` (optional): `development` or `production` (default: `development`)

**Response:**
```json
{
  "appId": "my-app-123",
  "hostingUrl": "https://api.genofx.com/apps/my-app-123",
  "environment": "development",
  "createdAt": "2024-01-15T10:00:00Z",
  "updatedAt": "2024-01-15T10:00:00Z"
}
```

### Get All Integration URLs

**Endpoint:** `GET /api/apps/{appId}/integration-urls`

**Query Parameters:**
- `environment` (optional): `development` or `production` (default: `development`)

**Response:**
```json
{
  "appId": "my-app-123",
  "appHostingUrl": "https://api.genofx.com/apps/my-app-123",
  "oauthRedirectUrls": {
    "github": "https://api.genofx.com/apps/my-app-123/oauth/callback/github",
    "gitlab": "https://api.genofx.com/apps/my-app-123/oauth/callback/gitlab",
    "instagram": "https://api.genofx.com/apps/my-app-123/oauth/callback/instagram",
    "facebook": "https://api.genofx.com/apps/my-app-123/oauth/callback/facebook",
    "linkedin": "https://api.genofx.com/apps/my-app-123/oauth/callback/linkedin",
    "tiktok": "https://api.genofx.com/apps/my-app-123/oauth/callback/tiktok",
    "pinterest": "https://api.genofx.com/apps/my-app-123/oauth/callback/pinterest",
    "threads": "https://api.genofx.com/apps/my-app-123/oauth/callback/threads"
  },
  "webhookUrl": "https://webhooks.genofx.com/apps/my-app-123/webhooks",
  "apiBaseUrl": "https://api.genofx.com",
  "environment": "development",
  "createdAt": "2024-01-15T10:00:00Z",
  "updatedAt": "2024-01-15T10:00:00Z"
}
```

### Get OAuth Redirect URL for Specific Platform

**Endpoint:** `GET /api/apps/{appId}/oauth-redirect/{platform}`

**Path Parameters:**
- `appId`: Application ID
- `platform`: OAuth platform (github, gitlab, instagram, facebook, linkedin, tiktok, pinterest, threads)

**Response:**
```json
{
  "appId": "my-app-123",
  "platform": "github",
  "redirectUrl": "https://api.genofx.com/apps/my-app-123/oauth/callback/github",
  "format": "https://api.genofx.com/apps/{app-id}/oauth/callback/{platform}"
}
```

### Generate and Store Integration URLs

**Endpoint:** `POST /api/apps/{appId}/integration-urls/generate`

**Request Body:**
```json
{
  "environment": "development"
}
```

**Response:**
```json
{
  "appId": "my-app-123",
  "environment": "development",
  "appHostingUrl": "https://api.genofx.com/apps/my-app-123",
  "oauthRedirectUrls": { ... },
  "webhookUrl": "https://webhooks.genofx.com/apps/my-app-123/webhooks",
  "createdAt": "2024-01-15T10:00:00Z",
  "updatedAt": "2024-01-15T10:00:00Z"
}
```

### Validate All URLs

**Endpoint:** `POST /api/apps/{appId}/integration-urls/validate`

**Response:**
```json
{
  "appId": "my-app-123",
  "validation": {
    "appHostingUrl": true,
    "webhookUrl": true,
    "oauthRedirectUrls": {
      "github": true,
      "gitlab": true,
      "instagram": true,
      "facebook": true,
      "linkedin": true,
      "tiktok": true,
      "pinterest": true,
      "threads": true
    }
  },
  "allValid": true
}
```

### Get All Integration URLs for All Environments

**Endpoint:** `GET /api/apps/{appId}/integration-urls/all`

**Response:**
```json
{
  "appId": "my-app-123",
  "environments": [
    {
      "environment": "development",
      "appHostingUrl": "https://api.genofx.com/apps/my-app-123",
      "oauthRedirectUrls": { ... },
      "webhookUrl": "https://webhooks.genofx.com/apps/my-app-123/webhooks",
      "createdAt": "2024-01-15T10:00:00Z",
      "updatedAt": "2024-01-15T10:00:00Z"
    },
    {
      "environment": "production",
      "appHostingUrl": "https://api.genofx.com/apps/my-app-123",
      "oauthRedirectUrls": { ... },
      "webhookUrl": "https://webhooks.genofx.com/apps/my-app-123/webhooks",
      "createdAt": "2024-01-15T10:00:00Z",
      "updatedAt": "2024-01-15T10:00:00Z"
    }
  ]
}
```

### Get Supported Platforms

**Endpoint:** `GET /api/apps/{appId}/supported-platforms`

**Response:**
```json
{
  "platforms": [
    "github",
    "gitlab",
    "instagram",
    "facebook",
    "linkedin",
    "tiktok",
    "pinterest",
    "threads"
  ],
  "count": 8
}
```

## Service Methods

### URL Generation Methods

#### `generateAppHostingURL(appId)`

Generates an app hosting URL.

```javascript
const url = AppIntegrationURLManager.generateAppHostingURL('my-app-123');
// Returns: https://api.genofx.com/apps/my-app-123
```

#### `generateOAuthRedirectURL(appId, platform)`

Generates an OAuth redirect URL for a specific platform.

```javascript
const url = AppIntegrationURLManager.generateOAuthRedirectURL('my-app-123', 'github');
// Returns: https://api.genofx.com/apps/my-app-123/oauth/callback/github
```

#### `generateAllOAuthRedirectURLs(appId)`

Generates OAuth redirect URLs for all supported platforms.

```javascript
const urls = AppIntegrationURLManager.generateAllOAuthRedirectURLs('my-app-123');
// Returns: {
//   github: 'https://api.genofx.com/apps/my-app-123/oauth/callback/github',
//   gitlab: 'https://api.genofx.com/apps/my-app-123/oauth/callback/gitlab',
//   ...
// }
```

#### `generateWebhookURL(appId)`

Generates a webhook URL for an app.

```javascript
const url = AppIntegrationURLManager.generateWebhookURL('my-app-123');
// Returns: https://webhooks.genofx.com/apps/my-app-123/webhooks
```

#### `getIntegrationURLs(appId)`

Gets all integration URLs for an app.

```javascript
const urls = AppIntegrationURLManager.getIntegrationURLs('my-app-123');
// Returns: {
//   appId: 'my-app-123',
//   appHostingUrl: '...',
//   oauthRedirectUrls: { ... },
//   webhookUrl: '...',
//   apiBaseUrl: '...'
// }
```

### URL Validation Methods

#### `validateURLFormat(url)`

Validates that a URL is a valid HTTPS URL.

```javascript
AppIntegrationURLManager.validateURLFormat('https://api.genofx.com/apps/test');
// Returns: true

AppIntegrationURLManager.validateURLFormat('http://api.genofx.com/apps/test');
// Returns: false
```

#### `validateAppHostingURL(url)`

Validates that a URL matches the app hosting URL format.

```javascript
const url = 'https://api.genofx.com/apps/my-app-123';
AppIntegrationURLManager.validateAppHostingURL(url);
// Returns: true
```

#### `validateOAuthRedirectURL(url, platform)`

Validates that a URL matches the OAuth redirect URL format for a specific platform.

```javascript
const url = 'https://api.genofx.com/apps/my-app-123/oauth/callback/github';
AppIntegrationURLManager.validateOAuthRedirectURL(url, 'github');
// Returns: true
```

#### `validateAllURLs(appId)`

Validates all URLs for an app.

```javascript
const validation = AppIntegrationURLManager.validateAllURLs('my-app-123');
// Returns: {
//   appHostingUrl: true,
//   webhookUrl: true,
//   oauthRedirectUrls: { ... }
// }
```

### Database Methods

#### `storeAppHostingURLs(appId, environment)`

Stores app hosting URLs in the database.

```javascript
const urls = await AppIntegrationURLManager.storeAppHostingURLs('my-app-123', 'development');
```

#### `getAppHostingURLs(appId, environment)`

Retrieves app hosting URLs from the database.

```javascript
const urls = await AppIntegrationURLManager.getAppHostingURLs('my-app-123', 'development');
```

#### `getAllAppHostingURLs(appId)`

Retrieves all app hosting URLs for all environments.

```javascript
const allUrls = await AppIntegrationURLManager.getAllAppHostingURLs('my-app-123');
```

#### `deleteAppHostingURLs(appId, environment)`

Deletes app hosting URLs from the database.

```javascript
await AppIntegrationURLManager.deleteAppHostingURLs('my-app-123', 'development');
```

## Common Errors and Solutions

### Error: "Invalid app ID"

**Cause:** App ID is null, empty, or not a string.

**Solution:** Ensure you're passing a valid string as the app ID.

```javascript
// ❌ Wrong
AppIntegrationURLManager.generateAppHostingURL(null);
AppIntegrationURLManager.generateAppHostingURL('');

// ✅ Correct
AppIntegrationURLManager.generateAppHostingURL('my-app-123');
```

### Error: "Unsupported platform"

**Cause:** Platform is not in the list of supported platforms.

**Solution:** Use one of the supported platforms: github, gitlab, instagram, facebook, linkedin, tiktok, pinterest, threads.

```javascript
// ❌ Wrong
AppIntegrationURLManager.generateOAuthRedirectURL('my-app-123', 'twitter');

// ✅ Correct
AppIntegrationURLManager.generateOAuthRedirectURL('my-app-123', 'github');
```

### Error: "Invalid environment"

**Cause:** Environment is not 'development' or 'production'.

**Solution:** Use either 'development' or 'production'.

```javascript
// ❌ Wrong
await AppIntegrationURLManager.storeAppHostingURLs('my-app-123', 'staging');

// ✅ Correct
await AppIntegrationURLManager.storeAppHostingURLs('my-app-123', 'development');
```

### Error: "URL validation failed"

**Cause:** URL doesn't match the expected format or uses HTTP instead of HTTPS.

**Solution:** Ensure URLs use HTTPS and match the expected format.

```javascript
// ❌ Wrong
AppIntegrationURLManager.validateAppHostingURL('http://api.genofx.com/apps/test');
AppIntegrationURLManager.validateAppHostingURL('https://example.com/apps/test');

// ✅ Correct
AppIntegrationURLManager.validateAppHostingURL('https://api.genofx.com/apps/test');
```

## Usage Examples

### Example 1: Get All Integration URLs for an App

```javascript
const AppIntegrationURLManager = require('./services/appIntegrationURLManager');

// Get all integration URLs
const urls = AppIntegrationURLManager.getIntegrationURLs('my-app-123');

console.log('App Hosting URL:', urls.appHostingUrl);
console.log('GitHub OAuth URL:', urls.oauthRedirectUrls.github);
console.log('Webhook URL:', urls.webhookUrl);
```

### Example 2: Validate URLs Before Configuration

```javascript
const validation = AppIntegrationURLManager.validateAllURLs('my-app-123');

if (validation.allValid) {
  console.log('All URLs are valid!');
} else {
  console.log('Invalid URLs:', validation);
}
```

### Example 3: Store URLs in Database

```javascript
// Store development URLs
await AppIntegrationURLManager.storeAppHostingURLs('my-app-123', 'development');

// Store production URLs
await AppIntegrationURLManager.storeAppHostingURLs('my-app-123', 'production');

// Retrieve all URLs
const allUrls = await AppIntegrationURLManager.getAllAppHostingURLs('my-app-123');
```

### Example 4: Get Platform-Specific OAuth URL

```javascript
const githubUrl = await AppIntegrationURLManager.getOAuthRedirectURL('my-app-123', 'github');
console.log('GitHub OAuth Redirect URL:', githubUrl);
```

## Performance Considerations

- URL generation is synchronous and very fast (< 1ms)
- URL validation is synchronous and fast (< 5ms)
- Database operations are asynchronous and cached where possible
- All URLs are validated before storage

## Security Considerations

- All URLs must use HTTPS protocol
- URLs are validated against expected formats
- App IDs are validated to prevent injection attacks
- Platform names are validated against a whitelist
- Environment names are validated against a whitelist

## Testing

The service includes comprehensive unit tests covering:

- URL generation for all platforms
- URL validation for all formats
- Database operations (store, retrieve, delete)
- Error handling for invalid inputs
- Edge cases and boundary conditions

Run tests with:
```bash
npm test -- services/__tests__/appIntegrationURLManager.test.js
npm test -- routes/__tests__/appIntegrationURLRoutes.test.js
```

## Database Schema

The `app_hosting_urls` table stores:

- `id`: Unique identifier (UUID)
- `app_id`: Application ID
- `environment`: 'development' or 'production'
- `hosting_url`: App hosting URL
- `oauth_callback_urls`: JSON object with OAuth URLs for all platforms
- `created_at`: Creation timestamp
- `updated_at`: Last update timestamp

Indexes are created on:
- `app_id`
- `environment`
- `app_id, environment` (composite)
- `created_at`

## Integration with Other Services

The App Integration URL Manager integrates with:

- **Credentials Service**: Uses app hosting URLs for OAuth callbacks
- **OAuth Service**: Provides redirect URLs for OAuth flows
- **App Registry Service**: Stores URLs for app configuration
- **Webhook Service**: Provides webhook URLs for event delivery

