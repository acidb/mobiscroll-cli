// The Mobiscroll stylesheet for React and Vue projects (the counterpart of configAngular.js / configIonic.js, which
// handle Angular and Ionic). Without it the app builds, but the components render unstyled.
//
// - Already referenced anywhere in the project (an import, @import/@use, <link> or Nuxt's css array): nothing to do.
//   The demo apps import it in App.jsx / App.vue, not in the entry, so the whole project is searched, not one file.
// - A known project shape with exactly one entry file: the import is added there.
//   Next.js: app/layout.* or pages/_app.*; Nuxt: the css array of nuxt.config.*; Create React App: src/index.*;
//   Vite and Vue CLI: src/main.*.
// - Anything else (SCSS, an unknown shape, no or several candidate files, a write error): no guessing. The exact line
//   is printed as a warning, on every run until it is there.
// Only the project in currDir is read and written (never the monorepo root).

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const utils = require('./utils.js');
const helperMessages = require('./helperMessages.js');

const SCAN_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.css', '.scss', '.sass', '.html']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.output', '.svelte-kit']);
const MAX_DEPTH = 6;
const MAX_FILES = 3000;

// A Mobiscroll stylesheet referenced from code: import / require / @import / @use / href / a css: [...] array
const STYLESHEET_RE =
  /(?:\bimport\s*(?:[\w{}*\s,$]+from\s*)?|\brequire\s*\(\s*|@(?:import|use)\s+(?:url\(\s*)?|\bhref\s*=\s*|\bcss\s*:\s*\[[^\]]*?)['"][^'"\n]*mobiscroll[^'"\n]*\.s?css['"]/;

const ENTRY_EXTENSIONS = {
  react: ['.tsx', '.jsx', '.ts', '.js'],
  vue: ['.ts', '.js'],
};

/**
 * The first project file (relative to currDir) that references a Mobiscroll stylesheet, or null.
 */
function findStylesheet(currDir) {
  let seen = 0;

  function walk(dir, depth) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return null;
    }
    for (const entry of entries) {
      if (seen >= MAX_FILES) {
        return null;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        // folders named mobiscroll* hold copied Mobiscroll files (--no-npm: src/lib/mobiscroll, mobiscroll-package)
        if (depth < MAX_DEPTH && !SKIP_DIRS.has(entry.name) && !/^mobiscroll/i.test(entry.name)) {
          const found = walk(full, depth + 1);
          if (found) {
            return found;
          }
        }
      } else if (entry.isFile() && SCAN_EXTENSIONS.has(path.extname(entry.name)) && !/\.min\.(js|css)$/.test(entry.name)) {
        // minified bundles (such as the --no-npm copy in src/lib/mobiscroll) are skipped: they import nothing
        seen++;
        try {
          if (STYLESHEET_RE.test(fs.readFileSync(full, 'utf8'))) {
            return path.relative(currDir, full).split(path.sep).join('/');
          }
        } catch (e) {
          // unreadable: not ours to judge
        }
      }
    }
    return null;
  }

  return walk(currDir, 0);
}

/**
 * The project shape and its candidate entry files (relative paths that exist), or null when the shape is unknown.
 */
function findEntry(framework, currDir, packageJson) {
  const deps = Object.assign({}, packageJson && packageJson.devDependencies, packageJson && packageJson.dependencies);
  const exts = ENTRY_EXTENSIONS[framework];
  const existing = (names) => names.filter((name) => fs.existsSync(path.join(currDir, name)));
  const withExts = (base, list) => (list || exts).map((ext) => base + ext);

  let shape = null;
  let names = [];
  if (framework === 'react' && deps.next) {
    shape = 'Next.js';
    names = [].concat(
      withExts('app/layout'),
      withExts('src/app/layout'),
      withExts('pages/_app'),
      withExts('src/pages/_app'),
    );
  } else if (framework === 'vue' && deps.nuxt) {
    shape = 'Nuxt';
    names = withExts('nuxt.config', ['.ts', '.js', '.mjs']);
  } else if (framework === 'react' && deps['react-scripts']) {
    shape = 'Create React App';
    names = withExts('src/index');
  } else if (deps.vite) {
    shape = 'Vite';
    names = withExts('src/main');
  } else if (framework === 'vue' && deps['@vue/cli-service']) {
    shape = 'Vue CLI';
    names = withExts('src/main');
  }

  return shape ? { shape, files: existing(names) } : null;
}

/**
 * Adds `line` on its own line after the last top-level import (after leading 'use client' / 'use strict' directives
 * when there is none, else at the top), keeping the file's line endings.
 */
function insertImport(content, line) {
  const eol = content.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
  const importRe = /^import\b[^;'"()]*?['"][^'"\r\n]+['"][ \t]*;?[ \t]*$/gm;
  let lastEnd = -1;
  let match;
  while ((match = importRe.exec(content)) !== null) {
    lastEnd = match.index + match[0].length;
  }
  if (lastEnd !== -1) {
    return content.slice(0, lastEnd) + eol + line + content.slice(lastEnd);
  }
  const directives = /^(?:[ \t]*(['"])use [a-z ]+\1;?[ \t]*\r?\n)+/.exec(content);
  if (directives) {
    const end = directives[0].length;
    return content.slice(0, end) + line + eol + content.slice(end);
  }
  return line + eol + content;
}

/**
 * Adds the path to the css array of a Nuxt config: as the first item of an existing `css: [`, or as a new
 * `css: [...]` right after `defineNuxtConfig({`. Null when neither is there.
 */
function insertNuxtCss(content, cssPath) {
  const eol = content.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
  const arrayRe = /(\bcss\s*:\s*\[)(\s*)(\]?)/;
  if (arrayRe.test(content)) {
    return content.replace(arrayRe, (all, open, space, close) => (close ? `${open}'${cssPath}']` : `${open}${space}'${cssPath}',${space || ' '}`));
  }
  const defineRe = /(defineNuxtConfig\(\s*\{)/;
  if (defineRe.test(content)) {
    return content.replace(defineRe, `$1${eol}  css: ['${cssPath}'],`);
  }
  return null;
}

function manual(result, text) {
  utils.printWarning(text);
  return Object.assign({ status: 'manual' }, result);
}

/**
 * Makes sure a React or Vue project loads the Mobiscroll stylesheet (see the top of the file).
 * @returns {{ status: 'added' | 'present' | 'manual', file?: string, line: string }}
 */
function addStylesheet(settings) {
  const framework = settings.projectType;
  const currDir = settings.currDir;
  const cssPath = helperMessages.stylePath(framework, {
    isLite: settings.isLite,
    isNpmSource: settings.isNpmSource,
    useScss: settings.useScss,
  });
  const line = `import '${cssPath}';`;

  const found = findStylesheet(currDir);
  if (found) {
    console.log(`\n  The Mobiscroll stylesheet is already imported in ${chalk.grey(found)}.`);
    return { status: 'present', file: found, line };
  }

  if (settings.useScss) {
    const scssLine = helperMessages.getStyleStatement(cssPath, true, utils.getSassLoader(settings.packageJson, currDir).syntax);
    return manual(
      { line: scssLine },
      `Add the Mobiscroll stylesheet once to your app's main SCSS file: ${chalk.reset.cyan(scssLine)}`,
    );
  }

  const entry = findEntry(framework, currDir, settings.packageJson);
  if (!entry || entry.files.length !== 1) {
    const why = !entry
      ? "the CLI couldn't tell which file is your app's entry"
      : entry.files.length
        ? `found several possible entry files: ${entry.files.join(', ')}`
        : `no ${entry.shape} entry file was found`;
    if (entry && entry.shape === 'Nuxt') {
      return manual({ line }, `Add the Mobiscroll stylesheet to the css array in nuxt.config (${why}): ${chalk.reset.cyan(`css: ['${cssPath}']`)}`);
    }
    return manual({ line }, `Add the Mobiscroll stylesheet once at your app's entry (${why}): ${chalk.reset.cyan(line)}`);
  }

  const file = entry.files[0];
  const location = path.join(currDir, file);
  try {
    const content = fs.readFileSync(location, 'utf8');
    const updated = entry.shape === 'Nuxt' ? insertNuxtCss(content, cssPath) : insertImport(content, line);
    if (updated === null) {
      return manual({ line }, `Add the Mobiscroll stylesheet to the css array in ${file}: ${chalk.reset.cyan(`css: ['${cssPath}']`)}`);
    }
    fs.writeFileSync(location, updated);
  } catch (err) {
    return manual({ line }, `Couldn't update ${file} (${err.message}). Add the Mobiscroll stylesheet once at your app's entry: ${chalk.reset.cyan(line)}`);
  }

  console.log(`\n  Added the Mobiscroll stylesheet to ${chalk.grey(file)}.`);
  return { status: 'added', file, line };
}

/**
 * JavaScript and jQuery: nothing is written (no bundler to rely on). Whether the project already references the
 * stylesheet, or the lines to add (an import for a bundler, a <link> without one), for the next-steps block.
 */
function checkStylesheet(settings) {
  const found = findStylesheet(settings.currDir);
  if (found) {
    return { status: 'present', file: found };
  }
  const cssPath = helperMessages.stylePath(settings.projectType);
  return { status: 'manual', line: `import '${cssPath}';`, link: `<link rel="stylesheet" href="node_modules/${cssPath}">` };
}

module.exports = {
  addStylesheet,
  checkStylesheet,
  findStylesheet,
  // exported for the tests
  findEntry,
  insertImport,
  insertNuxtCss,
};
