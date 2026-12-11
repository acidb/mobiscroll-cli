// The --help screens: every option of every command is listed, and AI agents find the --yes --no-wait command.
// Runs the real CLI (help exits before any command runs, so nothing is installed or signed in).
// Run: node tests/integration/test-help.js

const { execFileSync } = require('child_process');
const path = require('path');
const assert = require('assert');

const cli = path.resolve(__dirname, '../../mobiscroll.js');
const version = require('../../package.json').version;

function run(args) {
  return execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
}

const screens = {
  '': {
    usage: 'Usage: mobiscroll <command> [options]',
    has: ['config <type>', 'login', 'logout', 'ai-setup [type]', 'start <type> <name>', '-g, --global', '-y, --yes', '-v, -V, --version', '-h, --help'],
    agent: 'mobiscroll config react --yes --no-wait',
  },
  config: {
    usage: 'Usage: mobiscroll config <type> [options]',
    has: [
      '-t, --trial',
      '-i, --lite',
      '-n, --no-npm',
      '--version [version]',
      '--scss',
      '--css',
      '--legacy-peer-deps',
      '--proxy [proxy]',
      '--password',
      '--no-wait',
      '--skip-ai-setup',
      '-g, -y',
      'angular, ionic, javascript, jquery, react, vue',
    ],
    agent: 'mobiscroll config react --yes --no-wait',
  },
  login: {
    usage: 'Usage: mobiscroll login [options]',
    has: ['--password', '--no-wait', '--proxy [proxy]', '-g, -y'],
    agent: 'mobiscroll login --yes --no-wait',
  },
  logout: { usage: 'Usage: mobiscroll logout [options]', has: ['--proxy [proxy]', '-g '] },
  'ai-setup': {
    usage: 'Usage: mobiscroll ai-setup [type] [options]',
    has: ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', 'AGENTS.md', 'CLAUDE.md', '--skip-ai-setup', 'in CI', 'mobiscroll ai-setup react'],
  },
  start: {
    usage: 'Usage: mobiscroll start <type> <name> [options]',
    has: ['-t, --trial', '--password', '--proxy [proxy]', '-g, -y', 'react-ts'],
    agent: 'mobiscroll login -g --yes --no-wait',
  },
};

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok   ' + name);
  } catch (err) {
    failed++;
    console.log('  FAIL ' + name + '\n       ' + err.message);
  }
}

Object.keys(screens).forEach((command) => {
  const screen = screens[command];
  const label = (command ? command + ' ' : '') + '--help';
  const out = run(command ? [command, '--help'] : ['--help']);

  test(label + ': usage line', () => assert.ok(out.startsWith(screen.usage), 'starts with: ' + out.split('\n')[0]));
  screen.has.forEach((text) => test(label + ': lists ' + text.trim(), () => assert.ok(out.includes(text), 'missing: ' + text)));
  if (screen.agent) {
    test(label + ': agent example', () => assert.ok(out.includes(screen.agent), 'missing: ' + screen.agent));
  }
});

test('-help (one dash) shows the main help', () => assert.ok(run(['-help']).startsWith(screens[''].usage)));
test('-v prints the version', () => assert.strictEqual(run(['-v']).trim(), version));
test('-V prints the version', () => assert.strictEqual(run(['-V']).trim(), version));
test('--version prints the version', () => assert.strictEqual(run(['--version']).trim(), version));
test('-y --version prints the version', () => assert.strictEqual(run(['-y', '--version']).trim(), version));

// config has its own --version (the Mobiscroll UI version): the top-level --version must not catch it
test('config --version <x> is still the config option', () =>
  assert.ok(run(['config', '--version', '5.22.3', '--help']).startsWith(screens.config.usage)));
test('logout --version is still an unknown option', () => {
  let result;
  try {
    execFileSync(process.execPath, [cli, 'logout', '--version'], { encoding: 'utf8', stdio: 'pipe' });
  } catch (err) {
    result = err;
  }
  assert.ok(result, 'expected a failure');
  assert.strictEqual(result.status, 1);
  assert.ok(String(result.stderr).includes("unknown option `--version'"), 'stderr: ' + result.stderr);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
