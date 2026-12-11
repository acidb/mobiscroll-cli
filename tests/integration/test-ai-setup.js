// The AI setup (src/configAiSetup.js, `mobiscroll ai-setup`, the last step of `mobiscroll config`): the Mobiscroll MCP
// server in the project's editor configs and the note in AGENTS.md / CLAUDE.md. Temp projects, real files, no network.
// Run: node tests/integration/test-ai-setup.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ai = require('../../src/configAiSetup.js');

const cli = path.resolve(__dirname, '../../mobiscroll.js');
const URL = 'https://mcp.mobiscroll.com/';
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbsc-ai-'));
  tempDirs.push(dir);
  Object.keys(files || {}).forEach((file) => {
    const full = path.join(dir, file);
    if (file.endsWith('/')) {
      fs.mkdirSync(full, { recursive: true });
      return;
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, files[file]);
  });
  return {
    dir,
    has: (file) => fs.existsSync(path.join(dir, file)),
    read: (file) => fs.readFileSync(path.join(dir, file), 'utf8'),
    json: (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')),
  };
}

/** runAiSetup with console.log captured; env defaults to an empty one (not the test runner's). */
function run(p, framework, env) {
  const log = console.log;
  let out = '';
  console.log = (...args) => {
    out += args.join(' ') + '\n';
  };
  try {
    return { result: ai.runAiSetup({ currDir: p.dir, framework, env: env || {} }), out };
  } finally {
    console.log = log;
  }
}

// ---- The MCP server, per editor (the docs' snippets)

test('Claude Code (.claude): .mcp.json with type http', () => {
  const p = project({ '.claude/': '' });
  const { result } = run(p, 'react');
  assert.deepStrictEqual(p.json('.mcp.json'), { mcpServers: { mobiscroll: { type: 'http', url: URL } } });
  assert.ok(result.written.includes('.mcp.json') && result.written.includes('AGENTS.md'), JSON.stringify(result));
});

test('Claude Code, found by CLAUDECODE=1 alone', () => {
  const p = project({});
  run(p, 'react', { CLAUDECODE: '1' });
  assert.ok(p.has('.mcp.json'));
});

test('Cursor (.cursor): .cursor/mcp.json without "type"', () => {
  const p = project({ '.cursor/': '' });
  run(p, 'vue');
  assert.deepStrictEqual(p.json('.cursor/mcp.json'), { mcpServers: { mobiscroll: { url: URL } } });
  assert.ok(!p.has('.mcp.json') && !p.has('.vscode/mcp.json'));
});

test('VS Code (.vscode): .vscode/mcp.json with "servers"', () => {
  const p = project({ '.vscode/': '' });
  run(p, 'angular');
  assert.deepStrictEqual(p.json('.vscode/mcp.json'), { servers: { mobiscroll: { type: 'http', url: URL } } });
});

test('all three editors at once', () => {
  const p = project({ '.claude/': '', '.cursor/': '', '.vscode/': '' });
  const { result } = run(p, 'react');
  assert.deepStrictEqual(result.written.sort(), ['.cursor/mcp.json', '.mcp.json', '.vscode/mcp.json', 'AGENTS.md'].sort());
});

test('an existing config: other servers and keys kept, its indentation too', () => {
  const before = JSON.stringify({ mcpServers: { other: { command: 'x' } }, extra: true }, null, 4) + '\n';
  const p = project({ '.mcp.json': before });
  run(p, 'react');
  const after = p.read('.mcp.json');
  assert.deepStrictEqual(JSON.parse(after), { mcpServers: { other: { command: 'x' }, mobiscroll: { type: 'http', url: URL } }, extra: true });
  assert.ok(after.includes('\n    "mcpServers"') && after.endsWith('}\n'), after);
});

test('a mobiscroll entry already there: left as it is', () => {
  const before = '{ "servers": { "mobiscroll": { "type": "http", "url": "https://example.test/" } } }';
  const p = project({ '.vscode/mcp.json': before });
  const { result } = run(p, 'react');
  assert.strictEqual(p.read('.vscode/mcp.json'), before);
  assert.ok(result.present.includes('.vscode/mcp.json'));
});

