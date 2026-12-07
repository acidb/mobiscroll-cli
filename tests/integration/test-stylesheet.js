// The Mobiscroll stylesheet for React and Vue (src/configStylesheet.js) and the styles line for JavaScript / jQuery.
// Each case builds a small project in a temp folder (real files, no network, no install).
// Run: node tests/integration/test-stylesheet.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const configStylesheet = require('../../src/configStylesheet.js');
const helperMessages = require('../../src/helperMessages.js');

const REACT_CSS = "import '@mobiscroll/react/dist/css/mobiscroll.min.css';";
const VUE_CSS = "import '@mobiscroll/vue/dist/css/mobiscroll.min.css';";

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

/** A project folder: files is { relativePath: content }; deps go to package.json dependencies. */
function project(deps, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbsc-styles-'));
  tempDirs.push(dir);
  const packageJson = { name: 'app', dependencies: deps || {} };
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(packageJson));
  Object.keys(files || {}).forEach((file) => {
    const full = path.join(dir, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, files[file]);
  });
  return { dir, packageJson, read: (file) => fs.readFileSync(path.join(dir, file), 'utf8') };
}

/** Runs fn with console.log captured; returns { result, out }. */
function quiet(fn) {
  const log = console.log;
  let out = '';
  console.log = (...args) => {
    out += args.join(' ') + '\n';
  };
  try {
    return { result: fn(), out };
  } finally {
    console.log = log;
  }
}

function add(p, framework, extra) {
  return quiet(() =>
    configStylesheet.addStylesheet(
      Object.assign({ projectType: framework, currDir: p.dir, packageJson: p.packageJson, isNpmSource: true }, extra),
    ),
  );
}

const viteMain = "import React from 'react'\nimport ReactDOM from 'react-dom/client'\nimport App from './App.jsx'\n\nReactDOM.createRoot(document.getElementById('root')).render(<App />)\n";

// ---- React and Vue: added to the known entry

test('Vite React: added after the last import', () => {
  const p = project({ react: '^19.0.0', vite: '^6.0.0' }, { 'src/main.jsx': viteMain, 'src/App.jsx': 'export default () => null;\n' });
  const { result, out } = add(p, 'react');
  assert.strictEqual(result.status, 'added');
  assert.strictEqual(result.file, 'src/main.jsx');
  assert.ok(p.read('src/main.jsx').includes("import App from './App.jsx'\n" + REACT_CSS + '\n\nReactDOM'), p.read('src/main.jsx'));
  assert.ok(out.includes('Added the Mobiscroll stylesheet to src/main.jsx'), out);
});

test('Vite React: a second run finds it and changes nothing', () => {
  const p = project({ react: '^19.0.0', vite: '^6.0.0' }, { 'src/main.jsx': viteMain });
  add(p, 'react');
  const before = p.read('src/main.jsx');
  const { result, out } = add(p, 'react');
  assert.strictEqual(result.status, 'present');
  assert.strictEqual(p.read('src/main.jsx'), before);
  assert.ok(out.includes('already imported in src/main.jsx'), out);
});

test('Create React App: added to src/index.tsx', () => {
  const p = project({ react: '^18.2.0', 'react-scripts': '5.0.1' }, { 'src/index.tsx': "import React from 'react';\nimport App from './App';\nrender(<App />);\n" });
  assert.strictEqual(add(p, 'react').result.status, 'added');
  assert.ok(p.read('src/index.tsx').includes("import App from './App';\n" + REACT_CSS + '\n'));
});

test('Vue Vite: added to src/main.js', () => {
  const p = project({ vue: '^3.5.0', vite: '^6.0.0' }, { 'src/main.js': "import { createApp } from 'vue'\nimport App from './App.vue'\n\ncreateApp(App).mount('#app')\n" });
  assert.strictEqual(add(p, 'vue').result.status, 'added');
  assert.ok(p.read('src/main.js').includes("import App from './App.vue'\n" + VUE_CSS + '\n'));
});

