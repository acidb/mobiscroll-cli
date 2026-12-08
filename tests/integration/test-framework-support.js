// The minimum framework versions (src/frameworkSupport.js): one warning when the project is below the minimum of the
// Mobiscroll version installed (5 or 6), with Mobiscroll 5 named when it still supports the project; only minimums.
// Run: node tests/integration/test-framework-support.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const support = require('../../src/frameworkSupport.js');
const helperMessages = require('../../src/helperMessages.js');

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

const check = (fw, mbsc, framework, typescript, type) => support.checkSupport(fw, mbsc, { framework, typescript }, type);

// ---- Mobiscroll 6: React 17, Angular 9 (TypeScript 4), Vue 3, jQuery 1.7

test('v6: at the minimum, or above it (also above the docs\' "up to"): no warning', () => {
  assert.strictEqual(check('react', '6.3.0', '17.0.0'), null);
  assert.strictEqual(check('react', '6.3.0', '20.0.0'), null);
  assert.strictEqual(check('angular', '6.3.0', '9.0.0', '4.0.0'), null);
  assert.strictEqual(check('angular', '6.3.0', '23.0.0', '5.9.0'), null);
  assert.strictEqual(check('vue', '6.3.0', '3.0.0'), null);
  assert.strictEqual(check('jquery', '6.3.0', '1.7.0'), null);
});

test('v6: React 16.8 -> the minimum, and Mobiscroll 5 (it supports 16.2)', () => {
  const r = check('react', '6.3.0', '16.8.0');
  assert.strictEqual(
    r.warning,
    'React 16.8.0 is below the minimum for Mobiscroll 6 (React 17). The components may not work until you upgrade. Mobiscroll 5 supports React 16.2 or newer: mobiscroll config react --version 5',
  );
  assert.strictEqual(r.left, "upgrade React to 17 or newer (it's 16.8.0), or use Mobiscroll 5: mobiscroll config react --version 5");
});

test('v6: React 16.0 -> below Mobiscroll 5 too: no --version 5', () => {
  const r = check('react', '6.3.0', '16.0.0');
  assert.ok(r.warning.includes('(React 17)') && !r.warning.includes('--version 5'), r.warning);
});

test('v6: Angular 8 -> Mobiscroll 5; Angular 3 -> no Mobiscroll 5', () => {
  assert.ok(check('angular', '6.3.0', '8.2.0', '3.5.0').warning.includes('mobiscroll config angular --version 5'));
  assert.ok(!check('angular', '6.3.0', '3.0.0').warning.includes('--version 5'));
});

test('v6: Angular 12 with TypeScript 3.9 -> the TypeScript minimum', () => {
  const r = check('angular', '6.3.0', '12.0.0', '3.9.7');
  assert.ok(r.warning.startsWith('TypeScript 3.9.7 is below the minimum for Mobiscroll 6 (TypeScript 4).'), r.warning);
  assert.ok(r.warning.includes('--version 5'), 'Mobiscroll 5 takes TypeScript 2.2: ' + r.warning);
});

test('v6: React and Vue with TypeScript 3 -> the TypeScript minimum; without TypeScript: none', () => {
  assert.ok(check('react', '6.3.0', '18.2.0', '3.8.0').warning.includes('TypeScript 4'));
  assert.ok(check('vue', '6.3.0', '3.4.0', '3.8.0').warning.includes('TypeScript 4'));
  assert.strictEqual(check('react', '6.3.0', '18.2.0'), null);
});

test('v6: Vue 2 -> the minimum, no Mobiscroll 5 (it needs Vue 3 too)', () => {
  const r = check('vue', '6.3.0', '2.7.0');
  assert.ok(r.warning.startsWith('Vue 2.7.0 is below the minimum for Mobiscroll 6 (Vue 3).') && !r.warning.includes('--version 5'), r.warning);
});

test('v6: jQuery 1.6 -> the minimum', () => {
  assert.ok(check('jquery', '6.3.0', '1.6.4').warning.includes('(jQuery 1.7)'));
});

test('Ionic: the command keeps the type ionic', () => {
  assert.ok(check('angular', '6.3.0', '8.0.0', '3.4.0', 'ionic').warning.includes('mobiscroll config ionic --version 5'));
});

