const chalk = require('chalk');
const api = require('../utils/api');

// Pages (static sites) on the real MCP tools: pages_list / pages_get / pages_create / pages_deploy / pages_delete.

function siteOf(result) {
  // the API answers { site, warnings }: callTool unwraps a single array field, so read the raw object first
  return (result.raw && result.raw.site) || (result.data && result.data.site) || result.site || result.data || {};
}

function pagesCommand(program) {
  const pages = program.command('pages')
    .description('Static sites (Pages) management')
    .alias('site');

  pages.command('list')
    .description('List all static sites')
    .option('--limit <number>', 'Number of sites to show', '50')
    .action(async (options) => {
      console.log(chalk.blue('🌐 Static Sites\n'));
      try {
        await api.checkAuth();
        const result = await api.callTool('pages_list', {});
        const list = Array.isArray(result.data) ? result.data : [];
        const shown = list.slice(0, parseInt(options.limit, 10));
        console.log(chalk.green(`✓ Found ${shown.length} sites`));
        if (shown.length) {
          console.log('\n' + chalk.cyan('ID'.padEnd(38)) + chalk.cyan('Slug'.padEnd(28)) + chalk.cyan('Status'));
          console.log(chalk.gray('-'.repeat(78)));
          shown.forEach((s) => {
            const color = s.status === 'live' ? chalk.green : s.status === 'deploy_failed' ? chalk.red : chalk.yellow;
            console.log(String(s.id).padEnd(38) + String(s.slug).slice(0, 26).padEnd(28) + color(s.status));
          });
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  pages.command('get <id>')
    .description('Get one site')
    .action(async (id) => {
      console.log(chalk.blue('🔍 Site Details\n'));
      try {
        await api.checkAuth();
        const s = siteOf(await api.callTool('pages_get', { id }));
        console.log(JSON.stringify({ id: s.id, name: s.name, slug: s.slug, status: s.status, url: s.slug ? `https://${s.slug}.genofx.page` : null, git: s.git_url, branch: s.branch, build: s.build_command, output: s.output_dir, last_deployed_at: s.last_deployed_at }, null, 2));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  pages.command('create')
    .description('Create a site from a Git repository')
    .requiredOption('--name <name>', 'Site name')
    .requiredOption('--git-url <url>', 'GitHub or GitLab repository URL')
    .option('--branch <branch>', 'Branch', 'main')
    .option('--build <command>', 'Build command', 'npm run build')
    .option('--output <dir>', 'Output directory', 'dist')
    .action(async (options) => {
      console.log(chalk.blue('➕ Create Site\n'));
      try {
        await api.checkAuth();
        const result = await api.callTool('pages_create', {
          name: options.name, gitUrl: options.gitUrl, branch: options.branch,
          buildCommand: options.build, outputDir: options.output,
        });
        const s = siteOf(result);
        console.log(chalk.green(`✓ Created ${s.name || options.name}`));
        if (s.id) console.log(chalk.gray(`ID: ${s.id}`));
        console.log(chalk.gray('Deploy it with: genofx pages deploy <id>'));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  pages.command('deploy <id>')
    .description('Build and deploy a site from its repository')
    .action(async (id) => {
      console.log(chalk.blue('🚀 Deploy Site\n'));
      try {
        await api.checkAuth();
        const result = await api.callTool('pages_deploy', { id });
        const d = (result.data && result.data.deployment) || result.data || {};
        console.log(chalk.green(`✓ Deployment ${d.status || 'started'}`));
        if (d.build_id) console.log(chalk.gray(`Build: ${d.build_id}`));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  pages.command('delete <id>')
    .description('Delete a site')
    .option('--yes', 'Skip the confirmation prompt')
    .action(async (id, options) => {
      console.log(chalk.blue('🗑️  Delete Site\n'));
      try {
        await api.checkAuth();
        if (!options.yes) throw new Error('Refusing to delete without --yes (this cannot be undone)');
        await api.callTool('pages_delete', { id });
        console.log(chalk.green(`✓ Deleted ${id}`));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });
}

module.exports = pagesCommand;
