const chalk = require('chalk');
const api = require('../utils/api');

// Functions commands on the real MCP tools (functions_list / _get / _create / _invoke / _delete).
// A function is a project from a Git repository (Workers-style) or a single inline code file.

function asList(result) {
  return Array.isArray(result.data) ? result.data : [];
}

function functionsCommand(program) {
  const functions = program.command('functions')
    .description('Serverless functions management')
    .alias('func')
    .alias('fn');

  functions.command('list')
    .description('List all serverless functions')
    .option('--limit <number>', 'Number of functions to show', '50')
    .action(async (options) => {
      console.log(chalk.blue('⚡ Serverless Functions\n'));
      try {
        await api.checkAuth();
        const rows = asList(await api.callTool('functions_list', { limit: parseInt(options.limit, 10) }))
          .slice(0, parseInt(options.limit, 10));
        console.log(chalk.green(`✓ Found ${rows.length} functions`));
        if (rows.length) {
          console.log('\n' + chalk.cyan('ID'.padEnd(38)) + chalk.cyan('Name'.padEnd(28)) + chalk.cyan('Status'));
          console.log(chalk.gray('-'.repeat(78)));
          rows.forEach((f) => {
            const color = f.status === 'active' ? chalk.green : f.status === 'error' ? chalk.red : chalk.yellow;
            console.log(String(f.id).padEnd(38) + String(f.name).slice(0, 26).padEnd(28) + color(f.status));
          });
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  functions.command('create')
    .description('Create a function from a Git repository (or inline code)')
    .requiredOption('--name <name>', 'Function name')
    .option('--git-url <url>', 'GitHub or GitLab repository URL (builds with its wrangler config)')
    .option('--branch <branch>', 'Branch', 'main')
    .option('--root <dir>', 'Root directory inside the repository')
    .option('--code <code>', 'Inline function code (no repository)')
    .option('--runtime <runtime>', 'Runtime (javascript/typescript)', 'javascript')
    .action(async (options) => {
      console.log(chalk.blue('➕ Create Function\n'));
      try {
        await api.checkAuth();
        if (!options.gitUrl && !options.code) throw new Error('Pass --git-url or --code');
        const args = { name: options.name, runtime: options.runtime };
        if (options.gitUrl) Object.assign(args, { gitUrl: options.gitUrl, branch: options.branch, rootDir: options.root || null });
        if (options.code) args.code = options.code;
        const result = await api.callTool('functions_create', args);
        const f = result.data.function || result.data;
        console.log(chalk.green(`✓ Created ${f && f.name ? f.name : options.name}`));
        if (f && f.id) console.log(chalk.gray(`ID: ${f.id}`));
        if (f && f.status) console.log(chalk.gray(`Status: ${f.status} (builds take several minutes for repositories)`));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  functions.command('get <id>')
    .description('Get function details')
    .action(async (id) => {
      console.log(chalk.blue('🔍 Function Details\n'));
      try {
        await api.checkAuth();
        const result = await api.callTool('functions_get', { id });
        const f = result.data.function || result.data;
        console.log(JSON.stringify({ id: f.id, name: f.name, status: f.status, url: f.public_hostname ? `https://${f.public_hostname}.genofx.tech` : null, git: f.git_url, branch: f.branch, last_error: f.last_error }, null, 2));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  functions.command('invoke <id>')
    .description('Invoke a function with an optional JSON payload')
    .option('--payload <json>', 'JSON payload')
    .action(async (id, options) => {
      console.log(chalk.blue('🚀 Invoke Function\n'));
      try {
        await api.checkAuth();
        let payload = {};
        if (options.payload) {
          try { payload = JSON.parse(options.payload); } catch { throw new Error('Invalid JSON payload'); }
        }
        const result = await api.callTool('functions_invoke', { id, ...payload });
        console.log(JSON.stringify(result.raw || result.data, null, 2));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  functions.command('delete <id>')
    .description('Delete a function')
    .option('--yes', 'Skip the confirmation prompt')
    .action(async (id, options) => {
      console.log(chalk.blue('🗑️  Delete Function\n'));
      try {
        await api.checkAuth();
        if (!options.yes) throw new Error('Refusing to delete without --yes (this cannot be undone)');
        await api.callTool('functions_delete', { id });
        console.log(chalk.green(`✓ Deleted ${id}`));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });
}

module.exports = functionsCommand;
