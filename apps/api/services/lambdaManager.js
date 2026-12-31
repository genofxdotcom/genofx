'use strict';

const crypto = require('crypto');
const {
  LambdaClient,
  CreateFunctionCommand,
  UpdateFunctionCodeCommand,
  UpdateFunctionConfigurationCommand,
  DeleteFunctionCommand,
  InvokeCommand,
  ListFunctionsCommand,
  GetFunctionCommand,
} = require('@aws-sdk/client-lambda');
const {
  CloudWatchLogsClient,
  CreateLogGroupCommand,
  DeleteLogGroupCommand,
  PutRetentionPolicyCommand,
} = require('@aws-sdk/client-cloudwatch-logs');
let _db;
function getDb() { if (!_db) _db = require('../config/db'); return _db; }
const { log } = require('../utils/logger');

const AWS_REGION = process.env.AWS_REGION || 'ap-south-1';
const LAMBDA_ROLE_ARN = process.env.GENOFX_LAMBDA_ROLE_ARN;
const MAX_FUNCTION_NAME_LENGTH = 64;
const LOG_RETENTION_DAYS = 7;

class LambdaManager {
  constructor() {
    this.lambdaClient = new LambdaClient({ region: AWS_REGION });
    this.cwLogsClient = new CloudWatchLogsClient({ region: AWS_REGION });
  }

  /**
   * Generate a deterministic Lambda function name from app ID and workspace ID.
   * Format: "genofx-{appId}-{workspaceId}", max 64 chars.
   * If too long, truncate and append a short hash suffix.
   */
  _functionName(appId, workspaceId) {
    const base = `genofx-${appId}-${workspaceId}`;
    if (base.length <= MAX_FUNCTION_NAME_LENGTH) {
      return base;
    }
    // Truncate and add a hash suffix to stay within 64 chars
    const hash = crypto
      .createHash('sha256')
      .update(`${appId}-${workspaceId}`)
      .digest('hex')
      .slice(0, 8);
    const suffix = `-${hash}`;
    const truncated = base.slice(0, MAX_FUNCTION_NAME_LENGTH - suffix.length);
    return `${truncated}${suffix}`;
  }

  /**
   * Deploy a new Lambda function for an installed app.
   * Status transitions: pending → deploying → active (or failed).
   */
  async deployFunction(appId, workspaceId, zipBuffer, envVars, resourceConfig) {
    const functionName = this._functionName(appId, workspaceId);
    const logGroup = `/genofx/apps/${appId}-${workspaceId}`;
    let deploymentRecord;

    try {
      // Insert initial deployment record as pending
      const insertResult = await getDb().query(
        `INSERT INTO deployment_records (app_id, workspace_id, function_name, memory_mb, timeout_sec, status, log_group)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6)
         ON CONFLICT (app_id, workspace_id) DO UPDATE SET
           function_name = EXCLUDED.function_name,
           memory_mb = EXCLUDED.memory_mb,
           timeout_sec = EXCLUDED.timeout_sec,
           status = 'pending',
           log_group = EXCLUDED.log_group,
           error_message = NULL,
           aws_error_code = NULL,
           updated_at = NOW()
         RETURNING *`,
        [appId, workspaceId, functionName, resourceConfig.memoryMB, resourceConfig.timeoutSec, logGroup]
      );
      deploymentRecord = insertResult.rows[0];

      // Transition to deploying
      await getDb().query(
        `UPDATE deployment_records SET status = 'deploying', updated_at = NOW() WHERE app_id = $1 AND workspace_id = $2`,
        [appId, workspaceId]
      );

      // Create the Lambda function
      const createParams = {
        FunctionName: functionName,
        Runtime: 'nodejs20.x',
        Handler: 'handler.handler',
        Role: LAMBDA_ROLE_ARN,
        Code: { ZipFile: zipBuffer },
        Environment: { Variables: envVars || {} },
        MemorySize: resourceConfig.memoryMB,
        Timeout: resourceConfig.timeoutSec,
        Tags: {
          'genofx-app': 'true',
          'app-id': appId,
          'workspace-id': workspaceId,
        },
      };

      const createResult = await this.lambdaClient.send(new CreateFunctionCommand(createParams));
      const functionArn = createResult.FunctionArn;

      // Create CloudWatch log group with retention
      await this._createLogGroup(logGroup);

      // Transition to active
      const updateResult = await getDb().query(
        `UPDATE deployment_records
         SET status = 'active', lambda_arn = $1, updated_at = NOW()
         WHERE app_id = $2 AND workspace_id = $3
         RETURNING *`,
        [functionArn, appId, workspaceId]
      );
      deploymentRecord = updateResult.rows[0];

      log.info('Lambda function deployed', { appId, workspaceId, functionName, functionArn });

      return { functionArn, functionName, deploymentRecord };
    } catch (err) {
      // Transition to failed
      const awsErrorCode = err.name || err.code || null;
      await getDb().query(
        `UPDATE deployment_records
         SET status = 'failed', error_message = $1, aws_error_code = $2, updated_at = NOW()
         WHERE app_id = $3 AND workspace_id = $4`,
        [err.message, awsErrorCode, appId, workspaceId]
      ).catch((dbErr) => {
        log.warn('Failed to update deployment record on error', { appId, workspaceId, error: dbErr.message });
      });

      log.error('Lambda deployment failed', { appId, workspaceId, error: err.message, code: awsErrorCode });
      throw err;
    }
  }

