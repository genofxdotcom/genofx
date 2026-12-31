const express = require('express');
const router = express.Router();
const requireAuth = require('../middleware/authMiddleware');
const workflowService = require('../services/workflowService');
// const jsonDbService = require('../services/jsonDatabaseService');
// Mocking jsonDbService because it uses legacy aws-sdk (v2) which is not installed. 
// TODO: Migrate jsonDatabaseService to @aws-sdk (v3).
const jsonDbService = {
    listTables: async () => ({ tables: [] })
};
// Plugin system removed in Cloud OS Phase 3 - search uses static list instead

// Mock function for plugins SEARCH if controller doesn't support it directly returning data (it usually sends res).
// I will just implement a safe aggregation here.

router.get('/', requireAuth, async (req, res) => {
    try {
        const query = (req.query.q || '').toLowerCase();
        const workspaceId = req.query.workspaceId;
        const userId = req.user.sub;

        if (!query) {
            return res.json({ results: [] });
        }

        // 1. Plugins (Available/Installed)
        // Since pluginController.listPlugins sends a response, we can't easily reuse it without Refactoring.
        // For now, valid plugins are usually static or from a JSON. 
        // I will search a static list of "Known Plugins" for V1, or try to read from the DB if I can find the model.
        // Assuming `pluginController` might have a helper.
        // Let's implement static list for now since user mentioned "plugins... if possible".
        const knownPlugins = [
            { id: 'analytics', name: 'Analytics', description: 'Traffic and user stats', url: '/plugins/analytics' },
            { id: 'crm', name: 'CRM', description: 'Customer management', url: '/plugins/crm' },
            { id: 'email', name: 'Email Marketing', description: 'Send campaigns', url: '/plugins/email' },
            { id: 'calendar', name: 'Calendar', description: 'Schedule events', url: '/plugins/calendar' },
            { id: 'documents', name: 'Documents', description: 'File manager', url: '/plugins/documents' },
            { id: 'database', name: 'JSON Database', description: 'NoSQL storage', url: '/plugins/database' },
            { id: 'reports', name: 'Reports', description: 'Data visualization', url: '/plugins/reports' },
            { id: 'hosting', name: 'Hosting', description: 'Deploy apps', url: '/hosting' },
        ];

        // 2. Pages (Static)
        const staticPages = [
            { title: 'Home', url: '/', category: 'pages' },
            { title: 'Automations', url: '/automations', category: 'pages' },
            { title: 'Inbox', url: '/inbox', category: 'pages' },
            { title: 'Profile', url: '/profile', category: 'settings' },
            { title: 'Marketplace', url: '/marketplace', category: 'pages' },
            { title: 'Help Centre', url: '/help-centre', category: 'pages' },
            { title: 'Developers', url: '/developers', category: 'pages' },
        ];

        // Parallel Data Fetching
        const [
            workflows
        ] = await Promise.all([
            // Workflows
            workspaceId ? workflowService.listWorkflows(workspaceId).catch(() => []) : Promise.resolve([]),
        ]);

        // Aggregation & Filtering
        const results = [];

        // Plugins
        knownPlugins.forEach(p => {
            if (p.name.toLowerCase().includes(query) || p.description.toLowerCase().includes(query)) {
                results.push({
                    id: `plugin-${p.id}`,
                    title: p.name,
                    description: p.description,
                    url: p.url,
                    category: 'plugins',
                    icon: 'Package'
                });
            }
        });

        // Pages
        staticPages.forEach(p => {
            if (p.title.toLowerCase().includes(query)) {
                results.push({
                    id: `page-${p.title}`,
                    title: p.title,
                    description: 'Page',
                    url: p.url,
                    category: p.category,
                    icon: 'Layout'
                });
            }
        });

        // Workflows
        if (Array.isArray(workflows)) {
            workflows.forEach(w => {
                if (w.name.toLowerCase().includes(query)) {
                    results.push({
                        id: w.id,
                        title: w.name,
                        description: w.description || 'Automation Workflow',
                        url: `/automations/${w.id}`,
                        category: 'automations',
                        icon: 'Workflow'
                    });
                }
            });
        }

        // Apps (Built-in only, exclude connectors/integrations)
        try {
            const db = require('../config/database');
            const appsResult = await db.query(
                `SELECT id, name, description, short_description, slug, app_type
                 FROM apps
                 WHERE (name ILIKE $1 OR description ILIKE $1 OR short_description ILIKE $1)
                 AND app_type = 'builtin'
                 AND workspace_id = $2
                 LIMIT 10`,
                [`%${query}%`, workspaceId || '']
            );

            if (appsResult.rows) {
                appsResult.rows.forEach(app => {
                    results.push({
                        id: app.id,
                        title: app.name,
                        description: app.short_description || app.description || 'Built-in App',
                        url: `/apps/store/${(app.slug || app.id).replace(/^genofx-/, '').toLowerCase()}`,
                        category: 'apps',
                        type: 'app',
                        isConnector: false,
                        icon: 'Package'
                    });
                });
            }
        } catch (error) {
            console.error('Error searching apps:', error);
        }

        // TODO: Integrations, Chats (when service available)

        res.json({ results });
    } catch (error) {
        console.error('Search Error:', error);
        res.status(500).json({ error: 'Search failed' });
    }
});

module.exports = router;
