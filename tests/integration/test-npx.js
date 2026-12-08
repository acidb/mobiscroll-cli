// The CLI run by npx (`npx @mobiscroll/cli@latest config <type>`, no global install): the commands it prints name the
// npx form (there is no `mobiscroll` command then), and its update check never installs the CLI globally.
// The last test packs the CLI and runs it through the real npx; it needs the public npm registry and is skipped
// without it (and on Windows, where the fake npm below is a shell script).
// Run: node tests/integration/test-npx.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

const utils = require('../../src/utils.js');
const support = require('../../src/frameworkSupport.js');
const helperMessages = require('../../src/helperMessages.js');

const root = path.resolve(__dirname, '../..');
const NPX = 'npx @mobiscroll/cli@latest';

let passed = 0;
let failed = 0;
let skipped = 0;
const tempDirs = [];

function test(name, fn) {
  try {
    const result = fn();
    if (result === 'skip') {
      skipped++;
      console.log('  skip ' + name);
      return;
    }
    passed++;
    console.log('  ok   ' + name);
  } catch (err) {
    failed++;
    console.log('  FAIL ' + name + '\n       ' + err.message);
  }
}

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbsc-npx-'));
  tempDirs.push(dir);
  return dir;
}

// eslint-disable-next-line no-control-regex
const plain = (s) => s.replace(/\u001b\[[0-9;]*m/g, '');

function nextStepsText(info) {
  const log = console.log;
  let out = '';
  console.log = (...args) => (out += args.join(' ') + '\n');
  try {
    helperMessages.nextSteps(Object.assign({ isNpmSource: true }, info));
  } finally {
    console.log = log;
  }
  return plain(out);
}

/** A copy of the CLI where npx keeps it (a `_npx` folder), and a fake npm that reports a newer CLI and logs its calls. */
function npxSetup() {
  const dir = tempDir();
  const cli = path.join(dir, '_npx', 'ab12cd34', 'node_modules', '@mobiscroll', 'cli');
  fs.mkdirSync(cli, { recursive: true });
  fs.copyFileSync(path.join(root, 'mobiscroll.js'), path.join(cli, 'mobiscroll.js'));
  fs.copyFileSync(path.join(root, 'package.json'), path.join(cli, 'package.json'));
  fs.cpSync(path.join(root, 'src'), path.join(cli, 'src'), { recursive: true });
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(cli, 'node_modules'), 'dir');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\necho "$@" >> "$FAKE_NPM_LOG"\ncase "$1" in show) echo 9.9.9;; esac\n', { mode: 0o755 });
  const project = path.join(dir, 'project');
  fs.mkdirSync(project);
  return { cli: path.join(cli, 'mobiscroll.js'), bin, project, log: path.join(dir, 'npm.log') };
}

function runCli(setup, cliFile, args) {
  const env = Object.assign({}, process.env, {
    CI: '',
    CLAUDECODE: '',
    FAKE_NPM_LOG: setup.log,
    PATH: setup.bin + path.delimiter + process.env.PATH,
  });
  return plain(execFileSync(process.execPath, [cliFile].concat(args), { cwd: setup.project, encoding: 'utf8', env, stdio: 'pipe' }));
}

// ---- how the CLI is run

test('cliCommand: npx\'s cache (macOS/Linux and Windows paths) -> the npx form; anything else -> mobiscroll', () => {
  assert.strictEqual(utils.cliCommand('/Users/x/.npm/_npx/49b83fbd9a579765/node_modules/@mobiscroll/cli/src'), NPX);
  assert.strictEqual(utils.cliCommand('C:\\Users\\x\\AppData\\Local\\npm-cache\\_npx\\49b8\\node_modules\\@mobiscroll\\cli\\src'), NPX);
  assert.strictEqual(utils.cliCommand('/usr/local/lib/node_modules/@mobiscroll/cli/src'), 'mobiscroll');
  assert.strictEqual(utils.cliCommand('/home/x/my_npx_tools/cli/src'), 'mobiscroll');
  assert.strictEqual(utils.cliCommand(), 'mobiscroll'); // this repo
});

// ---- the commands in the output

test('C5: the Mobiscroll 5 hint names the npx form under npx, mobiscroll otherwise', () => {
  const npx = support.checkSupport('react', '6.3.0', { framework: '16.8.0' }, 'react', NPX);
  assert.ok(npx.warning.endsWith(`${NPX} config react --version 5`), npx.warning);
  assert.ok(npx.left.endsWith(`or use Mobiscroll 5: ${NPX} config react --version 5`), npx.left);
  const plainRun = support.checkSupport('angular', '6.3.0', { framework: '8.2.0', typescript: '3.5.0' }, 'ionic');
  assert.ok(plainRun.left.endsWith('mobiscroll config ionic --version 5'), plainRun.left);
});

