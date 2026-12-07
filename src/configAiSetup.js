// The AI setup (`mobiscroll ai-setup`, also the last step of `mobiscroll config`): tells the project's AI coding
// agents where the Mobiscroll answers are. The same two steps the website's AI setup prompt has the agent do by hand:
//
// 1. The Mobiscroll MCP server, in the project config of the editors found in the project, with the snippets of the
//    docs (mobiscroll.com/docs/tooling/agents): Claude Code `.mcp.json`, Cursor `.cursor/mcp.json` (no "type": Cursor
//    rejects it), VS Code / Copilot `.vscode/mcp.json` ("servers", not "mcpServers"). An editor counts as found by its
//    folder or file in the project (Claude Code also by CLAUDECODE=1, which it sets for the commands it runs).
//    Only project files: never a global or user config. Codex and Claude Code also get the server with the plugin.
// 2. A note in AGENTS.md (created if missing) and in CLAUDE.md when there is one, between markers, so a later run
//    updates it in place. A CLAUDE.md that only imports AGENTS.md (@AGENTS.md) is left alone.
//
// Nothing here stops `config`: a file that can't be read or written is skipped, and the snippet is printed instead.
// Only the project in currDir is read and written (never the monorepo root).

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const utils = require('./utils.js');

const MCP_URL = 'https://mcp.mobiscroll.com/';
const LLMS_URL = 'https://mobiscroll.com/llms.txt';
const AGENTS_DOCS_URL = 'https://mobiscroll.com/docs/tooling/agents/ui';
const NOTE_START = '<!-- mobiscroll:start -->';
const NOTE_END = '<!-- mobiscroll:end -->';

const FRAMEWORK_NAMES = {
  angular: 'Angular',
  react: 'React',
  vue: 'Vue',
  javascript: 'JavaScript',
  jquery: 'jQuery',
};

const EDITORS = [
  {
    name: 'Claude Code',
    file: '.mcp.json',
    found: (dir, env) => exists(dir, '.claude') || exists(dir, 'CLAUDE.md') || exists(dir, '.mcp.json') || env.CLAUDECODE === '1',
    root: 'mcpServers',
    entry: { type: 'http', url: MCP_URL },
  },
  {
    name: 'Cursor',
    file: '.cursor/mcp.json',
    found: (dir) => exists(dir, '.cursor'),
    root: 'mcpServers',
    entry: { url: MCP_URL },
  },
  {
    name: 'VS Code',
    file: '.vscode/mcp.json',
    found: (dir) => exists(dir, '.vscode'),
    root: 'servers',
    entry: { type: 'http', url: MCP_URL },
  },
];

function exists(dir, name) {
  return fs.existsSync(path.join(dir, name));
}

function snippet(editor) {
  return JSON.stringify({ [editor.root]: { mobiscroll: editor.entry } }, null, 2);
}

/**
 * The framework of a project for the note: an @mobiscroll package first, then the framework itself; null if unknown.
 */
function detectFramework(packageJson) {
  const deps = Object.assign({}, packageJson && packageJson.devDependencies, packageJson && packageJson.dependencies);
  for (const fw of Object.keys(FRAMEWORK_NAMES)) {
    if (Object.keys(deps).some((name) => name === '@mobiscroll/' + fw || name.indexOf('@mobiscroll/' + fw + '-') === 0)) {
      return fw;
    }
  }
  if (deps['@ionic/react'] || deps.react) {
    return 'react';
  }
  if (deps['@ionic/vue'] || deps.vue) {
    return 'vue';
  }
  if (deps['@angular/core']) {
    return 'angular';
  }
  if (deps.jquery) {
    return 'jquery';
  }
  return null;
}

/**
 * Adds the mobiscroll server to one editor's project config, keeping everything else in it.
 * @returns {{ status: 'added' | 'present' | 'manual', file: string, snippet?: string, reason?: string }}
 */
function addMcpServer(currDir, editor) {
  const location = path.join(currDir, editor.file);
  let config = {};
  let indent = '  ';
  let eol = '\n';
  try {
    if (fs.existsSync(location)) {
      const text = fs.readFileSync(location, 'utf8');
      if (text.trim()) {
        // a file with comments (VS Code allows them) or broken JSON is not ours to rewrite
        config = JSON.parse(text);
        if (!config || typeof config !== 'object' || Array.isArray(config)) {
          throw new Error('not a JSON object');
        }
      }
      const indentMatch = /^([ \t]+)"/m.exec(text);
      indent = indentMatch ? indentMatch[1] : indent;
      eol = text.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
    }
  } catch (err) {
    return { status: 'manual', file: editor.file, snippet: snippet(editor), reason: "it isn't plain JSON (comments?)" };
  }

  const servers = config[editor.root];
  if (servers && typeof servers === 'object' && servers.mobiscroll) {
    return { status: 'present', file: editor.file };
  }
  config[editor.root] = Object.assign({}, servers && typeof servers === 'object' ? servers : {}, { mobiscroll: editor.entry });

  try {
    fs.mkdirSync(path.dirname(location), { recursive: true });
    fs.writeFileSync(location, JSON.stringify(config, null, indent).split('\n').join(eol) + eol);
  } catch (err) {
    return { status: 'manual', file: editor.file, snippet: snippet(editor), reason: err.message };
  }
  return { status: 'added', file: editor.file };
}

/** The note, between the markers. */
function noteText(framework, eol) {
  const name = FRAMEWORK_NAMES[framework] ? 'Mobiscroll UI for ' + FRAMEWORK_NAMES[framework] : 'Mobiscroll UI';
  return [
    NOTE_START,
    '## Mobiscroll UI',
    '',
    `This project uses ${name}. Read ${LLMS_URL} before working with it, and use the Mobiscroll MCP server (${MCP_URL}) for API questions. Skills and editor setup: ${AGENTS_DOCS_URL}`,
    NOTE_END,
  ].join(eol);
}

