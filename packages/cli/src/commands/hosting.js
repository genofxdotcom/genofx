const chalk = require('chalk');
const api = require('../utils/api');

function hostingCommand(program) {
  const hosting = program.command('hosting')
    .description('Hosted applications management')
    .alias('app')
    .alias('apps');

  // List hosted apps
  hosting.command('list')
    .description('List all hosted applications')
    .option('--limit <number>', 'Number of apps to show', '50')
    .action(async (options) => {
      console.log(chalk.blue('🚀 Hosted Applications\n'));
      
      try {
        await api.checkAuth();
        
        const result = await api.callTool('hosting_list', {
          limit: parseInt(options.limit)
        });
        
        console.log(chalk.green(`✓ Found ${result.data?.length || 0} applications`));
        
        // Display table if we have data
        if (result.data && result.data.length > 0) {
          console.log('\n' + chalk.cyan('ID').padEnd(24) + chalk.cyan('Name').padEnd(20) + chalk.cyan('Status').padEnd(15) + chalk.cyan('Framework'));
          console.log(chalk.gray('-'.repeat(80)));
          
          result.data.forEach(app => {
            const statusColor = 
              app.status === 'running' ? chalk.green :
              app.status === 'building' ? chalk.yellow :
              app.status === 'failed' ? chalk.red :
              chalk.gray;
            
            console.log(
              app.id.slice(0, 23).padEnd(24) +
              (app.name || 'unnamed').slice(0, 19).padEnd(20) +
              statusColor((app.status || 'unknown').padEnd(15)) +
              (app.framework || 'unknown')
            );
          });
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  // Get app details
  hosting.command('get <id>')
    .description('Get application details')
    .action(async (id) => {
      console.log(chalk.blue('🔍 Application Details\n'));
      
      try {
        await api.checkAuth();
        
        const result = await api.callTool('hosting_get', { id });
        
        if (result.data) {
          const app = result.data;
          console.log(chalk.cyan('Name:') + ' ' + (app.name || 'unnamed'));
          console.log(chalk.cyan('ID:') + ' ' + app.id);
          console.log(chalk.cyan('Status:') + ' ' + chalk.green(app.status || 'unknown'));
          console.log(chalk.cyan('Framework:') + ' ' + (app.framework || 'unknown'));
          
          if (app.git_repo) {
            console.log(chalk.cyan('Git Repo:') + ' ' + chalk.blue(app.git_repo));
          }
          
          if (app.domain) {
            console.log(chalk.cyan('Domain:') + ' ' + chalk.blue(app.domain));
          }
          
          if (app.ram_limit_mb) {
            console.log(chalk.cyan('RAM Limit:') + ' ' + app.ram_limit_mb + ' MB');
          }
          
          if (app.created_at) {
            console.log(chalk.cyan('Created:') + ' ' + new Date(app.created_at).toLocaleDateString());
          }
          
          if (app.last_deploy_at) {
            console.log(chalk.cyan('Last Deploy:') + ' ' + new Date(app.last_deploy_at).toLocaleString());
          }
        } else {
          console.log(chalk.yellow('No application data returned'));
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  // Create hosted app
  hosting.command('create')
    .description('Create a new hosted application')
    .requiredOption('--name <name>', 'Application name')
    .requiredOption('--source-type <type>', 'Source type: github, git, docker, ai')
    .option('--git-repo <url>', 'Git repository URL (for github/git source)')
    .option('--docker-image <image>', 'Docker image (for docker source)')
    .option('--framework <framework>', 'Framework: nextjs, react, express, etc.')
    .option('--ram <mb>', 'RAM limit in MB', '512')
    .action(async (options) => {
      console.log(chalk.blue('➕ Create Hosted Application\n'));
      
      try {
        await api.checkAuth();
        
        console.log(chalk.yellow('Creating application: ') + options.name);
        console.log(chalk.gray(`Source type: ${options.sourceType}`));
        console.log(chalk.gray(`RAM: ${options.ram} MB`));
        
        if (options.git_repo) {
          console.log(chalk.gray(`Git Repo: ${options.git_repo}`));
        }
        
        if (options.docker_image) {
          console.log(chalk.gray(`Docker Image: ${options.docker_image}`));
        }
        
        if (options.framework) {
          console.log(chalk.gray(`Framework: ${options.framework}`));
        }
        
        const body = { name: options.name, source_type: options.sourceType, ram_limit_mb: parseInt(options.ram, 10) };
        if (options.sourceType === 'docker') body.docker_image = options.dockerImage; else body.git_repo = options.gitRepo;
        if (options.framework) body.framework = options.framework;
        const result = await api.callTool('hosting_create', body);
        const app = (result.data && result.data.app) || result.data || {};
        console.log(chalk.green(`✓ Created ${app.name || options.name}`));
        if (app.id) console.log(chalk.gray(`ID: ${app.id}`));
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  // Redeploy app
  hosting.command('redeploy <id>')
    .description('Redeploy an application')
    .action(async (id) => {
      console.log(chalk.blue('🔄 Redeploy Application\n'));
      
      try {
        await api.checkAuth();
        
        console.log(chalk.yellow(`Redeploying application: ${id}`));
        
        const result = await api.callTool('hosting_redeploy', { id });
        
        if (result) /* callTool throws on a refused call, so reaching here means the server accepted it */ {
          console.log(chalk.green('✓ Redeployment triggered successfully'));
          console.log(chalk.gray('Check dashboard for build status.'));
        } else {
          console.log(chalk.red('✗ Redeployment failed' + (result.data && result.data.error ? ': ' + result.data.error : '')));
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  // Get app logs
hosting.command('delete <id>')
    .description('Delete a hosted application (cannot be undone)')
    .option('--yes', 'Skip the confirmation prompt')
    .action(async (id, options) => {
      try {
        await api.checkAuth();
        if (!options.yes) throw new Error('Refusing to delete without --yes (this cannot be undone)');
        const result = await api.callTool('hosting_delete', { id });
        if (result) /* callTool throws on a refused call, so reaching here means the server accepted it */ console.log(chalk.green(`✓ Deleted application ${id}`));
        else { console.log(chalk.red('✗ Delete failed' + (result.data && result.data.error ? ': ' + result.data.error : ''))); process.exitCode = 1; }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  hosting.command('logs <id>')
    .description('Get application logs')
    .option('--lines <number>', 'Number of log lines to show', '100')
    .action(async (id, options) => {
      console.log(chalk.blue('📄 Application Logs\n'));
      
      try {
        await api.checkAuth();
        
        console.log(chalk.yellow(`Fetching logs for: ${id}`));
        
        const result = await api.callTool('hosting_logs', { 
          id,
          limit: parseInt(options.lines)
        });
        
        if (result.data) {
          const logs = result.data;
          if (Array.isArray(logs) && logs.length > 0) {
            logs.forEach(log => {
              const timestamp = log.timestamp ? new Date(log.timestamp).toLocaleTimeString() : '';
              const level = log.level || 'info';
              const levelColor = 
                level === 'error' ? chalk.red :
                level === 'warn' ? chalk.yellow :
                level === 'info' ? chalk.blue :
                chalk.gray;
              
              console.log(
                chalk.gray(`[${timestamp}] `) +
                levelColor(`[${level.toUpperCase()}] `) +
                (log.message || '')
              );
            });
          } else {
            console.log(chalk.yellow('No logs available'));
          }
        } else {
          console.log(chalk.yellow('No log data returned'));
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  // Sleep/wake app
  hosting.command('sleep <id>')
    .description('Put application to sleep (0 compute cost)')
    .action(async (id) => {
      console.log(chalk.blue('😴 Sleep Application\n'));
      
      try {
        await api.checkAuth();
        
        console.log(chalk.yellow(`Putting application to sleep: ${id}`));
        
        const result = await api.callTool('hosting_sleep', { id });
        
        if (result) /* callTool throws on a refused call, so reaching here means the server accepted it */ {
          console.log(chalk.green('✓ Application sleeping'));
          console.log(chalk.gray('No compute cost while sleeping.'));
        } else {
          console.log(chalk.red('✗ Failed to sleep application' + (result.data && result.data.error ? ': ' + result.data.error : '')));
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });

  hosting.command('wake <id>')
    .description('Wake a sleeping application')
    .action(async (id) => {
      console.log(chalk.blue('☀️  Wake Application\n'));
      
      try {
        await api.checkAuth();
        
        console.log(chalk.yellow(`Waking application: ${id}`));
        
        const result = await api.callTool('hosting_wake', { id });
        
        if (result) /* callTool throws on a refused call, so reaching here means the server accepted it */ {
          console.log(chalk.green('✓ Application waking up'));
          console.log(chalk.gray('Application will be available shortly.'));
        } else {
          console.log(chalk.red('✗ Failed to wake application' + (result.data && result.data.error ? ': ' + result.data.error : '')));
        }
      } catch (error) {
        console.log(chalk.red(`Error: ${error.message}`));
        process.exitCode = 1;
      }
    });
}

module.exports = hostingCommand;