test('Vue CLI: added to src/main.ts', () => {
  const p = project({ vue: '^3.2.0', '@vue/cli-service': '~5.0.0' }, { 'src/main.ts': "import { createApp } from 'vue';\nimport App from './App.vue';\ncreateApp(App).mount('#app');\n" });
  assert.strictEqual(add(p, 'vue').result.status, 'added');
  assert.ok(p.read('src/main.ts').includes(VUE_CSS));
});

test('Next.js app router: added to app/layout.tsx', () => {
  const p = project({ react: '^19.0.0', next: '15.0.0' }, { 'app/layout.tsx': "import type { Metadata } from 'next';\nimport './globals.css';\n\nexport default function RootLayout({ children }) { return children; }\n" });
  assert.strictEqual(add(p, 'react').result.status, 'added');
  assert.ok(p.read('app/layout.tsx').includes("import './globals.css';\n" + REACT_CSS + '\n'));
});

test('Next.js: app/layout and pages/_app both there -> printed, nothing written', () => {
  const layout = "import './globals.css';\nexport default function L({ children }) { return children; }\n";
  const appFile = "import '../styles.css';\nexport default function App() { return null; }\n";
  const p = project({ react: '^19.0.0', next: '15.0.0' }, { 'app/layout.tsx': layout, 'pages/_app.tsx': appFile });
  const { result, out } = add(p, 'react');
  assert.strictEqual(result.status, 'manual');
  assert.strictEqual(p.read('app/layout.tsx'), layout);
  assert.strictEqual(p.read('pages/_app.tsx'), appFile);
  assert.ok(out.includes('several possible entry files') && out.includes(REACT_CSS), out);
});

test("'use client' stays the first line when the file has no imports", () => {
  const p = project({ react: '^19.0.0', next: '15.0.0' }, { 'app/layout.jsx': "'use client';\nexport default function L({ children }) { return children; }\n" });
  add(p, 'react');
  assert.ok(p.read('app/layout.jsx').startsWith("'use client';\n" + REACT_CSS + '\n'), p.read('app/layout.jsx'));
});

// ---- Nuxt: the css array

test('Nuxt: added to an existing css array', () => {
  const p = project({ nuxt: '^3.13.0' }, { 'nuxt.config.ts': "export default defineNuxtConfig({\n  css: ['~/assets/main.css'],\n})\n" });
  assert.strictEqual(add(p, 'vue').result.status, 'added');
  assert.ok(p.read('nuxt.config.ts').includes("css: ['@mobiscroll/vue/dist/css/mobiscroll.min.css', '~/assets/main.css']"), p.read('nuxt.config.ts'));
});

test('Nuxt: an empty css array', () => {
  const p = project({ nuxt: '^3.13.0' }, { 'nuxt.config.ts': 'export default defineNuxtConfig({\n  css: [],\n})\n' });
  add(p, 'vue');
  assert.ok(p.read('nuxt.config.ts').includes("css: ['@mobiscroll/vue/dist/css/mobiscroll.min.css'],"), p.read('nuxt.config.ts'));
});

test('Nuxt: no css array -> a new one after defineNuxtConfig({', () => {
  const p = project({ nuxt: '^3.13.0' }, { 'nuxt.config.ts': "export default defineNuxtConfig({\n  devtools: { enabled: true },\n})\n" });
  add(p, 'vue');
  assert.ok(p.read('nuxt.config.ts').startsWith("export default defineNuxtConfig({\n  css: ['@mobiscroll/vue/dist/css/mobiscroll.min.css'],\n  devtools"), p.read('nuxt.config.ts'));
});

test('Nuxt: an unusual config -> printed, nothing written', () => {
  const config = 'const config = { ssr: false };\nexport default config;\n';
  const p = project({ nuxt: '^3.13.0' }, { 'nuxt.config.js': config });
  const { result, out } = add(p, 'vue');
  assert.strictEqual(result.status, 'manual');
  assert.strictEqual(p.read('nuxt.config.js'), config);
  assert.ok(out.includes('css array'), out);
});