/**
 * Adds (or updates) the note in AGENTS.md / CLAUDE.md. create: make the file when it's missing.
 * @returns {{ status: 'added' | 'updated' | 'present' | 'skipped' | 'manual', file: string, reason?: string }}
 */
function addNote(currDir, file, framework, create) {
  const location = path.join(currDir, file);
  try {
    if (!fs.existsSync(location)) {
      if (!create) {
        return { status: 'skipped', file };
      }
      fs.writeFileSync(location, noteText(framework, '\n') + '\n');
      return { status: 'added', file };
    }
    const text = fs.readFileSync(location, 'utf8');
    const eol = text.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
    if (file === 'CLAUDE.md' && /^\s*@(\.\/)?AGENTS\.md\s*$/m.test(text)) {
      // Claude Code reads AGENTS.md through the import: a second note would only repeat it
      return { status: 'skipped', file, reason: 'it imports AGENTS.md' };
    }
    const note = noteText(framework, eol);
    const start = text.indexOf(NOTE_START);
    const end = text.indexOf(NOTE_END);
    if (start !== -1 && end > start) {
      const current = text.slice(start, end + NOTE_END.length);
      if (current === note) {
        return { status: 'present', file };
      }
      fs.writeFileSync(location, text.slice(0, start) + note + text.slice(end + NOTE_END.length));
      return { status: 'updated', file };
    }
    const separator = text.length === 0 ? '' : text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
    fs.writeFileSync(location, text + separator + note + eol);
    return { status: 'added', file };
  } catch (err) {
    return { status: 'manual', file, reason: err.message };
  }
}

/**
 * Runs the AI setup in currDir and prints a line for each file.
 * @param {{ currDir: string, framework?: string, env?: object }} options
 * @returns {{ written: string[], present: string[], manual: Array<{ file: string, snippet?: string }>, noEditor: boolean }}
 */
function runAiSetup(options) {
  const currDir = options.currDir;
  const env = options.env || process.env;
  const framework = options.framework;
  const result = { written: [], present: [], manual: [], noEditor: false };

  function record(r) {
    if (r.status === 'added' || r.status === 'updated') {
      result.written.push(r.file);
      const what = r.file.endsWith('.md') ? 'note' : 'MCP server';
      console.log(`  ${r.status === 'added' ? `Added the Mobiscroll ${what} to` : `Updated the Mobiscroll ${what} in`} ${chalk.grey(r.file)}.`);
    } else if (r.status === 'present') {
      result.present.push(r.file);
      console.log(`  The Mobiscroll ${r.file.endsWith('.md') ? 'note' : 'MCP server'} is already in ${chalk.grey(r.file)}.`);
    } else if (r.status === 'manual') {
      result.manual.push({ file: r.file, snippet: r.snippet });
      utils.printWarning(
        `Couldn't update ${r.file}${r.reason ? ' (' + r.reason + ')' : ''}.` +
          (r.snippet ? ` Add the Mobiscroll MCP server to it by hand:\n${chalk.reset(r.snippet)}` : ''),
      );
    }
  }

  console.log('\n' + chalk.bold('AI setup') + ' (the Mobiscroll MCP server and a note for AI coding agents):');

  const editors = EDITORS.filter((editor) => editor.found(currDir, env));
  editors.forEach((editor) => record(addMcpServer(currDir, editor)));
  if (!editors.length) {
    result.noEditor = true;
    console.log(`  No editor config found (.claude, .cursor, .vscode): the note in AGENTS.md names the MCP server (${MCP_URL}).`);
  }

  record(addNote(currDir, 'AGENTS.md', framework, true));
  const claude = addNote(currDir, 'CLAUDE.md', framework, false);
  if (claude.status !== 'skipped') {
    record(claude);
  }
  return result;
}

/**
 * Why `config` skips the AI setup, or null when it runs: --skip-ai-setup, or CI (a pipeline shouldn't change project
 * files). Asking a person in a terminal is up to the caller.
 */
function skipReason(settings, env) {
  if (settings && settings.skipAiSetup) {
    return 'flag';
  }
  if ((env || process.env).CI) {
    return 'ci';
  }
  return null;
}

/**
 * The AI setup step of `config`: skipped with --skip-ai-setup and in CI; a person in a terminal is asked (Enter: yes);
 * --yes or no terminal: it runs.
 * @param {object} settings the config settings (currDir, framework / projectType, skipAiSetup)
 * @param {{ interactive: boolean, prompt: function, env?: object }} options prompt: inquirer.prompt (passed in for the tests)
 * @returns {Promise<object>} the result of runAiSetup, or { skipped: 'flag' | 'ci' | 'declined' }
 */
function configStep(settings, options) {
  const env = options.env || process.env;
  const skipped = skipReason(settings, env);
  if (skipped) {
    return Promise.resolve({ skipped });
  }
  const run = () => runAiSetup({ currDir: settings.currDir, framework: settings.framework || settings.projectType, env });
  if (!options.interactive) {
    return Promise.resolve(run());
  }
  console.log('');
  return Promise.resolve(
    options.prompt({
      type: 'confirm',
      name: 'aiSetup',
      message:
        'Set up AI coding agents for Mobiscroll? (adds the Mobiscroll MCP server to the editor configs found here, and a note to AGENTS.md)',
      default: true,
    }),
  ).then((answer) => (answer && answer.aiSetup ? run() : { skipped: 'declined' }));
}

module.exports = {
  runAiSetup,
  configStep,
  skipReason,
  detectFramework,
  // exported for the tests
  EDITORS,
  MCP_URL,
  addMcpServer,
  addNote,
  noteText,
};
