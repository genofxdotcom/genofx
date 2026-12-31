/**
 * Job Executor — Runs multi-step durable jobs with function bindings
 *
 * Step types:
 *   - "function": invoke a GenofX Function by slug (internal binding, no HTTP hop)
 *   - "http": make an HTTP request to an external URL
 *   - "code": execute inline JavaScript (via CF Workers Run)
 *   - "wait": sleep for N seconds/minutes
 *   - "condition": evaluate a JS expression against current state, skip or branch
 *
 * Function binding: a Job step can invoke any of the user's deployed Functions
 * directly — the output becomes the next step's input via `state`.
 *
 * Execution is async (non-blocking): runs in background after API returns.
 * State is checkpointed after each step for resumability.
 */

const db = require('../config/db');
const meter = require('./meterService');
const cfWorkers = require('./cfWorkersService');
const { log } = require('../utils/logger');

/**
 * Execute a job's steps sequentially.
 * Runs in background — called with .catch() from the route handler.
 *
 * @param {string} runId — job_runs.id
 * @param {string} jobId — user_jobs.id
 * @param {string} userId
 * @param {Array} steps — [{type, config}]
 * @param {object} initialState — persisted state from previous runs
 */
async function executeJob(runId, jobId, userId, steps, initialState = {}) {
  let state = { ...initialState };
  let stepsExecuted = 0;
  let error = null;

  try {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const stepType = step.type || 'code';

      try {
        let result;

        switch (stepType) {
          case 'function':
            result = await executeFunction(userId, step.config, state);
            break;
          case 'http':
            result = await executeHttp(step.config, state);
            break;
          case 'code':
            result = await executeCode(userId, step.config, state);
            break;
          case 'wait':
            await executeWait(step.config);
            result = { waited: true };
            break;
          case 'condition':
            const shouldContinue = evaluateCondition(step.config, state);
            if (!shouldContinue) {
              log.info('[JobExecutor] Condition false, skipping remaining steps', { runId, step: i });
              break;
            }
            result = { conditionMet: true };
            break;
          default:
            result = { error: `Unknown step type: ${stepType}` };
        }

        // Merge result into state
        if (result && typeof result === 'object') {
          state = { ...state, [`step_${i}`]: result, lastResult: result };
        }

        stepsExecuted++;

        // Track compute meter per step
        await meter.record(userId, 'jobs', 'compute', 1);

        // Checkpoint state
        await db.query(
          `UPDATE user_jobs SET current_step=$2, state=$3, total_steps_executed=total_steps_executed+1, updated_at=NOW()
           WHERE id=$1`,
          [jobId, i + 1, JSON.stringify(state)]
        );

      } catch (stepErr) {
        error = `Step ${i} (${stepType}) failed: ${stepErr.message}`;
        log.warn('[JobExecutor] Step failed', { runId, step: i, type: stepType, error: stepErr.message });

        // Check retry policy
        const job = await db.query(`SELECT retries, max_retries FROM user_jobs WHERE id=$1`, [jobId]);
        const retries = job.rows[0]?.retries || 0;
        const maxRetries = job.rows[0]?.max_retries || 3;

        if (retries < maxRetries) {
          await db.query(`UPDATE user_jobs SET retries=retries+1, status='idle', updated_at=NOW() WHERE id=$1`, [jobId]);
          // Re-schedule for retry (1 min delay)
          setTimeout(() => executeJob(runId, jobId, userId, steps.slice(i), state).catch(() => {}), 60000);
          return;
        }
        break;
      }
    }
  } catch (e) {
    error = e.message;
  }

  // Mark run complete
  const finalStatus = error ? 'failed' : 'completed';
  await db.query(
    `UPDATE job_runs SET status=$2, steps_executed=$3, state_snapshot=$4, error=$5, completed_at=NOW()
     WHERE id=$1`,
    [runId, finalStatus, stepsExecuted, JSON.stringify(state), error]
  );
  await db.query(
    `UPDATE user_jobs SET status=$2, error=$3, updated_at=NOW() WHERE id=$1`,
    [jobId, error ? 'failed' : 'idle', error]
  );

  // Send failure notification email
  if (error) {
    try {
      const emailNotif = require('./emailNotificationService');
      const job = await db.query(`SELECT name FROM user_jobs WHERE id=$1`, [jobId]);
      await emailNotif.notifyJobFailure(userId, job.rows[0]?.name || 'Unknown', error);
    } catch {}
  }

  log.info('[JobExecutor] Job completed', { runId, jobId, status: finalStatus, stepsExecuted });
}

