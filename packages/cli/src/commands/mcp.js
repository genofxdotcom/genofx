const chalk = require('chalk');
const api = require('../utils/api');

/**
 * `genofx mcp` — a generic pass-through to the full GenofX MCP tool catalog.
 * Every MCP tool (47 and growing) is callable from the CLI with zero new wrapper
 * code: add a tool to the backend's mcpRoutes.js and `genofx mcp call <tool>` works.
 */
function mcpCommand(program) {
  const mcp = program
    .command('mcp')
    .description('Call any GenofX MCP tool directly (full parity with the MCP server)');

  mcp.command('tools')
    .description('List every available MCP tool with its arguments')
    .action(async () => {
      try {
        await api.checkAuth();
        const tools = await api.listTools();
        const list = tools.tools || tools || [];
        console.log(chalk.blue(`⚡ GenofX MCP tools (${list.length})\n`));
        for (const t of list) {
          const req = (t.inputSchema?.required || []).join(', ');
          console.log(`  ${chalk.green(t.name)}  ${chalk.gray(req ? `(${req})` : '')} — ${t.description}`);
        }
      } catch (e) { console.log(chalk.red(`Error: ${e.message}`));
        process.exitCode = 1; }
    });

  mcp.command('call <tool>')
    .description('Call an MCP tool by name')
    .option('--json <json>', 'Arguments as a JSON object string', '{}')
    .action(async (tool, options) => {
      try {
        await api.checkAuth();
        let args = {};
        try { args = JSON.parse(options.json); } catch { throw new Error('--json must be valid JSON (e.g. \'{"id":"..."}\')'); }
        const result = await api.callTool(tool, args);
        if (result && result.isError) {
          console.log(chalk.red(`Error: ${result.content?.[0]?.text || 'tool call failed'}`));
        } else {
          const text = result?.content?.[0]?.text ?? JSON.stringify(result, null, 2);
          console.log(text);
        }
      } catch (e) { console.log(chalk.red(`Error: ${e.message}`));
        process.exitCode = 1; }
    });
}

module.exports = mcpCommand;