// ---- Mobiscroll 5: React 16.2, Angular 4 (TypeScript 2.2), Vue 3, jQuery 1.7

test('v5: at the minimum: no warning; below it: the v5 minimum, never "--version 5"', () => {
  assert.strictEqual(check('react', '5.35.0', '16.2.0'), null);
  assert.strictEqual(check('angular', '5.35.0', '4.0.0', '2.2.0'), null);
  const r = check('react', '5.35.0', '16.0.0');
  assert.ok(r.warning.startsWith('React 16.0.0 is below the minimum for Mobiscroll 5 (React 16.2).') && !r.warning.includes('--version'), r.warning);
  assert.ok(check('angular', '5.35.0', '7.0.0', '2.1.0').warning.includes('(TypeScript 2.2)'));
  assert.ok(check('vue', '5.35.0', '2.6.0').warning.includes('(Vue 3)'));
});

test('a version that can\'t be determined, JavaScript, an unknown Mobiscroll version: no warning', () => {
  assert.strictEqual(check('react', '6.3.0', null), null);
  assert.strictEqual(check('javascript', '6.3.0', '1.0.0'), null);
  assert.strictEqual(check('react', null, '15.0.0'), null);
  assert.strictEqual(check('react', '4.10.0', '15.0.0'), null);
});

// ---- From the config settings (the project's package.json)

function project(packageJson) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbsc-fw-'));
  tempDirs.push(dir);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(packageJson));
  return dir;
}

test('checkProject: React ^16.8.0 in package.json, Mobiscroll 6.3.0 installed', () => {
  const packageJson = { dependencies: { react: '^16.8.0' }, devDependencies: { typescript: '~4.9.0' } };
  const r = support.checkProject({ projectType: 'react', framework: 'react', currDir: project(packageJson), packageJson, mobiscrollVersion: '6.3.0' });
  assert.ok(r && r.warning.startsWith('React 16.8.0 is below'), JSON.stringify(r));
});

test('checkProject: Ionic Angular 8 checks Angular, with the ionic command', () => {
  const packageJson = { dependencies: { '@angular/core': '8.2.14', '@ionic/angular': '5.0.0' }, devDependencies: { typescript: '3.5.3' } };
  const r = support.checkProject({ projectType: 'ionic', framework: 'angular', currDir: project(packageJson), packageJson, mobiscrollVersion: '6.3.0' });
  assert.ok(r.warning.includes('Angular 8.2.14') && r.warning.includes('mobiscroll config ionic --version 5'), r.warning);
});

test('checkProject: not for --lite, a download, or an unresolvable version (and no second "could not determine" line)', () => {
  const packageJson = { dependencies: { react: 'workspace:*' } };
  const dir = project(packageJson);
  assert.strictEqual(support.checkProject({ projectType: 'react', currDir: dir, packageJson, mobiscrollVersion: '6.3.0', isLite: true }), null);
  assert.strictEqual(support.checkProject({ projectType: 'react', currDir: dir, packageJson, mobiscrollVersion: '6.3.0', download: 'js/x' }), null);
  const log = console.log;
  let out = '';
  console.log = (...a) => (out += a.join(' '));
  try {
    assert.strictEqual(support.checkProject({ projectType: 'react', currDir: dir, packageJson, mobiscrollVersion: '6.3.0' }), null);
  } finally {
    console.log = log;
  }
  assert.strictEqual(out, '', 'quiet');
});

// ---- The next steps

test('next steps: the upgrade under "Left", no "set up" line', () => {
  const log = console.log;
  let out = '';
  console.log = (...a) => (out += a.join(' ') + '\n');
  try {
    helperMessages.nextSteps({ framework: 'react', isNpmSource: true, version: '6.3.0', stylesheet: { status: 'added', file: 'src/main.jsx' }, support: check('react', '6.3.0', '16.8.0') });
  } finally {
    console.log = log;
  }
  // eslint-disable-next-line no-control-regex
  out = out.replace(/\u001b\[[0-9;]*m/g, '');
  assert.ok(out.includes("Left:     upgrade React to 17 or newer (it's 16.8.0), or use Mobiscroll 5: mobiscroll config react --version 5"), out);
  assert.ok(!out.includes('Mobiscroll UI is set up'), out);
});

tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
