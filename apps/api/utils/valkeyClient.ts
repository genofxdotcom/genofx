/**
 * Valkey Client Wrapper — DISABLED
 * 
 * Redis has been removed. This stub returns safe defaults.
 * Will be implemented with Valkey in a future sprint.
 */

// import RedisService from '../services/RedisService.js'; // DISABLED

export function getValkeyClient() {
  return null;
}

export async function checkValkeyHealth(): Promise<{
  connected: boolean;
  latency?: number;
  error?: string;
}> {
  return {
    connected: false,
    error: 'Valkey not configured yet — planned for future sprint',
  };
}

export default {
  getValkeyClient,
  checkValkeyHealth,
};
