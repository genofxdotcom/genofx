const chalk = require('chalk');
const { execSync } = require('child_process');
const packageJson = require('../../package.json');
const https = require('https');

/** Latest published version: the file the install script is published with (genofx.com/cli/version.json). */
function latestVersion() {
  return new Promise((resolve) => {
    const req = https.get('https://genofx.com/cli/version.json', { timeout: 8000 }, (res) => {
      let d = '';
      res.on('data', (c) => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d).version || null); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

/** `genofx update` — re-runs the official installer when a newer version is published. */
function updateCommand(program) {
  const update = program
    .command('update')
    .description('Update the GenofX CLI to the latest version');

  update.action(async () => {
    console.log(chalk.blue('⬆️  GenofX CLI update\n'));
    const latest = await latestVersion();
    if (!latest) { console.log(chalk.yellow('Could not reach the npm registry. Check your network and try again.')); return; }
    if (latest === packageJson.version) { console.log(chalk.green(`✓ Already on the latest version (${packageJson.version})`)); return; }
    console.log(`Current: ${packageJson.version}  →  Latest: ${chalk.green(latest)}`);
    try {
      // the same installer as the first install: no npm package is involved
      execSync('curl -sSL https://genofx.com/cli/install.sh | bash', { stdio: 'inherit', shell: '/bin/bash' });
      console.log(chalk.green(`\n✓ Updated to ${latest}. Run \`genofx --version\` to confirm.`));
    } catch (e) {
      console.log(chalk.red(`Update failed (${e.message}). Run manually: curl -sSL https://genofx.com/cli/install.sh | bash`));
    }
  });
}

/** Startup version check — prints a one-line "update available" hint (non-blocking, silent on failure). */
async function notifyIfOutdated() {
  const latest = await latestVersion();
  if (latest && latest !== packageJson.version) {
    console.log(chalk.yellow(`A new version of the GenofX CLI is available (${latest}). Run \`genofx update\`.`));
  }
}

module.exports = updateCommand;
module.exports.notifyIfOutdated = notifyIfOutdated;