/**
 * Function limits, one place for every language (JavaScript, TypeScript, Python).
 *  - default: 3 seconds and 128 MB
 *  - the most a function can be given: 30 seconds and 1 GB. Usage above the free allowance is billed per GB-second.
 * Worker projects (a wrangler config with bindings) use the same defaults and maximum.
 */
const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_MEMORY_MB = 128;
const MAX_TIMEOUT_S = 30;
const MAX_MEMORY_MB = 1024;

/** Seconds for a deploy, from the stored milliseconds (a missing value is the default). */
const timeoutSeconds = (ms) => Math.min(MAX_TIMEOUT_S, Math.max(1, Math.ceil((Number(ms) || DEFAULT_TIMEOUT_MS) / 1000)));
/** Megabytes for a deploy (Lambda's minimum is 128). */
const memoryMb = (mb) => Math.min(MAX_MEMORY_MB, Math.max(128, Number(mb) || DEFAULT_MEMORY_MB));

module.exports = { DEFAULT_TIMEOUT_MS, DEFAULT_MEMORY_MB, MAX_TIMEOUT_S, MAX_MEMORY_MB, timeoutSeconds, memoryMb };