/**
 * Execute a "function" step — invoke a user's deployed GenofX Function
 * This is the internal binding: no HTTP roundtrip through the public URL.
 */
async function executeFunction(userId, config, state) {
  const { slug, payload } = config || {};
  if (!slug) throw new Error('function step requires config.slug');

  // Look up the function's worker_id
  const fn = await db.query(
    `SELECT worker_id, status FROM user_functions WHERE user_id=$1 AND slug=$2`,
    [userId, slug]
  );
  if (!fn.rows[0]) throw new Error(`Function "${slug}" not found`);
  if (fn.rows[0].status !== 'active') throw new Error(`Function "${slug}" is not active (status: ${fn.rows[0].status})`);
  if (!fn.rows[0].worker_id) throw new Error(`Function "${slug}" not deployed`);

  // Invoke with merged payload (config payload + state)
  const invokePayload = { ...state, ...(payload || {}) };
  const result = await cfWorkers.invokeFunction(fn.rows[0].worker_id, invokePayload);

  // Track invocation on the function too
  await db.query(`UPDATE user_functions SET invocations=invocations+1, last_invoked_at=NOW() WHERE user_id=$1 AND slug=$2`, [userId, slug]);

  if (result.status >= 400) {
    throw new Error(`Function "${slug}" returned ${result.status}: ${JSON.stringify(result.body)}`);
  }
  return result.body;
}

/**
 * Execute an "http" step — make an external HTTP request
 */
async function executeHttp(config, state) {
  const { url, method, headers, body } = config || {};
  if (!url) throw new Error('http step requires config.url');

  // Interpolate state values into URL and body (simple {{key}} replacement)
  const resolvedUrl = interpolate(url, state);
  const resolvedBody = body ? interpolate(JSON.stringify(body), state) : undefined;

  const res = await fetch(resolvedUrl, {
    method: method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: resolvedBody,
  });

  let responseBody;
  try { responseBody = await res.json(); } catch { responseBody = await res.text(); }
  return { status: res.status, body: responseBody };
}

/**
 * Execute a "code" step — run inline JS via CF Workers
 */
async function executeCode(userId, config, state) {
  const { code } = config || {};
  if (!code) throw new Error('code step requires config.code');

  // Inject state as variables
  const wrappedCode = `const state = ${JSON.stringify(state)};\n${code}`;
  const result = await cfWorkers.executeOnce(userId, wrappedCode, 'javascript', '');
  return { output: result.output, exit_code: result.exit_code };
}

/**
 * Execute a "wait" step — pause for a duration
 */
async function executeWait(config) {
  const seconds = config?.seconds || config?.duration || 5;
  const maxWait = 300; // 5 min max per wait step
  const waitTime = Math.min(seconds, maxWait);
  await new Promise(resolve => setTimeout(resolve, waitTime * 1000));
}

/**
 * Evaluate a "condition" step — JS expression that returns truthy/falsy
 */
function evaluateCondition(config, state) {
  const { expression } = config || {};
  if (!expression) return true;
  try {
    const fn = new Function('state', `return !!(${expression})`);
    return fn(state);
  } catch {
    return false;
  }
}

/**
 * Simple template interpolation: {{key}} → state[key]
 */
function interpolate(template, state) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = state[key];
    return val !== undefined ? String(val) : '';
  });
}

module.exports = { executeJob };
