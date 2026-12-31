const { dynamo, TABLE_NAME } = require('../config/db');
const { ScanCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');
const tokenService = require('./tokenService');

const DEFAULT_INTERVAL_MS = Number(process.env.TOKEN_SWEEP_INTERVAL_MS || 60_000);

let sweepInterval = null;

async function sweepExpiredTokens() {
    try {
        const nowIso = new Date().toISOString();

        // Scan for token records that are expired or have expires_at <= now
        const result = await dynamo.send(new ScanCommand({
            TableName: TABLE_NAME,
            FilterExpression: 'begins_with(PK, :app) AND begins_with(SK, :token) AND expires_at <= :now',
            ExpressionAttributeValues: {
                ':app': 'APP#',
                ':token': 'TOKEN#',
                ':now': nowIso
            }
        }));

        const items = result.Items || [];
        if (items.length === 0) return { deleted: 0 };

        let deleted = 0;
        await Promise.all(items.map(async (item) => {
            try {
                await dynamo.send(new DeleteCommand({ TableName: TABLE_NAME, Key: { PK: item.PK, SK: item.SK } }));
                // Extract tokenId from SK: TOKEN#{tokenId}
                const tokenId = (item.SK || '').replace(/^TOKEN#/, '');
                const appId = (item.PK || '').replace(/^APP#/, '');
                if (tokenId && appId) tokenService.clearCacheByTokenId(appId, tokenId);
                deleted++;
            } catch (e) {
                console.error('[TokenSweep] Failed to delete token record', item, e.message);
            }
        }));

        return { deleted };
    } catch (err) {
        console.error('[TokenSweep] Sweep failed', err.message || err);
        return { deleted: 0, error: err };
    }
}

function start(intervalMs = DEFAULT_INTERVAL_MS) {
    if (sweepInterval) return;
    sweepInterval = setInterval(() => {
        sweepExpiredTokens().catch(err => console.error('[TokenSweep] periodic error', err));
    }, intervalMs);
    // Run immediately once
    sweepExpiredTokens().catch(err => console.error('[TokenSweep] initial sweep failed', err));
    console.log('[TokenSweep] Started with interval', intervalMs);
}

function stop() {
    if (!sweepInterval) return;
    clearInterval(sweepInterval);
    sweepInterval = null;
    console.log('[TokenSweep] Stopped');
}

module.exports = { start, stop, sweepExpiredTokens };
