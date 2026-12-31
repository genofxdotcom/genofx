/**
 * workerCrons — execute wrangler `triggers.crons` for deployed workers.
 *
 * Each cron expression becomes an Amazon EventBridge rule targeting the worker's
 * Lambda with input { cron: true }. Rules are named `genofx-cron-{workerId}-{i}`
 * and tracked in user_workers.cron_rules so redeploys delete stale rules first.
 *
 * Standard 5-field cron (min hour dom month dow) → EventBridge 6-field
 * (min hour dom month dow year) with the `?` rule: dom/dow can't both be `*`.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

let eb;
function client() {
  if (!eb) {
    const { EventBridgeClient } = require('@aws-sdk/client-eventbridge');
    const region = process.env.AWS_REGION || process.env.FUNCTION_REGION || 'us-east-1';
    eb = new EventBridgeClient({ region });
  }
  return eb;
}
let lambda;
function lambdaClient() {
  if (!lambda) {
    const { LambdaClient } = require('@aws-sdk/client-lambda');
    lambda = new LambdaClient({ region: process.env.AWS_REGION || process.env.FUNCTION_REGION || 'us-east-1' });
  }
  return lambda;
}

/** 5-field cron → EventBridge `cron(...)` expression. */
function toAwsCron(expr) {
  const f = String(expr).trim().split(/\s+/);
  if (f.length !== 5) throw new Error(`Invalid cron expression "${expr}" — use the standard 5-field format: * * * * * (minute hour day-of-month month day-of-week).`);
  let [min, hour, dom, mon, dow] = f;
  // EventBridge: day-of-month and day-of-week cannot both be *
  if (dom === '*' && dow === '*') dom = '?';
  else if (dom !== '*' && dow === '*') dow = '?';
  else if (dom === '*' && dow !== '*') dom = '?';
  return `cron(${min} ${hour} ${dom} ${mon} ${dow} *)`;
}

const ruleName = (workerId, i) => `genofx-cron-${workerId}-${i}`;

/**
 * Reconcile a worker's cron rules with its config. Call after a successful deploy
 * (config may have changed) and on delete (crons = []).
 * @returns {Promise<{created: number, removed: number, crons: string[]}>}
 */
async function syncCrons(userId, worker, crons, lambdaArn, opts = {}) {
  // table: where the rule names are recorded (user_workers for workers, user_functions for functions)
  const table = opts.table === 'user_functions' ? 'user_functions' : 'user_workers';
  const { PutRuleCommand, PutTargetsCommand, RemoveTargetsCommand, DeleteRuleCommand } = require('@aws-sdk/client-eventbridge');
  const { AddPermissionCommand, RemovePermissionCommand } = require('@aws-sdk/client-lambda');
  crons = (Array.isArray(crons) ? crons : []).filter(Boolean).slice(0, 5); // ponytail: 5 crons per worker ceiling
  const old = (typeof worker.cron_rules === 'string' ? JSON.parse(worker.cron_rules || '[]') : worker.cron_rules || []);
  let created = 0, removed = 0;

  // remove rules that no longer apply
  for (let i = 0; i < old.length; i++) {
    if (crons[i] === old[i]) continue; // unchanged rule, keep
    const name = ruleName(worker.id, i);
    try {
      await client().send(new RemoveTargetsCommand({ Rule: name, Ids: ['1'] })).catch(() => {});
      await client().send(new DeleteRuleCommand({ Name: name }));
      await lambdaClient().send(new RemovePermissionCommand({ FunctionName: lambdaArn, StatementId: name })).catch(() => {});
      removed++;
    } catch (e) { log.warn('[workerCrons] remove rule failed', { rule: name, error: e.message }); }
  }

  const names = [];
  for (let i = 0; i < crons.length; i++) {
    const name = ruleName(worker.id, i);
    const expression = toAwsCron(crons[i]);
    try {
      const rule = await client().send(new PutRuleCommand({ Name: name, ScheduleExpression: expression, State: 'ENABLED' }));
      await client().send(new PutTargetsCommand({
        Rule: name, Targets: [{ Id: '1', Arn: lambdaArn, Input: JSON.stringify({ cron: true }) }],
      }));
      await lambdaClient().send(new AddPermissionCommand({
        FunctionName: lambdaArn, StatementId: name, Action: 'lambda:InvokeFunction',
        Principal: 'events.amazonaws.com', SourceArn: rule.RuleArn,
      })).catch((e) => { if (e.name !== 'ResourceConflictException') throw e; }); // idempotent
      names.push(name);
      created++;
    } catch (e) {
      throw Object.assign(new Error(`Cron trigger "${crons[i]}" could not be created: ${e.message}`), { status: 422 });
    }
  }

  // plain rules for unchanged ones kept their permission; re-record all names
  for (let i = 0; i < crons.length; i++) if (!names.includes(ruleName(worker.id, i))) names.push(ruleName(worker.id, i));
  await db.query(`UPDATE ${table} SET cron_rules=$2, crons=$3, updated_at=NOW() WHERE id=$1`,
    [worker.id, JSON.stringify(names), JSON.stringify(crons)]).catch(async (e) => {
      if (e.code === '42703') {
        await db.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS cron_rules JSONB, ADD COLUMN IF NOT EXISTS crons JSONB`);
        await db.query(`UPDATE ${table} SET cron_rules=$2, crons=$3, updated_at=NOW() WHERE id=$1`, [worker.id, JSON.stringify(names), JSON.stringify(crons)]);
      }
    });
  if (created || removed) log.info('[workerCrons] synced', { worker: worker.id, created, removed, crons: crons.length });
  return { created, removed, crons };
}

/** Remove ALL cron rules for a worker (on delete). */
async function removeAll(worker) {
  const crons = (typeof worker.cron_rules === 'string' ? JSON.parse(worker.cron_rules || '[]') : worker.cron_rules || []);
  const { RemoveTargetsCommand, DeleteRuleCommand } = require('@aws-sdk/client-eventbridge');
  const { RemovePermissionCommand } = require('@aws-sdk/client-lambda');
  const lambdaArn = worker.lambda_arn;
  for (const name of crons) {
    try {
      await client().send(new RemoveTargetsCommand({ Rule: name, Ids: ['1'] })).catch(() => {});
      await client().send(new DeleteRuleCommand({ Name: name }));
      if (lambdaArn) await lambdaClient().send(new RemovePermissionCommand({ FunctionName: lambdaArn, StatementId: name })).catch(() => {});
    } catch {}
  }
}

module.exports = { syncCrons, removeAll, toAwsCron };
