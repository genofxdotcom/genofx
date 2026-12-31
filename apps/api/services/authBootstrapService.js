const localAuthService = require('./localAuthService');

const MAX_ATTEMPTS = parseInt(process.env.AUTH_BOOTSTRAP_MAX_ATTEMPTS || '8', 10);
const BASE_DELAY_MS = parseInt(process.env.AUTH_BOOTSTRAP_BASE_DELAY_MS || '1000', 10);

let initPromise = null;
let ready = false;
let lastError = null;
let startedAt = null;
let completedAt = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientDbError(error) {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || '').toLowerCase();

  return (
    code === '53300' ||
    code === '57p03' ||
    code === '08006' ||
    code === '08001' ||
    code === 'econnrefused' ||
    code === 'etimedout' ||
    code === 'econnreset' ||
    message.includes('remaining connection slots are reserved') ||
    message.includes('connection terminated unexpectedly') ||
    message.includes('postgresql pool not configured') ||
    message.includes('timeout expired') ||
    message.includes('password authentication failed') ||
    message.includes('no pg_hba.conf entry')
  );
}

async function initializeAuthReadiness() {
  if (initPromise) return initPromise;

  startedAt = new Date().toISOString();
  initPromise = (async () => {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        await localAuthService.ensureSchema();
        ready = true;
        lastError = null;
        completedAt = new Date().toISOString();
        return;
      } catch (error) {
        lastError = error;
        if (!isTransientDbError(error) || attempt === MAX_ATTEMPTS) {
          throw error;
        }

        const delayMs = BASE_DELAY_MS * attempt;
        await sleep(delayMs);
      }
    }
  })().catch((error) => {
    ready = false;
    throw error;
  });

  return initPromise;
}

function isReady() {
  return ready;
}

function getStatus() {
  return {
    ready,
    startedAt,
    completedAt,
    error: lastError ? String(lastError.message || lastError) : null,
  };
}

module.exports = {
  initializeAuthReadiness,
  isReady,
  getStatus,
};
