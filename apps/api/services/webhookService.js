const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { log } = require('../utils/logger');

const s3Client = new S3Client({ region: process.env.AWS_REGION || 'ap-south-1' });
const BUCKET_NAME = process.env.AWS_S3_BUCKET || 'genofx-storage';
const WEBHOOKS_FILE = 'system/_system_webhooks.json';

class WebhookService {
    constructor() {
        this.webhooks = [];
        this.loaded = false;
    }

    async loadWebhooks() {
        if (this.loaded) return;

        try {
            const command = new GetObjectCommand({
                Bucket: BUCKET_NAME,
                Key: WEBHOOKS_FILE
            });
            const response = await s3Client.send(command);
            
            // Convert stream to string
            const chunks = [];
            for await (const chunk of response.Body) {
                chunks.push(chunk);
            }
            const bodyString = Buffer.concat(chunks).toString('utf-8');
            this.webhooks = JSON.parse(bodyString);
        } catch (error) {
            if (error.name === 'NoSuchKey') {
                this.webhooks = [];
                // Initialize the file
                await this.saveWebhooks();
            } else {
                log.error('Error loading webhooks', { error: error.message, stack: error.stack });
            }
        }
        this.loaded = true;
    }

    async saveWebhooks() {
        try {
            const command = new PutObjectCommand({
                Bucket: BUCKET_NAME,
                Key: WEBHOOKS_FILE,
                Body: JSON.stringify(this.webhooks, null, 2),
                ContentType: 'application/json'
            });
            await s3Client.send(command);
        } catch (error) {
            log.error('Error saving webhooks', { error: error.message, stack: error.stack });
        }
    }

    async getAll() {
        await this.loadWebhooks();
        return this.webhooks;
    }

    async add(webhook) {
        await this.loadWebhooks();
        const newWebhook = {
            id: Date.now().toString(),
            created_at: new Date().toISOString(),
            ...webhook
        };
        this.webhooks.push(newWebhook);
        await this.saveWebhooks();
        return newWebhook;
    }

    async update(id, updates) {
        await this.loadWebhooks();
        const index = this.webhooks.findIndex(w => w.id === id);
        if (index > -1) {
            this.webhooks[index] = { ...this.webhooks[index], ...updates, updated_at: new Date().toISOString() };
            await this.saveWebhooks();
            return this.webhooks[index];
        }
        return null;
    }

    async remove(id) {
        await this.loadWebhooks();
        this.webhooks = this.webhooks.filter(w => w.id !== id);
        await this.saveWebhooks();
    }

    async trigger(event, table, record, options = {}) {
        await this.loadWebhooks();

        const { board_id, plugin } = options;

        // Find matching webhooks
        const matchingWebhooks = this.webhooks.filter(w =>
            w.active &&
            (w.event === event || w.event === '*') &&
            (w.table === '*' || w.table === table) &&
            (!plugin || w.plugin === plugin) &&
            (!w.board_id || w.board_id === board_id)
        );

        log.info('Triggering webhooks', { event, table, count: matchingWebhooks.length, plugin, boardId: board_id });

        // Fire and forget - don't await execution to avoid blocking the main thread
        matchingWebhooks.forEach(webhook => {
            this.sendWebhook(webhook, {
                event,
                table,
                record,
                board_id,
                plugin,
                timestamp: new Date().toISOString()
            });
        });
    }

    async sendWebhook(webhook, payload) {
        try {
            // Dynamic import for node-fetch if needed, or use built-in fetch in newer Node.js
            // Assuming environment supports fetch or using axios if available. 
            // Fallback to simple http/https module if dependencies are minimal.
            // For now using standard fetch if available globally (Node 18+) or logic to retry.

            const response = await fetch(webhook.url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Webhook-Source': 'GenoFX-Automation',
                    'X-Webhook-Event': payload.event || 'unknown',
                    'X-Webhook-Plugin': payload.plugin || 'unknown',
                    'X-Webhook-Board': payload.board_id || 'unknown'
                },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                log.error('Webhook failed', { 
                    webhookId: webhook.id, 
                    status: response.status, 
                    statusText: response.statusText,
                    url: webhook.url 
                });
            }
        } catch (error) {
            log.error('Webhook error', { 
                webhookId: webhook.id, 
                error: error.message, 
                url: webhook.url 
            });
        }
    }
}

module.exports = new WebhookService();
