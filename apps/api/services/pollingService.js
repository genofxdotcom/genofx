/**
 * Polling Service
 * 
 * Periodically checks for updates in apps that don't support webhooks.
 * (e.g., Gmail, Google Calendar, Legacy APIs)
 * 
 * Uses cron scheduling to execute polling jobs.
 */

const cron = require('node-cron');
const triggersService = require('./triggersService');
const integrationsService = require('./integrationsService');
const workflowService = require('./workflowService');

class PollingService {
    constructor() {
        this.jobs = [];
        this.isStarted = false;
    }

    start() {
        if (this.isStarted) return;

        console.log('[Polling Service] Starting pollers...');

        // Poll every 5 minutes for all polling triggers
        this.schedule('*/5 * * * *', () => this.pollAllTriggers());

        this.isStarted = true;
        console.log('[Polling Service] Pollers started.');
    }

    stop() {
        this.jobs.forEach(job => job.stop());
        this.jobs = [];
        this.isStarted = false;
        console.log('[Polling Service] Pollers stopped.');
    }

    schedule(expression, task) {
        const job = cron.schedule(expression, async () => {
            try {
                await task();
            } catch (error) {
                console.error('[Polling Service] Task failed:', error);
            }
        });
        this.jobs.push(job);
    }

    /**
     * Main polling loop - checks all active polling triggers
     */
    async pollAllTriggers() {
        console.log('[Polling Service] Running poll cycle...');

        try {
            const triggers = await triggersService.findPollingTriggers();
            console.log(`[Polling Service] Found ${triggers.length} active polling triggers.`);

            for (const trigger of triggers) {
                try {
                    await this.processTrigger(trigger);
                } catch (err) {
                    console.error(`[Polling Service] Error processing trigger ${trigger.triggerId}:`, err.message);
                }
            }
        } catch (error) {
            console.error('[Polling Service] Poll cycle failed:', error);
        }
    }

    /**
     * Process a single polling trigger
     * @param {object} trigger - The trigger record from DB
     */
    async processTrigger(trigger) {
        const { triggerId, workspaceId, workflowId, appId, eventType, config, lastPollTime } = trigger;

        console.log(`[Polling Service] Processing ${appId}:${eventType} (last poll: ${lastPollTime})`);

        // Get valid access token for this app
        let accessToken = null;
        if (config.connectionId) {
            try {
                accessToken = await integrationsService.getValidToken(workspaceId, config.connectionId);
            } catch (err) {
                console.error(`[Polling Service] Failed to get token for trigger ${triggerId}:`, err.message);
                return;
            }
        }

        // App-specific polling logic
        let newData = null;
        const since = lastPollTime ? new Date(lastPollTime) : new Date(Date.now() - 5 * 60 * 1000);

        switch (appId) {
            case 'gmail':
                newData = await this.pollGmail(accessToken, eventType, since, config);
                break;
            case 'google_sheets':
                newData = await this.pollGoogleSheets(accessToken, eventType, since, config);
                break;
            case 'airtable':
                newData = await this.pollAirtable(accessToken, eventType, since, config);
                break;
            default:
                console.log(`[Polling Service] No poller implemented for ${appId}`);
                return;
        }

        // If new data found, trigger workflow
        if (newData && newData.length > 0) {
            console.log(`[Polling Service] Found ${newData.length} new items for ${appId}:${eventType}`);

            for (const item of newData) {
                try {
                    await workflowService.executeByTrigger(workflowId, {
                        triggerId,
                        appId,
                        eventType,
                        payload: item,
                        timestamp: new Date().toISOString()
                    });
                } catch (err) {
                    console.error(`[Polling Service] Failed to execute workflow:`, err.message);
                }
            }
        }

        // Update last poll time
        await triggersService.updateLastPollTime(workspaceId, triggerId);
    }

    /**
     * Poll Gmail for new messages
     */
    async pollGmail(accessToken, eventType, since, config) {
        if (!accessToken) return [];

        try {
            // Build query based on event type
            let query = `after:${Math.floor(since.getTime() / 1000)}`;
            if (eventType === 'new_email') query += ' is:unread';
            if (config.from) query += ` from:${config.from}`;
            if (config.subject) query += ` subject:${config.subject}`;

            const res = await fetch(
                `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(query)}&maxResults=10`,
                {
                    headers: { 'Authorization': `Bearer ${accessToken}` }
                }
            );

            if (!res.ok) {
                console.error('[Polling Service] Gmail API error:', res.status);
                return [];
            }

            const data = await res.json();
            return data.messages || [];
        } catch (error) {
            console.error('[Polling Service] Gmail poll failed:', error.message);
            return [];
        }
    }

    /**
     * Poll Google Sheets for changes
     */
    async pollGoogleSheets(accessToken, eventType, since, config) {
        if (!accessToken || !config.spreadsheetId) return [];

        try {
            // Get spreadsheet metadata to check lastModifiedTime
            const res = await fetch(
                `https://sheets.googleapis.com/v4/spreadsheets/${config.spreadsheetId}?fields=properties.modifiedTime`,
                {
                    headers: { 'Authorization': `Bearer ${accessToken}` }
                }
            );

            if (!res.ok) return [];

            const data = await res.json();
            const modifiedTime = new Date(data.properties?.modifiedTime || 0);

            if (modifiedTime > since) {
                // Sheet was modified, fetch the data
                const rangeRes = await fetch(
                    `https://sheets.googleapis.com/v4/spreadsheets/${config.spreadsheetId}/values/${config.range || 'Sheet1'}`,
                    {
                        headers: { 'Authorization': `Bearer ${accessToken}` }
                    }
                );
                if (rangeRes.ok) {
                    const rangeData = await rangeRes.json();
                    return [{ type: 'sheet_updated', values: rangeData.values }];
                }
            }

            return [];
        } catch (error) {
            console.error('[Polling Service] Google Sheets poll failed:', error.message);
            return [];
        }
    }

    /**
     * Poll Airtable for new records
     */
    async pollAirtable(accessToken, eventType, since, config) {
        if (!accessToken || !config.baseId || !config.tableId) return [];

        try {
            const filterFormula = `CREATED_TIME() > '${since.toISOString()}'`;
            const res = await fetch(
                `https://api.airtable.com/v0/${config.baseId}/${config.tableId}?filterByFormula=${encodeURIComponent(filterFormula)}`,
                {
                    headers: { 'Authorization': `Bearer ${accessToken}` }
                }
            );

            if (!res.ok) return [];

            const data = await res.json();
            return data.records || [];
        } catch (error) {
            console.error('[Polling Service] Airtable poll failed:', error.message);
            return [];
        }
    }
}

module.exports = new PollingService();