test('a config with comments: not touched, the snippet is printed', () => {
  const before = '{\n  // my servers\n  "servers": {}\n}\n';
  const p = project({ '.vscode/mcp.json': before });
  const { result, out } = run(p, 'react');
  assert.strictEqual(p.read('.vscode/mcp.json'), before);
  assert.strictEqual(result.manual[0].file, '.vscode/mcp.json');
  assert.ok(out.includes('"servers"') && out.includes(URL), out);
});

test('no editor found: only AGENTS.md, no MCP config file', () => {
  const p = project({ 'package.json': '{}' });
  const { result, out } = run(p, 'react');
  assert.ok(result.noEditor);
  assert.deepStrictEqual(result.written, ['AGENTS.md']);
  assert.ok(!p.has('.mcp.json') && !p.has('.cursor') && !p.has('.vscode'));
  assert.ok(out.includes('No editor config found'), out);
});

test('a second run changes nothing', () => {
  const p = project({ '.claude/': '', 'CLAUDE.md': '# Project\n' });
  run(p, 'react');
  const files = ['.mcp.json', 'AGENTS.md', 'CLAUDE.md'].map((f) => p.read(f));
  const { result } = run(p, 'react');
  assert.deepStrictEqual(['.mcp.json', 'AGENTS.md', 'CLAUDE.md'].map((f) => p.read(f)), files);
  assert.deepStrictEqual(result.written, []);
});

// ---- The note

test('AGENTS.md is created with the note', () => {
  const p = project({});
  run(p, 'vue');
  const text = p.read('AGENTS.md');
  assert.ok(text.startsWith('<!-- mobiscroll:start -->\n## Mobiscroll UI\n'), text);
  assert.ok(text.includes('This project uses Mobiscroll UI for Vue. Read https://mobiscroll.com/llms.txt'), text);
  assert.ok(text.includes('the Mobiscroll MCP server (https://mcp.mobiscroll.com/)'), text);
  assert.ok(text.includes('https://mobiscroll.com/docs/tooling/agents/ui'), text);
});

test('an existing AGENTS.md: the note goes at the end, the rest is kept', () => {
  const p = project({ 'AGENTS.md': '# Rules\n\nUse tabs.\n' });
  run(p, 'react');
  assert.ok(p.read('AGENTS.md').startsWith('# Rules\n\nUse tabs.\n\n<!-- mobiscroll:start -->'), p.read('AGENTS.md'));
});

test('another framework later: the note is updated in place, not added twice', () => {
  const p = project({ 'AGENTS.md': '# Rules\n' });
  run(p, 'react');
  const { result } = run(p, 'vue');
  const text = p.read('AGENTS.md');
  assert.strictEqual(text.split('<!-- mobiscroll:start -->').length, 2, text);
  assert.ok(text.includes('Mobiscroll UI for Vue') && !text.includes('Mobiscroll UI for React'), text);
  assert.ok(result.written.includes('AGENTS.md'));
});

test('CLAUDE.md gets the note too, when there is one', () => {
  const p = project({ 'CLAUDE.md': '# Project\n' });
  run(p, 'angular');
  assert.ok(p.read('CLAUDE.md').includes('Mobiscroll UI for Angular'));
});

test('a CLAUDE.md that imports AGENTS.md is left alone', () => {
  const p = project({ 'CLAUDE.md': '@AGENTS.md\n' });
  run(p, 'react');
  assert.strictEqual(p.read('CLAUDE.md'), '@AGENTS.md\n');
  assert.ok(p.read('AGENTS.md').includes('Mobiscroll UI for React'));
});

test('a CRLF AGENTS.md stays CRLF', () => {
  const p = project({ 'AGENTS.md': '# Rules\r\n' });
  run(p, 'react');
  const text = p.read('AGENTS.md');
  assert.ok(!/[^\r]\n/.test(text), JSON.stringify(text));
});

