#!/usr/bin/env node

/**
 * GenofX CLI - Command Line Interface
 * 
 * Usage: genofx <command> [options]
 * 
 * Authenticates with MCP token and provides AWS CLI-like interface
 * to GenofX services.
 */

const { program } = require('commander');
const chalk = require('chalk');
const packageJson = require('../package.json');

// Initialize commander
program
  .name('genofx')
  .description('GenofX Command Line Interface')
  .version(packageJson.version)
  .option('--debug', 'enable debug output')
  .option('--profile <name>', 'use specific profile from config', 'default');

// Load commands
require('../src/commands/auth')(program);
require('../src/commands/functions')(program);
require('../src/commands/pages')(program);
require('../src/commands/hosting')(program);
require('../src/commands/mcp')(program);
require('../src/commands/update')(program);
require('../src/commands/update').notifyIfOutdated();

// Global error handler
program.configureOutput({
  outputError: (str, write) => write(chalk.red(`Error: ${str}`))
});

// Parse arguments
program.parseAsync(process.argv).catch((error) => {
  console.error(chalk.red(`Fatal error: ${error.message}`));
  if (program.opts().debug) {
    console.error(error.stack);
  }
  process.exit(1);
});

// Show help if no arguments
if (!process.argv.slice(2).length) {
  program.outputHelp();
}