test('Next steps: the download rows (C4) and the skipped AI setup row name the npx form under npx', () => {
  const out = nextStepsText({ framework: 'react', download: 'src/lib/mobiscroll/js/mobiscroll.react.min.js', cliCommand: NPX });
  assert.ok(out.includes(`then run ${NPX} config react again`), out);
  assert.ok(out.includes(`as a local package: ${NPX} config react --no-npm`), out);
  const skipped = nextStepsText({ framework: 'vue', version: '6.3.0', aiSetup: { skipped: 'flag' }, cliCommand: NPX });
  assert.ok(skipped.includes(`run ${NPX} ai-setup any time`), skipped);
  const installed = nextStepsText({ framework: 'vue', version: '6.3.0', aiSetup: { skipped: 'flag' } });
  assert.ok(installed.includes('run mobiscroll ai-setup any time'), installed);
});

test('config passes cliCommand to the next steps, and the sign-in messages use it', () => {
  const main = fs.readFileSync(path.join(root, 'mobiscroll.js'), 'utf8');
  assert.ok(/nextSteps\(\{[\s\S]*?cliCommand: utils\.cliCommand\(\)[\s\S]*?\}\)/.test(main), 'finishConfig passes cliCommand');
  const src = fs.readFileSync(path.join(root, 'src', 'utils.js'), 'utf8');
  assert.ok(!/'mobiscroll login/.test(src), 'utils.js prints mobiscroll login literally');
  assert.ok(src.includes("cliCommand() + ' login --password'"), src);
});

test('mobiscroll --help names the npx form', () => {
  const out = plain(execFileSync(process.execPath, [path.join(root, 'mobiscroll.js'), '--help'], { encoding: 'utf8' }));
  assert.ok(out.includes(`Without installing the CLI: ${NPX} config react`), out);
});

// ---- the update check (real runs, a fake npm reporting a newer CLI)

test('under npx, an older cached CLI: says to use @latest, never installs globally', () => {
  if (process.platform === 'win32') return 'skip';
  const setup = npxSetup();
  const out = runCli(setup, setup.cli, ['config', 'react']);
  assert.ok(out.includes(`from npx's cache; the newest is 9.9.9. To use it, run the command with ${NPX}.`), out);
  assert.ok(!out.includes('npm install -g'), out);
  assert.ok(!fs.readFileSync(setup.log, 'utf8').includes('install'), 'npm install was run');
  const noType = runCli(setup, setup.cli, ['config']);
  assert.ok(noType.includes(`run the ${NPX} config --help command`), noType);
});

test('installed globally: the update check is as before (npm install -g)', () => {
  if (process.platform === 'win32') return 'skip';
  const setup = npxSetup();
  const out = runCli(setup, path.join(root, 'mobiscroll.js'), ['config', 'react']);
  assert.ok(out.includes('To install it, run npm install -g @mobiscroll/cli@latest'), out);
  assert.ok(!out.includes("npx's cache"), out);
});

// ---- the real npx

test('the packed CLI through the real npx: --version, and the npx form in its output', () => {
  try {
    execSync('npm view @mobiscroll/cli version --registry=https://registry.npmjs.org/', { stdio: 'pipe', timeout: 30000 });
  } catch (e) {
    return 'skip'; // no network
  }
  const dir = tempDir();
  const tgz = execSync(`npm pack --silent --pack-destination "${dir}"`, { cwd: root, encoding: 'utf8' }).trim().split('\n').pop();
  const project = path.join(dir, 'project');
  fs.mkdirSync(project);
  // an empty npm cache: npx installs the package (and its dependencies) into its own _npx folder there
  const env = Object.assign({}, process.env, { npm_config_cache: path.join(dir, 'cache'), CI: '' });
  const npx = (args) =>
    plain(
      execSync(`npx --yes --package="${path.join(dir, tgz)}" mobiscroll ${args}`, {
        cwd: project,
        encoding: 'utf8',
        env,
        stdio: 'pipe',
        timeout: 240000,
      }),
    );
  assert.strictEqual(npx('--version').trim(), require('../../package.json').version);
  const out = npx('config');
  assert.ok(out.includes(`run the ${NPX} config --help command`), out);
});

tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
console.log(`\n${passed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(failed ? 1 : 0);