test('an unknown framework: the note says Mobiscroll UI', () => {
  const p = project({});
  run(p, null);
  assert.ok(p.read('AGENTS.md').includes('This project uses Mobiscroll UI. Read'));
});

// ---- When config runs it

test('skipped with --skip-ai-setup and in CI, runs otherwise', () => {
  assert.strictEqual(ai.skipReason({ skipAiSetup: true }, {}), 'flag');
  assert.strictEqual(ai.skipReason({}, { CI: 'true' }), 'ci');
  assert.strictEqual(ai.skipReason({}, {}), null);
});

test('the framework from package.json', () => {
  assert.strictEqual(ai.detectFramework({ dependencies: { '@mobiscroll/react': '6.3.0' } }), 'react');
  assert.strictEqual(ai.detectFramework({ dependencies: { '@mobiscroll/javascript': '6.3.0', vite: '6' } }), 'javascript');
  assert.strictEqual(ai.detectFramework({ dependencies: { '@ionic/vue': '8', vue: '3' } }), 'vue');
  assert.strictEqual(ai.detectFramework({ dependencies: { '@angular/core': '19' } }), 'angular');
  assert.strictEqual(ai.detectFramework({}), null);
});

// ---- The command on its own (the real CLI: it makes no network call)

test('mobiscroll ai-setup: detects the framework, writes the files, never asks', () => {
  const p = project({ 'package.json': JSON.stringify({ dependencies: { vue: '^3.5.0' } }), '.cursor/': '' });
  const out = execFileSync(process.execPath, [cli, 'ai-setup'], { cwd: p.dir, encoding: 'utf8', env: Object.assign({}, process.env, { CI: '' }) });
  assert.ok(p.read('AGENTS.md').includes('Mobiscroll UI for Vue'));
  assert.ok(p.has('.cursor/mcp.json'));
  assert.ok(out.includes('AI setup done'), out);
});

test('mobiscroll ai-setup with an unknown type: a warning, exit code 1, nothing written', () => {
  const p = project({});
  let error;
  try {
    execFileSync(process.execPath, [cli, 'ai-setup', 'reakt'], { cwd: p.dir, encoding: 'utf8', stdio: 'pipe' });
  } catch (err) {
    error = err;
  }
  assert.ok(error && error.status === 1, 'exit code 1');
  assert.ok(String(error.stdout).includes('Unknown type: reakt'), error && error.stdout);
  assert.ok(!p.has('AGENTS.md'));
});

test('Ionic React: the note says React', () => {
  assert.strictEqual(ai.detectFramework({ dependencies: { '@ionic/react': '8', react: '19' } }), 'react');
});

// ---- A file that can't be written: printed instead, config goes on

test('a read-only project: nothing thrown, the MCP snippet printed, the files under "manual"', () => {
  if (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) {
    console.log('       (skipped: read-only folders need a non-root POSIX user)');
    return;
  }
  const p = project({ '.vscode/': '' });
  fs.chmodSync(path.join(p.dir, '.vscode'), 0o555);
  fs.chmodSync(p.dir, 0o555);
  try {
    const { result, out } = run(p, 'react');
    assert.deepStrictEqual(result.written, []);
    assert.deepStrictEqual(result.manual.map((m) => m.file).sort(), ['.vscode/mcp.json', 'AGENTS.md']);
    assert.ok(out.includes('"servers"') && out.includes(URL), out);
  } finally {
    fs.chmodSync(p.dir, 0o755);
    fs.chmodSync(path.join(p.dir, '.vscode'), 0o755);
  }
});

// ---- The step in config (configStep): the flag, CI, the terminal question

const asyncTests = [];
function testAsync(name, fn) {
  asyncTests.push({ name, fn });
}

