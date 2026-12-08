// The next-steps block that ends `mobiscroll config` (helperMessages.nextSteps): the same for everyone, with what was
// done, what's left (only when something is), how to use a component, the docs and the examples.
// Run: node tests/integration/test-next-steps.js

const assert = require('assert');
const helperMessages = require('../../src/helperMessages.js');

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

/** The block's text, without colors. */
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

const line = (out, label) => (out.split('\n').find((l) => l.trim().startsWith(label)) || '').trim();

test('React, licensed, stylesheet added: all set, no "Left"', () => {
  const out = block({ framework: 'react', version: '6.3.0', useTrial: false, stylesheet: { status: 'added', file: 'src/main.jsx' } });
  assert.ok(out.includes('NEXT STEPS - Mobiscroll UI is set up.'), out);
  assert.strictEqual(line(out, 'Done:'), 'Done:     installed @mobiscroll/react@6.3.0 (licensed) · stylesheet added to src/main.jsx');
  assert.ok(!out.includes('Left:'), out);
  assert.ok(line(out, 'Use it:').includes("import { Eventcalendar } from '@mobiscroll/react';"), out);
  assert.ok(out.includes('https://mobiscroll.com/docs/react'), out);
  assert.ok(out.includes('https://demo.mobiscroll.com/llms.txt'), out);
  assert.ok(out.includes('https://demo.mobiscroll.com/react/eventcalendar/'), out);
});

test('Vue, trial active, stylesheet already there', () => {
  const out = block({ framework: 'vue', version: '6.3.0', useTrial: true, trial: 'active', stylesheet: { status: 'present', file: 'src/App.vue' } });
  assert.strictEqual(line(out, 'Done:'), 'Done:     installed @mobiscroll/vue@6.3.0 (trial) · stylesheet already in src/App.vue');
  assert.ok(!out.includes('Left:'), out);
  assert.ok(line(out, 'Use it:').includes("import { MbscEventcalendar } from '@mobiscroll/vue';"), out);
});

test('stylesheet left + trial not started: both under "Left", no "set up" line', () => {
  const out = block({
    framework: 'react',
    version: '6.3.0',
    useTrial: true,
    trial: 'none',
    stylesheet: { status: 'manual', line: "import '@mobiscroll/react/dist/css/mobiscroll.min.css';" },
  });
  assert.ok(!out.includes('Mobiscroll UI is set up'), out);
  assert.strictEqual(line(out, 'Left:'), "Left:     add the stylesheet once: import '@mobiscroll/react/dist/css/mobiscroll.min.css';");
  assert.ok(out.includes('start the free trial (same account): https://mobiscroll.com/accounttrialstarter'), out);
  assert.strictEqual(line(out, 'Done:'), 'Done:     installed @mobiscroll/react@6.3.0 (trial)');
});

test('trial ended: how to extend it', () => {
  const out = block({ framework: 'angular', version: '6.3.0', useTrial: true, trial: 'expired' });
  assert.ok(line(out, 'Left:').includes('the free trial has ended: write to support@mobiscroll.com to extend it'), out);
});

test('a licensed install never mentions the trial', () => {
  const out = block({ framework: 'react', version: '6.3.0', useTrial: false, trial: 'none', stylesheet: { status: 'added', file: 'src/main.jsx' } });
  assert.ok(!/trial/.test(out), out);
});

test('Angular: "configured the project", the MbscModule line', () => {
  const out = block({ framework: 'angular', version: '6.3.0', useTrial: false });
  assert.strictEqual(line(out, 'Done:'), 'Done:     installed @mobiscroll/angular@6.3.0 (licensed) · configured the project');
  assert.ok(line(out, 'Use it:').includes("import { MbscModule } from '@mobiscroll/angular';"), out);
});

test("Angular's manual setup: left to do, not \"configured\"", () => {
  const out = block({ framework: 'angular', version: '6.3.0', useTrial: false, manualSetup: true });
  assert.ok(!out.includes('configured the project'), out);
  assert.ok(line(out, 'Left:').includes('add the Mobiscroll module and the stylesheet by hand, as shown above'), out);
});

test('jQuery: the import and the <link> line, no "Use it" (the docs cover it)', () => {
  const out = block({
    framework: 'jquery',
    version: '6.3.0',
    useTrial: false,
    stylesheet: {
      status: 'manual',
      line: "import '@mobiscroll/jquery/dist/css/mobiscroll.min.css';",
      link: '<link rel="stylesheet" href="node_modules/@mobiscroll/jquery/dist/css/mobiscroll.min.css">',
    },
  });
  assert.ok(out.includes('(without a bundler: <link rel="stylesheet" href="node_modules/@mobiscroll/jquery/dist/css/mobiscroll.min.css">)'), out);
  assert.ok(!out.includes('Use it:'), out);
  assert.ok(out.includes('https://mobiscroll.com/docs/jquery'), out);
});

test('--no-npm and lite', () => {
  assert.ok(block({ framework: 'react', isNpmSource: false }).includes('configured the downloaded Mobiscroll package'));
  const lite = block({ framework: 'react', isLite: true, stylesheet: { status: 'added', file: 'src/main.jsx' } });
  assert.ok(line(lite, 'Done:').startsWith('Done:     installed @mobiscroll/react-lite ·'), lite);
  assert.ok(line(lite, 'Use it:').includes("from '@mobiscroll/react-lite'"), lite);
});

test('AI setup done: its files in "Done"', () => {
  const out = block({ framework: 'react', version: '6.3.0', stylesheet: { status: 'added', file: 'src/main.jsx' }, aiSetup: { written: ['.mcp.json', 'AGENTS.md'], present: [], manual: [] } });
  assert.ok(line(out, 'Done:').endsWith('· AI setup: .mcp.json, AGENTS.md'), out);
  assert.ok(!out.includes('skipped'), 'no "skipped" row when it ran: ' + out);
});

test('AI setup with a file to do by hand: under "Left"', () => {
  const out = block({ framework: 'vue', stylesheet: { status: 'added', file: 'src/main.js' }, aiSetup: { written: ['AGENTS.md'], present: [], manual: [{ file: '.vscode/mcp.json' }] } });
  assert.ok(line(out, 'Left:').includes('add the Mobiscroll MCP server to .vscode/mcp.json by hand'), out);
});

test('AI setup skipped (--skip-ai-setup, or No): how to add it later; in CI: nothing', () => {
  for (const skipped of ['flag', 'declined']) {
    const out = block({ framework: 'react', aiSetup: { skipped } });
    assert.ok(line(out, 'AI setup:').includes('run mobiscroll ai-setup any time'), out);
  }
  assert.ok(!block({ framework: 'react', aiSetup: { skipped: 'ci' } }).includes('ai-setup'));
});

test('trial: starting in the approval\'s tab, or a team npm user: their own Left row (agent_operations/0090)', () => {
  const starting = block({ framework: 'react', version: '6.3.0', useTrial: true, trial: 'none', trialStarting: true });
  assert.ok(line(starting, 'Left:').includes('your free trial starts in the browser tab the approval opened'), starting);
  assert.ok(!starting.includes('start the free trial (same account)'), starting);
  const active = block({ framework: 'react', version: '6.3.0', useTrial: true, trial: 'active', trialStarting: true });
  assert.ok(!active.includes('Left:'), active);
  const team = block({ framework: 'jquery', version: '6.3.0', useTrial: true, trial: 'none', npmUser: true });
  assert.ok(line(team, 'Left:').includes('sign in as yourself (a team npm user has no trial): mobiscroll login, choose Myself'), team);
  assert.ok(!team.includes('accounttrialstarter'), team);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