  /**
   * Update an existing Lambda function's code.
   */
  async updateFunctionCode(appId, workspaceId, zipBuffer) {
    const functionName = this._functionName(appId, workspaceId);

    const result = await this.lambdaClient.send(new UpdateFunctionCodeCommand({
      FunctionName: functionName,
      ZipFile: zipBuffer,
    }));

    await getDb().query(
      `UPDATE deployment_records SET updated_at = NOW() WHERE app_id = $1 AND workspace_id = $2`,
      [appId, workspaceId]
    );

    log.info('Lambda function code updated', { appId, workspaceId, functionName });
    return { functionArn: result.FunctionArn };
  }

  /**
   * Update resource configuration (memory, timeout) for plan changes.
   */
  async updateFunctionConfig(appId, workspaceId, resourceConfig) {
    const functionName = this._functionName(appId, workspaceId);

    const result = await this.lambdaClient.send(new UpdateFunctionConfigurationCommand({
      FunctionName: functionName,
      MemorySize: resourceConfig.memoryMB,
      Timeout: resourceConfig.timeoutSec,
    }));

    await getDb().query(
      `UPDATE deployment_records
       SET memory_mb = $1, timeout_sec = $2, updated_at = NOW()
       WHERE app_id = $3 AND workspace_id = $4`,
      [resourceConfig.memoryMB, resourceConfig.timeoutSec, appId, workspaceId]
    );

    log.info('Lambda function config updated', { appId, workspaceId, functionName, resourceConfig });
    return { functionArn: result.FunctionArn };
  }

  /**
   * Delete a Lambda function, its log group, and deployment record.
   * Each step runs independently — log warnings on individual failures.
   */
  async deleteFunction(appId, workspaceId) {
    const functionName = this._functionName(appId, workspaceId);
    const logGroup = `/genofx/apps/${appId}-${workspaceId}`;

    // Delete Lambda function
    try {
      await this.lambdaClient.send(new DeleteFunctionCommand({ FunctionName: functionName }));
      log.info('Lambda function deleted', { appId, workspaceId, functionName });
    } catch (err) {
      log.warn('Failed to delete Lambda function', { appId, workspaceId, functionName, error: err.message });
    }

    // Delete CloudWatch log group
    try {
      await this.cwLogsClient.send(new DeleteLogGroupCommand({ logGroupName: logGroup }));
      log.info('CloudWatch log group deleted', { appId, workspaceId, logGroup });
    } catch (err) {
      log.warn('Failed to delete CloudWatch log group', { appId, workspaceId, logGroup, error: err.message });
    }

    // Delete deployment record
    try {
      await getDb().query(
        `DELETE FROM deployment_records WHERE app_id = $1 AND workspace_id = $2`,
        [appId, workspaceId]
      );
      log.info('Deployment record deleted', { appId, workspaceId });
    } catch (err) {
      log.warn('Failed to delete deployment record', { appId, workspaceId, error: err.message });
    }
  }

