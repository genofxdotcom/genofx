const { sendError } = require('../utils/sendError');
/**
 * gitBuildRoutes — setup + manage git-provider builds (GHA / GitLab CI).
 * The AI agent, MCP tools, and the dashboard all call these.
 */
const router = require('express').Router();
const { log } = require('../utils/logger');
const { requireAuth } = require('../middleware/auth');
const gitBuildService = require('../services/gitBuildService');

/**
 * POST /api/git-build/setup — inject workflow + secret into a repo.
 * Body: { provider: 'github'|'gitlab', owner, repo (or projectId for gitlab),
 *         service: 'pages'|'function'|'hosting', framework, slug, name,
 *         buildCommand?, outputDir?, branch? }
 */
router.post('/setup', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { provider, owner, repo, projectId, service, framework, slug, name, buildCommand, outputDir, branch } = req.body;

  if (!service || !['pages', 'function', 'hosting'].includes(service)) {
    return res.status(400).json({ error: 'service must be pages|function|hosting' });
  }

  try {
    if (provider === 'gitlab') {
      if (!projectId) return res.status(400).json({ error: 'projectId required for gitlab' });
      const result = await gitBuildService.setupGitlabBuild({
        userId, projectId, service, framework, slug, name, buildCommand, outputDir, branch,
      });
      return res.json(result);
    }

    if (!owner || !repo) return res.status(400).json({ error: 'owner and repo required for github' });
    const result = await gitBuildService.setupGithubBuild({
      userId, owner, repo, service, framework, slug, name, buildCommand, outputDir, branch,
    });
    res.json(result);
  } catch (e) {
    log.error('[gitBuild] setup failed', { error: e.message });
    sendError(res, e, 'gitBuildRoutes');
  }
});

/**
 * GET /api/git-build/templates — list pre-built workflow templates
 */
router.get('/templates', requireAuth, (req, res) => {
  res.json({
    templates: [
      { service: 'pages', framework: 'react-vite', buildCommand: 'npm run build', outputDir: 'dist' },
      { service: 'pages', framework: 'vue-vite', buildCommand: 'npm run build', outputDir: 'dist' },
      { service: 'pages', framework: 'astro', buildCommand: 'npm run build', outputDir: 'dist' },
      { service: 'pages', framework: 'static', buildCommand: '', outputDir: '.' },
      { service: 'function', framework: 'node', buildCommand: '', outputDir: '' },
      { service: 'hosting', framework: 'docker', buildCommand: '', outputDir: '' },
    ],
  });
});

/**
 * POST /api/git-build/preview — get the generated workflow file without injecting it
 */
router.post('/preview', requireAuth, (req, res) => {
  const { provider = 'github', service, framework, slug, name, buildCommand, outputDir } = req.body;
  const yaml = gitBuildService.generateWorkflow({ service, provider, framework, slug, name, buildCommand, outputDir });
  res.json({ yaml });
});

module.exports = router;
