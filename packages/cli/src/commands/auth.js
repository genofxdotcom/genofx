const inquirer = require('inquirer');
const chalk = require('chalk');
const config = require('../config');
const api = require('../utils/api');
const { spawn } = require('child_process');

/** Best effort: open the URL in the default browser. The URL is always printed too. */
function openBrowser(url) {
  const cmd = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch (_) {}
}

function authCommand(program) {
  const auth = program.command('auth')
    .description('Authentication and workspace management')
    .alias('login');

  // Login: by default the browser opens on dash.genofx.com and the user approves a code shown here.
  // --token keeps the pasted-token path for scripts and CI (GENOFX_API_TOKEN works everywhere, no login needed).
  auth.command('login')
    .description('Sign in with your browser (or --token for scripts and CI)')
    .option('--token <token>', 'Use a gfx_live_ token instead of the browser (scripts, CI)')
    .action(async (options) => {
      if (options.token) {
        config.setToken(options.token);
        api.refreshCredentials();
        console.log(chalk.green('✓ Token saved.'));
        return;
      }
      const base = config.getApiUrl();
      const post = async (path, body) => {
        const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
        const data = await r.json().catch(() => ({}));
        return { ok: r.ok, data };
      };
      const start = await post('/api/cli-auth/device', { client_name: 'GenofX CLI' });
      if (!start.ok) { console.error(chalk.red(`Could not start sign-in: ${start.data.error || 'server error'}`)); process.exitCode = 1; return; }
      const { device_code: deviceCode, user_code: code, verification_uri_complete: url, expires_in: ttl } = start.data;
      console.log(chalk.blue('🔐 Sign in to GenofX\n'));
      console.log(`  Open ${chalk.bold(url)}`);
      console.log(`  and check the code ${chalk.bold(code)}\n`);
      openBrowser(url);
      console.log(chalk.gray('Waiting for approval in the browser…'));
      let interval = (start.data.interval || 5) * 1000;
      const deadline = Date.now() + ttl * 1000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, interval));
        const poll = await post('/api/cli-auth/token', { device_code: deviceCode });
        if (poll.ok && poll.data.access_token) {
          config.setToken(poll.data.access_token);
          api.refreshCredentials();
          console.log(chalk.green('\n✓ Signed in. The token is saved for this profile.'));
          return;
        }
        const err = poll.data.error;
        if (err === 'slow_down') interval += 5000;
        else if (err && err !== 'authorization_pending') { console.error(chalk.red(`\nSign-in stopped: ${poll.data.error_description || err}`)); process.exitCode = 1; return; }
      }
      console.error(chalk.red('\nThe code expired. Run genofx auth login again.'));
      process.exitCode = 1;
    });

  // Logout command
  auth.command('logout')
    .description('Clear authentication credentials')
    .action(() => {
      config.setToken(null);
      config.setWorkspaceId(null);
      console.log(chalk.green('✓ Logged out successfully.'));
    });

  // Token management
  // CI / scripts: a long-lived gfx_live_ token for the account you are signed in to. Shown once; store it as a secret.
  const token = auth.command('token').description('Manage long-lived tokens (CI, scripts)');
  token.command('create')
    .description('Create a token for CI (shown once)')
    .option('--name <name>', 'Label for the token', 'CI token')
    .option('--days <n>', 'Days until it expires (1-365)', '90')
    .action(async (options) => {
      const base = config.getApiUrl();
      const session = process.env.GENOFX_API_TOKEN || config.getToken();
      if (!session) { console.error(chalk.red('Sign in first: genofx auth login')); process.exitCode = 1; return; }
      const r = await fetch(`${base}/api/cli-auth/tokens`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session}` },
        body: JSON.stringify({ name: options.name, days: Number(options.days) }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { console.error(chalk.red(`Could not create the token: ${data.error || r.status}`)); process.exitCode = 1; return; }
      console.log(chalk.green('✓ Token created. It is shown once; store it as a secret.\n'));
      console.log(data.token);
      console.log(chalk.gray(`\nUse it: export GENOFX_API_TOKEN=<token>  (expires ${data.expires_at ? new Date(data.expires_at).toISOString().slice(0, 10) : 'never'})`));
    });

  // Workspace management
  const workspace = auth.command('workspace').description('Workspace management');
  workspace.command('set <id>')
    .description('Set current workspace')
    .action((id) => {
      config.setWorkspaceId(id);
      console.log(chalk.green(`✓ Workspace set to: ${id}`));
    });

  workspace.command('list')
    .description('List available workspaces')
    .action(async () => {
      console.log(chalk.blue('🏢 Available Workspaces\n'));
      
      // This would fetch from API
      // For MVP, just show current
      const currentWorkspace = config.getWorkspaceId();
      if (currentWorkspace) {
        console.log(chalk.cyan(`• ${currentWorkspace} (current)`));
      } else {
        console.log(chalk.yellow('No workspace selected.'));
      }
    });

  // Profile management
  const profiles = auth.command('profiles').description('Manage CLI profiles');
  profiles.command('list')
    .description('List all profiles')
    .action(() => {
      const profiles = config.listProfiles();
      const current = config.config.get('currentProfile');
      
      console.log(chalk.blue('📁 CLI Profiles\n'));
      
      profiles.forEach(profile => {
        const isCurrent = profile === current;
        const marker = isCurrent ? chalk.green('✓') : ' ';
        console.log(`${marker} ${profile}${isCurrent ? ' (current)' : ''}`);
      });
    });

  profiles.command('use <name>')
    .description('Switch to a different profile')
    .action((name) => {
      try {
        config.setCurrentProfile(name);
        console.log(chalk.green(`✓ Switched to profile: ${name}`));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  // Status command
  auth.command('status')
    .description('Check authentication status')
    .action(async () => {
      const token = config.getToken();
      const workspaceId = config.getWorkspaceId();
      
      console.log(chalk.blue('🔍 Authentication Status\n'));
      
      if (!token) {
        console.log(chalk.red('✗ Not authenticated'));
        console.log(chalk.gray('Run "genofx auth login" to authenticate.'));
        return;
      }
      
      console.log(chalk.green('✓ Token configured'));
      console.log(chalk.gray(`Workspace: ${workspaceId || 'Not set'}`));
      
      if (workspaceId) {
        try {
          await api.checkAuth();
          console.log(chalk.green('✓ API connection successful'));
        } catch (error) {
          console.log(chalk.red(`✗ API connection failed: ${error.message}`));
        }
      }
    });
}

module.exports = authCommand;