// ---- Already imported elsewhere: nothing written

test('already imported in src/App.jsx (the demo apps) -> the entry is left alone', () => {
  const p = project({ react: '^19.0.0', vite: '^6.0.0' }, { 'src/main.jsx': viteMain, 'src/App.jsx': REACT_CSS + '\nexport default () => null;\n' });
  const { result } = add(p, 'react');
  assert.strictEqual(result.status, 'present');
  assert.strictEqual(result.file, 'src/App.jsx');
  assert.strictEqual(p.read('src/main.jsx'), viteMain);
});

test("already in App.vue's <style> as @import -> present", () => {
  const main = "import { createApp } from 'vue'\nimport App from './App.vue'\n";
  const p = project({ vue: '^3.5.0', vite: '^6.0.0' }, { 'src/main.js': main, 'src/App.vue': "<template><div/></template>\n<style>\n@import '@mobiscroll/vue/dist/css/mobiscroll.min.css';\n</style>\n" });
  assert.strictEqual(add(p, 'vue').result.status, 'present');
  assert.strictEqual(p.read('src/main.js'), main);
});

test('node_modules and the --no-npm copy in src/lib/mobiscroll-package are not counted', () => {
  const p = project({ react: '^19.0.0', vite: '^6.0.0' }, {
    'src/main.jsx': viteMain,
    'node_modules/x/index.js': REACT_CSS,
    'src/lib/mobiscroll-package/dist/css/mobiscroll.react.scss': "@import 'mobiscroll.react.min.css';",
  });
  assert.strictEqual(add(p, 'react').result.status, 'added');
});

// ---- Printed, nothing written

test('unknown project shape -> printed, nothing written', () => {
  const p = project({ react: '^19.0.0', webpack: '^5.0.0' }, { 'src/main.jsx': viteMain });
  const { result, out } = add(p, 'react');
  assert.strictEqual(result.status, 'manual');
  assert.strictEqual(p.read('src/main.jsx'), viteMain);
  assert.ok(out.includes("couldn't tell which file") && out.includes(REACT_CSS), out);
});

test('Vite with src/main.js and src/main.ts -> printed, nothing written', () => {
  const p = project({ vue: '^3.5.0', vite: '^6.0.0' }, { 'src/main.js': "import a from 'a'\n", 'src/main.ts': "import a from 'a'\n" });
  assert.strictEqual(add(p, 'vue').result.status, 'manual');
  assert.strictEqual(p.read('src/main.js'), "import a from 'a'\n");
});

test('Vite without an entry file -> printed', () => {
  const p = project({ react: '^19.0.0', vite: '^6.0.0' }, { 'src/App.jsx': 'export default () => null;\n' });
  const { result, out } = add(p, 'react');
  assert.strictEqual(result.status, 'manual');
  assert.ok(out.includes('no Vite entry file was found'), out);
});

test('--scss -> the @use line is printed, nothing written', () => {
  const p = project({ react: '^19.0.0', vite: '^6.0.0', sass: '^1.80.0' }, { 'src/main.jsx': viteMain });
  const { result, out } = add(p, 'react', { useScss: true });
  assert.strictEqual(result.status, 'manual');
  assert.strictEqual(result.line, "@use '@mobiscroll/react/dist/css/mobiscroll.scss';");
  assert.strictEqual(p.read('src/main.jsx'), viteMain);
  assert.ok(out.includes('main SCSS file'), out);
});

// ---- Paths, line endings, imports

test('lite and --no-npm paths', () => {
  assert.strictEqual(helperMessages.stylePath('react', { isLite: true }), '@mobiscroll/react-lite/dist/css/mobiscroll.min.css');
  assert.strictEqual(helperMessages.stylePath('react', { isNpmSource: false }), '@mobiscroll/react/dist/css/mobiscroll.react.min.css');
  assert.strictEqual(helperMessages.stylePath('vue', { isNpmSource: false }), '@mobiscroll/vue/dist/css/mobiscroll.vue.min.css');
  assert.strictEqual(helperMessages.stylePath('jquery'), '@mobiscroll/jquery/dist/css/mobiscroll.min.css');
});