/** configStep with console.log silenced; prompt records its question and gives the answer. */
function step(p, settings, options) {
  const asked = [];
  const prompt = (question) => {
    asked.push(question);
    return Promise.resolve({ aiSetup: options.answer });
  };
  const log = console.log;
  console.log = () => {};
  return ai
    .configStep(Object.assign({ currDir: p.dir, projectType: 'react' }, settings), { interactive: options.interactive, prompt, env: options.env || {} })
    .then(
      (result) => {
        console.log = log;
        return { result, asked };
      },
      (err) => {
        console.log = log;
        throw err;
      },
    );
}

testAsync('--skip-ai-setup: no question, no files', () => {
  const p = project({ '.claude/': '' });
  return step(p, { skipAiSetup: true }, { interactive: true, answer: true }).then(({ result, asked }) => {
    assert.deepStrictEqual(result, { skipped: 'flag' });
    assert.strictEqual(asked.length, 0);
    assert.ok(!p.has('AGENTS.md') && !p.has('.mcp.json'));
  });
});

testAsync('CI: no question, no files', () => {
  const p = project({});
  return step(p, {}, { interactive: true, answer: true, env: { CI: 'true' } }).then(({ result, asked }) => {
    assert.deepStrictEqual(result, { skipped: 'ci' });
    assert.strictEqual(asked.length, 0);
    assert.ok(!p.has('AGENTS.md'));
  });
});

testAsync('--yes or no terminal: runs without asking', () => {
  const p = project({});
  return step(p, {}, { interactive: false }).then(({ result, asked }) => {
    assert.strictEqual(asked.length, 0);
    assert.deepStrictEqual(result.written, ['AGENTS.md']);
  });
});

testAsync('a terminal: asks once, Enter means yes, then runs', () => {
  const p = project({});
  return step(p, { framework: 'vue' }, { interactive: true, answer: true }).then(({ result, asked }) => {
    assert.strictEqual(asked.length, 1);
    assert.strictEqual(asked[0].type, 'confirm');
    assert.strictEqual(asked[0].default, true);
    assert.deepStrictEqual(result.written, ['AGENTS.md']);
    assert.ok(p.read('AGENTS.md').includes('Mobiscroll UI for Vue'), 'settings.framework wins over projectType');
  });
});

testAsync('a terminal, answered No: skipped, no files', () => {
  const p = project({ '.cursor/': '' });
  return step(p, {}, { interactive: true, answer: false }).then(({ result }) => {
    assert.deepStrictEqual(result, { skipped: 'declined' });
    assert.ok(!p.has('AGENTS.md') && !p.has('.cursor/mcp.json'));
  });
});

// ---- --skip-ai-setup reaches every config path (the full config flow needs a sign-in and an install, so the
// wiring is checked in the source: each settings object built in handleConfig carries the flag)

test('every config settings object in mobiscroll.js carries skipAiSetup', () => {
  const source = fs.readFileSync(cli, 'utf8');
  // only handleConfig's (start's clone flow has its own, and doesn't run the AI setup)
  const handleConfig = source.slice(source.indexOf('function handleConfig('));
  const objects = handleConfig.split('let configObject = {').slice(1).map((rest) => rest.slice(0, rest.indexOf('};')));
  assert.ok(objects.length === 3, 'found ' + objects.length + ' configObject literals');
  objects.forEach((body, i) => assert.ok(/\bskipAiSetup\b/.test(body), 'configObject #' + (i + 1) + ' has no skipAiSetup'));
  assert.ok(/\.option\('--skip-ai-setup'[^\n]*handleSkipAiSetup\)/.test(source), 'the option calls handleSkipAiSetup');
  assert.ok(/configAiSetup\.configStep\(settings/.test(source), 'finishConfig runs configStep');
});

asyncTests
  .reduce(
    (chain, t) =>
      chain.then(() =>
        Promise.resolve()
          .then(t.fn)
          .then(
            () => {
              passed++;
              console.log('  ok   ' + t.name);
            },
            (err) => {
              failed++;
              console.log('  FAIL ' + t.name + '\n       ' + err.message);
            },
          ),
      ),
    Promise.resolve(),
  )
  .then(() => {
    tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  });