  /**
   * Invoke a Lambda function synchronously.
   * Parses response payload, detects FunctionError.
   * Returns { statusCode, headers, body, coldStart, functionError }.
   */
  async invokeFunction(functionArn, payload, timeoutMs) {
    const command = new InvokeCommand({
      FunctionName: functionArn,
      InvocationType: 'RequestResponse',
      Payload: Buffer.from(JSON.stringify(payload)),
    });

    // Apply timeout via AbortController
    const controller = new AbortController();
    const timer = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await this.lambdaClient.send(command, {
        abortSignal: controller.signal,
      });

      // Parse the response payload
      const responsePayload = response.Payload
        ? JSON.parse(Buffer.from(response.Payload).toString('utf-8'))
        : {};

      const result = {
        statusCode: responsePayload.statusCode || 200,
        headers: responsePayload.headers || {},
        body: responsePayload.body || '',
        coldStart: responsePayload.coldStart || false,
        functionError: response.FunctionError || null,
      };

      return result;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Scan Lambda functions tagged genofx-app, delete those with no matching deployment record.
   */
  async reconcileOrphans() {
    const deleted = [];
    let marker = null;

    try {
      // Collect all Lambda functions (paginate)
      do {
        const listParams = { MaxItems: 50 };
        if (marker) listParams.Marker = marker;

        const listResult = await this.lambdaClient.send(new ListFunctionsCommand(listParams));
        const functions = listResult.Functions || [];
        marker = listResult.NextMarker || null;

        for (const fn of functions) {
          // Check if this function is a genofx app by getting its tags
          try {
            const fnDetail = await this.lambdaClient.send(
              new GetFunctionCommand({ FunctionName: fn.FunctionName })
            );
            const tags = fnDetail.Tags || {};

            if (tags['genofx-app'] !== 'true') continue;

            const fnAppId = tags['app-id'];
            const fnWorkspaceId = tags['workspace-id'];

            if (!fnAppId || !fnWorkspaceId) continue;

            // Check if there's a matching deployment record
            const dbResult = await getDb().query(
              `SELECT id FROM deployment_records WHERE app_id = $1 AND workspace_id = $2 AND status = 'active'`,
              [fnAppId, fnWorkspaceId]
            );

            if (dbResult.rows.length === 0) {
              // Orphan — delete it
              log.warn('Deleting orphaned Lambda function', {
                functionName: fn.FunctionName,
                appId: fnAppId,
                workspaceId: fnWorkspaceId,
              });
              await this.lambdaClient.send(new DeleteFunctionCommand({ FunctionName: fn.FunctionName }));
              deleted.push(fn.FunctionName);
            }
          } catch (err) {
            log.warn('Error checking function during reconciliation', {
              functionName: fn.FunctionName,
              error: err.message,
            });
          }
        }
      } while (marker);

      log.info('Orphan reconciliation complete', { deletedCount: deleted.length, deleted });
      return { deleted };
    } catch (err) {
      log.error('Orphan reconciliation failed', { error: err.message });
      throw err;
    }
  }

  /**
   * Query deployment_records for an active deployment.
   */
  async getDeployment(appId, workspaceId) {
    const result = await getDb().query(
      `SELECT * FROM deployment_records WHERE app_id = $1 AND workspace_id = $2 LIMIT 1`,
      [appId, workspaceId]
    );
    return result.rows[0] || null;
  }

  /**
   * Create a CloudWatch log group with retention policy.
   */
  async _createLogGroup(logGroupName) {
    try {
      await this.cwLogsClient.send(new CreateLogGroupCommand({ logGroupName }));
    } catch (err) {
      // ResourceAlreadyExistsException is fine — log group already exists
      if (err.name !== 'ResourceAlreadyExistsException') {
        throw err;
      }
    }

    await this.cwLogsClient.send(new PutRetentionPolicyCommand({
      logGroupName,
      retentionInDays: LOG_RETENTION_DAYS,
    }));
  }
}

module.exports = new LambdaManager();