test('a CRLF file stays CRLF', () => {
  const p = project({ react: '^19.0.0', vite: '^6.0.0' }, { 'src/main.tsx': "import React from 'react';\r\nimport App from './App';\r\nrender(<App />);\r\n" });
  add(p, 'react');
  const text = p.read('src/main.tsx');
  assert.ok(text.includes("import App from './App';\r\n" + REACT_CSS + '\r\nrender'), JSON.stringify(text));
  assert.ok(!/[^\r]\n/.test(text), 'a bare LF: ' + JSON.stringify(text));
});

test('a multi-line import block: added after its closing line', () => {
  const content = "import {\n  createRoot,\n  hydrateRoot,\n} from 'react-dom/client';\nimport App from './App';\n\ncreateRoot(el).render(<App />);\n";
  assert.strictEqual(
    configStylesheet.insertImport(content, REACT_CSS),
    "import {\n  createRoot,\n  hydrateRoot,\n} from 'react-dom/client';\nimport App from './App';\n" + REACT_CSS + "\n\ncreateRoot(el).render(<App />);\n",
  );
});

test('a dynamic import() is not taken for an import statement', () => {
  const content = "import a from 'a';\nimport('./lazy').then(() => {});\n";
  assert.ok(configStylesheet.insertImport(content, REACT_CSS).startsWith("import a from 'a';\n" + REACT_CSS + '\nimport('));
});

test('a file without imports: the line goes to the top', () => {
  assert.strictEqual(configStylesheet.insertImport('render();\n', REACT_CSS), REACT_CSS + '\nrender();\n');
});

// ---- JavaScript and jQuery: printed only

test('jQuery: the styles line is printed when missing', () => {
  const { out } = quiet(() => helperMessages.jsHelp('jquery', { found: null }));
  assert.ok(out.includes("import '@mobiscroll/jquery/dist/css/mobiscroll.min.css';"), out);
  assert.ok(out.includes('<link rel="stylesheet" href="node_modules/@mobiscroll/jquery/dist/css/mobiscroll.min.css">'), out);
});

test('JavaScript: "already referenced" when main.js has it', () => {
  const p = project({}, { 'main.js': "import '@mobiscroll/javascript/dist/css/mobiscroll.min.css';\n" });
  const found = configStylesheet.findStylesheet(p.dir);
  assert.strictEqual(found, 'main.js');
  const { out } = quiet(() => helperMessages.jsHelp('javascript', { found }));
  assert.ok(out.includes('already referenced in main.js') && !out.includes('NEXT STEP'), out);
});

test('JavaScript: a <link> in index.html counts', () => {
  const p = project({}, { 'index.html': '<link rel="stylesheet" href="node_modules/@mobiscroll/javascript/dist/css/mobiscroll.min.css">' });
  assert.strictEqual(configStylesheet.findStylesheet(p.dir), 'index.html');
});

test('--no-npm (no stylesheet info): no styles lines, as before', () => {
  const { out } = quiet(() => helperMessages.jsHelp('javascript'));
  assert.ok(!out.includes('stylesheet'), out);
});

test('React/Vue help with skipStyle shows no stylesheet line', () => {
  const { out } = quiet(() => helperMessages.reactHelp('', false, true, false, '6.0.0', '@use', true));
  assert.ok(out.includes("from '@mobiscroll/react'") && !out.includes('mobiscroll.min.css'), out);
  const ionic = quiet(() => helperMessages.vueHelp(true, false, '6.0.0', '@use'));
  assert.ok(ionic.out.includes(VUE_CSS), 'Ionic still shows the line: ' + ionic.out);
});

tempDirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
