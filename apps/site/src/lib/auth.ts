import { recordEvent } from './analytics';
import { getConfig } from './configLoader';

// Lumina is a public marketing site - minimal auth needed
// Initialize with config from backend (no external auth library)
export function initializeAmplify() {
    console.log('[Auth] Lumina initialized with config from genofx-service backend');
    console.log('[Auth] Region:', getConfig('region'));
}

// Marketing site doesn't require authentication
const getCurrentUser = async () => {
    return null;
};

/**
 * Sign out (stub for marketing site)
 */
const signOutUser = async () => {
    try {
        const { clearSecretsCache } = await import('./awsSecrets');
        clearSecretsCache();
        
        await recordEvent('userSignedOut', {
            timestamp: new Date().toISOString(),
        });
    } catch (err) {
        console.error('Error clearing cache:', err);
    }
};
