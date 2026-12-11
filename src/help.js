// The --help screens. Commander 2 can't print an Examples section or "Usage: mobiscroll <command>", so each
// command's helpInformation() is replaced with these. The option rows come from the options registered on the
// command (flags + description), so a new option shows up in the help without touching this file.
// Only builds strings: no output, no side effects.

const docsUrl = 'https://mobiscroll.com/docs/tooling/cli';
// The commands are registered with optional arguments ([types]) so a missing one gets a friendly message;
// the help shows what they need
const usages = { config: 'config <type>', start: 'start <type> <name>', 'ai-setup': 'ai-setup [type]' };
const agentExample ='# AI agents: show the printed link and code, then rerun';

function rows(list) {
  const width = Math.max(...list.map((r) => r[0].length)) + 3;
  return list.map((r) => '  ' + r[0].padEnd(width) + r[1]).join('\n');
}

function optionRows(cmd, globals) {
  // the descriptions are kept as they were; some end with a newline, which would break the columns
  const list = cmd.options.map((o) => [o.flags, o.description.trim()]);
  if (globals) {
    list.push([globals, 'See mobiscroll --help']);
  }
  list.push(['-h, --help', 'output usage information']);
  return rows(list);
}

function section(title, body) {
  return `${title}:\n${body}\n`;
}

function examples(list) {
  return section('Examples', list.map((e) => '  ' + e).join('\n'));
}

module.exports = {
  main: (program) =>
    [
      'Usage: mobiscroll <command> [options]\n',
      "Installs and configures Mobiscroll UI components. Mobiscroll Connect doesn't use the CLI.\n",
      section(
        'Commands',
        rows(program.commands.map((c) => [usages[c._name] || c._name, c._description.trim()])),
      ),
      section('Options', optionRows(program)),
      examples(['mobiscroll config react', `mobiscroll config react --yes --no-wait   ${agentExample}`]),
      'Without installing the CLI: npx @mobiscroll/cli@latest config react',
      'Run mobiscroll <command> --help for its options.',
      `Learn more: ${docsUrl}\n`,
    ].join('\n'),

  config: (cmd) =>
    [
      'Usage: mobiscroll config <type> [options]\n',
      cmd._description.trim(),
      'Types: angular, ionic, javascript, jquery, react, vue\n',
      section('Options', optionRows(cmd, '-g, -y')),
      examples([
        'mobiscroll config angular --scss',
        'mobiscroll config react --skip-ai-setup   # no MCP server, no AGENTS.md note',
        `mobiscroll config react --yes --no-wait   ${agentExample}`,
      ]),
    ].join('\n'),

  login: (cmd) =>
    [
      'Usage: mobiscroll login [options]\n',
      cmd._description.trim() + '\n',
      section('Options', optionRows(cmd, '-g, -y')),
      examples(['mobiscroll login', `mobiscroll login --yes --no-wait   ${agentExample}`]),
    ].join('\n'),

  aiSetup: (cmd) =>
    [
      'Usage: mobiscroll ai-setup [type] [options]\n',
      cmd._description.trim(),
      'Type: angular, ionic, javascript, jquery, react, vue (optional: detected from package.json)\n',
      section(
        'What it writes',
        rows([
          ['.mcp.json', 'Claude Code: the Mobiscroll MCP server (when .claude, CLAUDE.md or .mcp.json is there)'],
          ['.cursor/mcp.json', 'Cursor: the same (when .cursor is there)'],
          ['.vscode/mcp.json', 'VS Code / GitHub Copilot: the same (when .vscode is there)'],
          ['AGENTS.md', 'A note for AI agents: the docs (llms.txt) and the MCP server; also in CLAUDE.md if there is one'],
        ]),
      ),
      'Other settings in these files are kept; a run again changes nothing. mobiscroll config runs this at its end:',
      'it asks first in a terminal, runs right away with --yes or without a terminal, and is skipped with',
      '--skip-ai-setup or in CI.\n',
      section('Options', optionRows(cmd)),
      examples(['mobiscroll ai-setup', 'mobiscroll ai-setup react']),
    ].join('\n'),

  logout: (cmd) =>
    ['Usage: mobiscroll logout [options]\n', cmd._description.trim() + '\n', section('Options', optionRows(cmd, '-g'))].join('\n'),

  start: (cmd) =>
    [
      'Usage: mobiscroll start <type> <name> [options]\n',
      cmd._description.trim(),
      'Types: angular, react, react-ts, vue, vue-ts, javascript, jquery\n',
      section('Options', optionRows(cmd, '-g, -y')),
      examples([
        'mobiscroll start react my-app',
        '# AI agents: sign in first (show the printed link and code, then rerun), then start',
        'mobiscroll login -g --yes --no-wait',
        'mobiscroll start react my-app --yes',
      ]),
    ].join('\n'),
};
