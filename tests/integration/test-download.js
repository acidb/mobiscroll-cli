// Mobiscroll from a download (C4): `mobiscroll config` finds the downloaded files (or the local package --no-npm made),
// installs nothing from npm, and still runs the AI setup and the next-steps block. Temp projects, real files.
// Run: node tests/integration/test-download.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const utils = require('../../src/utils.js');
const helperMessages = require('../../src/helperMessages.js');

const cli = path.resolve(__dirname, '../../mobiscroll.js');
let passed = 0;
let failed = 0;
const tempDirs = [];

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

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbsc-dl-'));
  tempDirs.push(dir);
  Object.keys(files || {}).forEach((file) => {
    const full = path.join(dir, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, files[file]);
  });
  return { dir, has: (file) => fs.existsSync(path.join(dir, file)) };
}

const find = (p, packageJson) => utils.findDownloadedMobiscroll(p.dir, packageJson || {});

// ---- Finding the download

test('src/lib/mobiscroll/js (the --no-npm and React / Vue download layout)', () => {
  const p = project({ 'src/lib/mobiscroll/js/mobiscroll.react.min.js': '', 'src/lib/mobiscroll/css/mobiscroll.react.min.css': '' });
  assert.strictEqual(find(p), 'src/lib/mobiscroll/js/mobiscroll.react.min.js');
});

test('Angular: src/lib/mobiscroll', () => {
  const p = project({ 'src/lib/mobiscroll/js/mobiscroll.angular.min.js': '' });
  assert.strictEqual(find(p), 'src/lib/mobiscroll/js/mobiscroll.angular.min.js');
});

test('a plain JavaScript / jQuery site: js/ or public/js/', () => {
  assert.strictEqual(find(project({ 'js/mobiscroll.jquery.min.js': '' })), 'js/mobiscroll.jquery.min.js');
  assert.strictEqual(find(project({ 'public/js/mobiscroll.javascript.min.js': '' })), 'public/js/mobiscroll.javascript.min.js');
});

test('the local package --no-npm made (package.json file: dependency)', () => {
  const p = project({});
  const pkg = { dependencies: { '@mobiscroll/react': 'file:./src/lib/mobiscroll-package/mobiscroll-react-5.30.0.tgz' } };
  assert.strictEqual(find(p, pkg), 'package.json (@mobiscroll/react: file:./src/lib/mobiscroll-package/mobiscroll-react-5.30.0.tgz)');
});

test('not a download: the npm package in node_modules, a build folder, a CSS file alone, other mobiscroll.* names', () => {
  const p = project({
    'node_modules/@mobiscroll/react/dist/js/mobiscroll.react.min.js': '',
    'dist/js/mobiscroll.react.min.js': '',
    'www/mobiscroll.angular.min.js': '',
    'src/theme/mobiscroll.angular.min.css': '',
    'mobiscroll.config.js': '',
  });
  assert.strictEqual(find(p, { dependencies: { '@mobiscroll/react': '^6.3.0' } }), null);
});

// ---- The next steps

function block(info) {
  const log = console.log;
  let out = '';
  console.log = (...args) => {
    out += args.join(' ') + '\n';
  };
  try {
    helperMessages.nextSteps(Object.assign({ isNpmSource: true }, info));
  } finally {
    console.log = log;
  }
  // eslint-disable-next-line no-control-regex
  return out.replace(/\u001b\[[0-9;]*m/g, '');
}

test('next steps: what was found, nothing installed, the two ways on, no "Use it"', () => {
  const out = block({ framework: 'react', download: 'src/lib/mobiscroll/js/mobiscroll.react.min.js', aiSetup: { written: ['AGENTS.md'], present: [], manual: [] } });
  assert.ok(out.includes('Done:     found Mobiscroll from a download (src/lib/mobiscroll/js/mobiscroll.react.min.js), installed nothing from npm · AI setup: AGENTS.md'), out);
  assert.ok(out.includes('Left:     to switch to npm: remove the downloaded Mobiscroll files, then run mobiscroll config react again'), out);
  assert.ok(out.includes('to keep the download as a local package: mobiscroll config react --no-npm'), out);
  assert.ok(!out.includes('installed @mobiscroll') && !out.includes('configured the project') && !out.includes('Use it:'), out);
  assert.ok(!out.includes('Mobiscroll UI is set up'), out);
});

test('next steps for the --no-npm package: no "--no-npm" advice (it is already one)', () => {
  const out = block({ framework: 'vue', download: 'package.json (@mobiscroll/vue: file:./x.tgz)' });
  assert.ok(!out.includes('--no-npm'), out);
});

// ---- The real CLI (no sign-in, no install: it stops before both; npm offline for the update check)

function config(p, args) {
  const env = Object.assign({}, process.env, { CI: '', CLAUDECODE: '', npm_config_offline: 'true' });
  return execFileSync(process.execPath, [cli, 'config'].concat(args), { cwd: p.dir, encoding: 'utf8', env, stdio: 'pipe' });
}

test('mobiscroll config react --yes with a download: says so, exit 0, no npm package, AI setup and next steps', () => {
  const p = project({ 'package.json': JSON.stringify({ name: 't', dependencies: { react: '^19.0.0' } }), 'src/lib/mobiscroll/js/mobiscroll.react.min.js': '' });
  const out = config(p, ['react', '--yes']);
  assert.ok(out.includes('Mobiscroll is already in this project from a download: src/lib/mobiscroll/js/mobiscroll.react.min.js'), out);
  assert.ok(!/sign in|sign-in link/i.test(out), 'no sign-in: ' + out);
  assert.ok(out.includes('NEXT STEPS') && out.includes('installed nothing from npm'), out);
  assert.ok(p.has('AGENTS.md'), 'the AI setup ran');
  assert.ok(!p.has('node_modules') && !p.has('.npmrc'), 'nothing installed, no token written');
  assert.ok(!JSON.parse(fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8')).dependencies['@mobiscroll/react']);
});

test('--skip-ai-setup still holds with a download', () => {
  const p = project({ 'package.json': JSON.stringify({ name: 't', dependencies: { vue: '^3.5.0' } }), 'js/mobiscroll.vue.min.js': '' });
  const out = config(p, ['vue', '--yes', '--skip-ai-setup']);
  assert.ok(out.includes('installed nothing from npm'), out);
  assert.ok(!p.has('AGENTS.md'));
});

tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
