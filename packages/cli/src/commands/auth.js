const inquirer = require('inquirer');
const chalk = require('chalk');
const config = require('../config');
const api = require('../utils/api');

function authCommand(program) {
  const auth = program.command('auth')
    .description('Authentication and workspace management')
    .alias('login');

  // Login command
  auth.command('login')
    .description('Authenticate with GenofX')
    .option('--token <token>', 'Use specific MCP token')
    .option('--workspace <id>', 'Set workspace ID')
    .action(async (options) => {
      console.log(chalk.blue('🔐 GenofX Authentication\n'));
      
      let token = options.token;
      let workspaceId = options.workspace;

      // If token not provided via flag, prompt for it
      if (!token) {
        const answers = await inquirer.prompt([
          {
            type: 'password',
            name: 'token',
            message: 'Enter your MCP token:',
            mask: '*',
            validate: (input) => input.length > 0 || 'Token is required'
          }
        ]);
        token = answers.token;
      }

      // Validate token format (gfx_live_cli_*)
      if (!token.startsWith('gfx_live_cli_')) {
        console.log(chalk.gray('Using a session token (the server accepts it; gfx_live_cli_ tokens are not issued yet).'));
      }

      // If workspace not provided via flag, prompt for it
      if (!workspaceId) {
        const answers = await inquirer.prompt([
          {
            type: 'input',
            name: 'workspaceId',
            message: 'Enter workspace ID:',
            validate: (input) => input.length > 0 || 'Workspace ID is required'
          }
        ]);
        workspaceId = answers.workspaceId;
      }

      // Save credentials
      config.setToken(token);
      config.setWorkspaceId(workspaceId);
      
      // Refresh API credentials
      api.refreshCredentials();

      console.log(chalk.green('✓ Authentication successful!'));
      console.log(chalk.gray(`Workspace: ${workspaceId}`));
      console.log(chalk.gray('Token saved to configuration.'));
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
  auth.command('token')
    .description('Manage CLI tokens')
    .command('create')
    .description('Create a new CLI token')
    .option('--name <name>', 'Token name', 'cli-token')
    .action(async (options) => {
      console.log(chalk.blue('🔑 Creating CLI Token\n'));
      
      // This would call the backend API to create a token
      // For now, we'll show instructions
      console.log(chalk.yellow('To create a CLI token:'));
      console.log('1. Go to https://dash.genofx.com/settings/tokens');
      console.log('2. Click "Create CLI Token"');
      console.log('3. Copy the generated token (starts with gfx_live_cli_)');
      console.log('4. Run ' + chalk.cyan('genofx auth login --token <your-token>'));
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